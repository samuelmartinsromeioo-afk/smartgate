import { readFileSync } from 'node:fs';

import type { Cadastros } from '@sg/protocolo';

import { PrismaClient } from '../gerado/prisma/index.js';
import { Agente, VERSAO_DO_SOFTWARE } from './agente.js';
import { ROTEIRO_PADRAO, imprimirBancada, rodarBancada } from './bancada.js';
import { lerCameras } from './cameras.js';
import { lerCenario, quadrosDoCenario } from './cenario.js';
import { lerChaves, pastaDeDados } from './chaves.js';
import { Contingencia, registrarPartida } from './contingencia.js';
import { inscrever } from './inscrever.js';
import { MotorRemoto } from './motor-remoto.js';
import { PORTAO_UNICO, Portoes } from './portao.js';
import { Portaria } from './portaria.js';
import { FilaDaPortaria } from './portaria-fila.js';
import { SessoesDaPortaria } from './portaria-sessoes.js';
import { lerPortoes, montarPortoes } from './portoes.js';
import { Reconhecimento, configuracaoDoPacote } from './reconhecimento.js';
import { Receptor } from './receptor.js';
import { VigiaDeRecursos, medirRecursos } from './recursos.js';
import { Relogio } from './relogio.js';
import { leituraDosArgumentos } from './simulador.js';

/**
 * Uso:
 *   node dist/main.js inscrever --api https://api.exemplo --token XXX
 *   node dist/main.js agente                    canal com a nuvem + câmeras + portões
 *   node dist/main.js simular-leitura --placa ABC1D23 --cor prata
 *   node dist/main.js simular-cenario cenarios/noite-chuva.json
 *   node dist/main.js diagnostico               o que está de pé nesta máquina
 *   node dist/main.js simular-portao            roteiro de bancada (sem hardware)
 *   node dist/main.js simular-eventos 10        (desenvolvimento: põe eventos na fila)
 *
 * Contingência (Fase 5) — funciona com a internet fora:
 *   node dist/main.js bloquear-placa --placa ABC1D23 --quem sindico-1 --motivo "veiculo de terceiro" [--horas 12]
 *   node dist/main.js liberar-placa  --placa ABC1D23 --quem porteiro-1 --motivo "mudanca do 302"
 *   node dist/main.js revogar-placa  --placa ABC1D23 --quem sindico-1 --motivo "desfazendo"
 *   node dist/main.js ordens-locais
 *   node dist/main.js bloquear-portao --portao unico --quem sindico-1 --motivo "manutencao do trilho"
 *   node dist/main.js liberar-portao  --portao unico --quem sindico-1 --motivo "manutencao concluida"
 *   node dist/main.js registrar-manual --portao unico --quem porteiro-1 --motivo "falta de energia"
 *
 * Variáveis de ambiente:
 *   CAMERAS_TOKEN        segredo que as câmeras enviam (mínimo 32 caracteres)
 *   PORTA_DAS_CAMERAS    porta do receptor (padrão 8080)
 *   RECONHECIMENTO_URL   serviço da segunda leitura (sem ela, tudo vira dúvida)
 *   RECONHECIMENTO_TOKEN segredo do serviço de segunda leitura, quando ele exigir
 *   PERMITIR_CONTROLADORA_NAO_VERIFICADA=1  deixa subir driver não testado em bancada
 *   PORTA_DA_PORTARIA    porta da tela da portaria na rede local (padrão 8081)
 *   SITE_DA_PORTARIA     pasta com o site da portaria (o dist do app web)
 */
function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function exigir(nome: string): string {
  const v = argumento(nome);
  if (v == null || v === '') throw new Error(`Informe --${nome}.`);
  return v;
}

/** Último pacote aplicado (ou `null` quando o servidor acabou de ser instalado). */
async function pacoteVigente(prisma: PrismaClient): Promise<Cadastros | null> {
  const p = await prisma.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  return p ? (p.cadastros as unknown as Cadastros) : null;
}

async function principal(): Promise<void> {
  const comando = process.argv[2];
  const prisma = new PrismaClient();

  if (comando === 'inscrever') {
    const r = await inscrever(prisma, exigir('api'), exigir('token'));
    console.log(`Servidor inscrito: ${r.servidorLocalId} (condomínio ${r.condominioId}).`);
    await prisma.$disconnect();
    return;
  }

  // A bancada do portão não precisa de inscrição nem de banco: ela roda contra
  // o portão simulado, e é isto que permite conferir a automação sem hardware.
  if (comando === 'simular-portao') {
    await prisma.$disconnect();
    const r = await rodarBancada(ROTEIRO_PADRAO);
    console.log(imprimirBancada(r));
    if (r.falhas > 0) process.exitCode = 1;
    return;
  }

  const identidade = await prisma.identidade.findUnique({ where: { id: 1 } });
  const chaves = lerChaves();
  if (identidade == null || chaves == null) throw new Error('Servidor não inscrito. Rode o comando inscrever primeiro.');
  const relogio = new Relogio(prisma);
  await relogio.iniciar();
  // O agente consulta a contingência para decidir, e a contingência registra
  // eventos pelo agente. O laço se fecha aqui, na montagem, com cada um
  // conhecendo do outro só o que usa.
  const contingencia: Contingencia = new Contingencia(prisma, {
    registrarEvento: (tipo, dados, em) => agente.registrarEvento(tipo, dados, em),
  });
  const agente: Agente = new Agente(prisma, identidade, chaves.privada, {
    contingencia: {
      ordemLocal: (placa, agora) => contingencia.ordemVigente(placa, agora),
      relogioConfiavel: (ultima) => relogio.confiavel(ultima),
    },
  });

  const encerrar = async () => {
    await prisma.$disconnect();
  };

  if (comando === 'simular-eventos') {
    const n = Number(process.argv[3] ?? '5');
    for (let i = 0; i < n; i += 1) await agente.registrarEvento('diagnostico', { simulado: true, n: i });
    console.log(`${n} eventos na fila.`);
    return encerrar();
  }

  if (comando === 'simular-leitura') {
    const r = await agente.processarLeitura(leituraDosArgumentos(process.argv.slice(3)));
    console.log(`${r.decisao.acao} (${r.decisao.tipo})`);
    for (const m of r.decisao.motivos) console.log(`  - ${m.mensagem}`);
    console.log('Evento na fila; sai para a nuvem quando o agente estiver conectado.');
    return encerrar();
  }

  // --- contingência: ordens dadas por pessoa, sem depender da internet -------
  if (comando === 'bloquear-placa' || comando === 'liberar-placa') {
    const acao = comando === 'bloquear-placa' ? 'BLOQUEAR' : 'LIBERAR';
    const horas = argumento('horas');
    const r = await contingencia.ordenar(acao, {
      placa: exigir('placa'),
      quem: exigir('quem'),
      motivo: exigir('motivo'),
      ...(horas != null ? { horas: Number(horas) } : {}),
    });
    console.log(`${acao === 'BLOQUEAR' ? 'Bloqueio' : 'Liberação'} de ${r.placa} válido até ${r.validoAte.toISOString()}.`);
    console.log('Vale já na próxima passagem; o evento sai para a nuvem quando houver internet.');
    return encerrar();
  }

  if (comando === 'revogar-placa') {
    const n = await contingencia.revogar({ placa: exigir('placa'), quem: exigir('quem'), motivo: exigir('motivo') });
    console.log(n === 0 ? 'Não havia ordem vigente para esta placa.' : `${n} ordem(ns) revogada(s).`);
    return encerrar();
  }

  if (comando === 'ordens-locais') {
    const ordens = await contingencia.vigentes();
    if (ordens.length === 0) console.log('Nenhuma ordem local vigente.');
    for (const o of ordens) {
      console.log(`${o.acao.padEnd(9)} ${o.placa}  até ${o.validoAte.toISOString()}  por ${o.quem}: ${o.motivo}`);
    }
    return encerrar();
  }

  if (comando === 'bloquear-portao' || comando === 'liberar-portao') {
    const portao = exigir('portao');
    const quem = exigir('quem');
    const motivo = exigir('motivo');
    if (comando === 'bloquear-portao') await contingencia.bloquearPortao(portao, quem, motivo);
    else await contingencia.liberarPortao(portao, quem, motivo);
    console.log(`Portão ${portao} ${comando === 'bloquear-portao' ? 'bloqueado' : 'liberado'}. Vale quando o agente reiniciar ou já agora, se ele estiver rodando.`);
    return encerrar();
  }

  if (comando === 'registrar-manual') {
    const portao = argumento('portao') ?? PORTAO_UNICO;
    const id = await contingencia.registrarAberturaManual({
      portaoId: portao === PORTAO_UNICO ? null : portao,
      quem: exigir('quem'),
      motivo: exigir('motivo'),
    });
    console.log(`Abertura manual registrada (evento ${id}).`);
    return encerrar();
  }

  if (comando === 'simular-cenario') {
    const caminho = process.argv[3];
    if (!caminho) throw new Error('Informe o arquivo do cenário.');
    const cenario = lerCenario(readFileSync(caminho, 'utf8'));
    const cfg = configuracaoDoPacote(await pacoteVigente(prisma));
    const url = process.env.RECONHECIMENTO_URL;
    const reconhecimento = new Reconhecimento(
      agente,
      url ? new MotorRemoto({ url, token: process.env.RECONHECIMENTO_TOKEN ?? null, log: () => undefined }) : null,
      cfg,
      { log: () => undefined },
    );
    const inicio = new Date();
    console.log(`Cenário: ${cenario.nome}`);
    if (cenario.descricao) console.log(cenario.descricao);
    if (!url) console.log('(sem RECONHECIMENTO_URL: rodando sem a segunda leitura)');

    const quadros = quadrosDoCenario(cenario, inicio);
    const passagens = [];
    for (const q of quadros) passagens.push(...(await reconhecimento.receber(q, q.em)));
    // Relógio simulado: fecha o que ficou aberto como se o silêncio tivesse passado.
    const ultimo = quadros[quadros.length - 1]?.em ?? inicio;
    passagens.push(...(await reconhecimento.tique(new Date(ultimo.getTime() + cfg.silencioDaPassagemMs + 1))));

    console.log(`\n${quadros.length} quadro(s) → ${passagens.length} passagem(ns):`);
    for (const p of passagens) {
      console.log(`\n  ${p.passagem.consenso.placa ?? 'placa não lida'} — ${p.acao}`);
      console.log(`  quadros: ${p.passagem.quadros} (legíveis: ${p.passagem.consenso.quadrosLegiveis}), confiança: ${p.passagem.consenso.confianca.toFixed(2)}`);
      if (p.passagem.cor) console.log(`  cor: ${p.passagem.cor}${p.passagem.corConfiavel ? '' : ' (não confiável: não decide)'}`);
      for (const m of p.motivos) console.log(`    - ${m}`);
    }
    await reconhecimento.parar();
    return encerrar();
  }

  /**
   * Fotografia do servidor para quem está na frente dele (§18).
   *
   * Existe porque o técnico em visita não vai ler o painel na nuvem pelo
   * celular com a internet do condomínio caída — ele quer uma tela no terminal
   * que diga, em português, o que está de pé e o que não está. Não escreve
   * nada e não precisa de nuvem.
   */
  if (comando === 'diagnostico') {
    const identidade = await prisma.identidade.findUnique({ where: { id: 1 } });
    const pendentes = await prisma.outbox.count();
    const m = medirRecursos(pastaDeDados());
    const cameras = lerCameras();
    const { montados, recusados } = montarPortoes(lerPortoes());
    const relogioDoBanco = await prisma.relogio.findUnique({ where: { id: 1 } });

    const linha = (rotulo: string, valor: string) => console.log(`  ${rotulo.padEnd(26)} ${valor}`);
    const desde = (d: Date | null | undefined) =>
      d == null ? 'nunca' : `há ${Math.round((Date.now() - d.getTime()) / 60_000)} min`;

    console.log(`SmartGate — servidor local ${VERSAO_DO_SOFTWARE}`);
    console.log('');
    console.log('Identidade');
    linha('inscrito', identidade == null ? 'NÃO — rode "inscrever" primeiro' : 'sim');
    if (identidade != null) {
      linha('servidor', identidade.servidorLocalId);
      linha('condomínio', identidade.condominioId);
      linha('última sincronização', desde(identidade.ultimaSincronizacaoEm));
    }
    linha('eventos na fila', String(pendentes));
    linha('relógio', relogioDoBanco?.suspeitoEm != null ? `SUSPEITO desde ${desde(relogioDoBanco.suspeitoEm)}` : 'confiável');

    console.log('');
    console.log('Máquina');
    linha('situação', m.gravidade);
    linha('resumo', m.resumo);

    console.log('');
    console.log(`Câmeras (${cameras.length})`);
    if (cameras.length === 0) console.log('  nenhuma em dados-locais/cameras.json');
    for (const c of cameras) {
      linha(c.nome, `${c.driver}, ${c.sentido}${c.segredo != null ? ', segredo próprio' : ', SEGREDO COMUM (veja o §14)'}`);
    }

    console.log('');
    console.log(`Portões (${montados.length} de pé, ${recusados.length} recusado(s))`);
    if (montados.length === 0 && recusados.length === 0) console.log('  nenhum em dados-locais/portoes.json: o portão é manual');
    for (const p of montados) linha(p.nome, `${p.driver.nome} em ${p.contexto.endereco}, saída ${p.contexto.saida}`);
    for (const r of recusados) linha(r.nome, `RECUSADO: ${r.motivo}`);

    console.log('');
    console.log('Serviços');
    linha('segunda leitura', process.env.RECONHECIMENTO_URL ?? 'NÃO configurada: toda passagem vira dúvida');
    linha('tela da portaria', process.env.SITE_DA_PORTARIA ?? 'não instalada (só a API da portaria sobe)');
    linha('porta das câmeras', process.env.PORTA_DAS_CAMERAS ?? '8080');
    linha('porta da portaria', process.env.PORTA_DA_PORTARIA ?? '8081');

    if (m.gravidade !== 'NORMAL') {
      console.log('');
      console.log(`ATENÇÃO: ${m.resumo}`);
      console.log('O portão continua funcionando — a decisão de acesso não depende de disco.');
      console.log('O que se perde com disco cheio é o REGISTRO das passagens. Libere espaço.');
    }
    return encerrar();
  }

  if (comando === 'agente') {
    agente.iniciar();
    const cadastros = await pacoteVigente(prisma);
    // O pacote muda com o tempo; quem lê isto quer sempre o de agora.
    let cadastrosVigentes = cadastros;

    // --- portões ------------------------------------------------------------
    const { montados, recusados } = montarPortoes(lerPortoes());
    for (const r of recusados) console.log(`[portão] ${r.nome} NÃO subiu: ${r.motivo}`);
    const portoes =
      montados.length === 0
        ? null
        : new Portoes(agente, {
            // A tela da portaria acompanha o portão ao vivo por aqui.
            aoOcorrer: (oc, p) => portaria.avisar('portao', { portao: p.nome, codigo: oc.codigo, estado: oc.estado, mensagem: oc.mensagem }),
          });
    if (portoes != null) {
      for (const p of montados) {
        portoes.ligar({ portaoId: p.portaoId, nome: p.nome, driver: p.driver, contexto: p.contexto, intervaloDaLeituraMs: p.intervaloDaLeituraMs });
        console.log(`[portão] ${p.nome} em ${p.driver.nome} (${p.contexto.endereco}, saída ${p.contexto.saida})`);
      }
      portoes.aplicarCadastros(cadastros);
      portoes.aplicarBloqueios(await contingencia.bloqueiosDePortao());
    } else {
      console.log('[portão] nenhuma controladora em dados-locais/portoes.json: o portão continua manual');
    }

    // --- tela da portaria ----------------------------------------------------
    // Ela precisa funcionar sem internet, então mora aqui: quem pode entrar
    // vem no pacote assinado, e o portão está do lado.
    const sessoes = new SessoesDaPortaria();
    sessoes.aplicarUsuarios(cadastros?.usuariosDaPortaria ?? []);
    const fila = new FilaDaPortaria({
      prazoMs: cadastros?.configuracao.portao.prazoDaPortariaMs ?? 120_000,
      aoMudar: (motivo) => portaria.avisar('fila', { motivo }),
    });
    const portaria: Portaria = new Portaria({
      porta: Number(process.env.PORTA_DA_PORTARIA ?? '8081'),
      sessoes,
      fila,
      portoes,
      contingencia,
      agente,
      cadastros: () => cadastrosVigentes,
      ultimaSincronizacao: async () =>
        (await prisma.identidade.findUniqueOrThrow({ where: { id: 1 } })).ultimaSincronizacaoEm,
      site: process.env.SITE_DA_PORTARIA ?? null,
    });
    await portaria.iniciar();
    // Só agora o laço dos portões começa: assim nenhuma ocorrência acontece
    // antes de haver tela para mostrá-la.
    portoes?.iniciar();
    if (sessoes.quantidade === 0) {
      console.log('[portaria] ninguém tem senha de portaria ainda: defina no painel do condomínio');
    }

    // --- câmeras e reconhecimento -------------------------------------------
    const cameras = lerCameras();
    const token = process.env.CAMERAS_TOKEN ?? '';
    // Câmera com segredo próprio não depende do comum; o comum só precisa
    // existir se SOBRAR alguma sem o seu.
    const semSegredoProprio = cameras.filter((c) => c.segredo == null);
    let reconhecimento: Reconhecimento | null = null;
    let receptor: Receptor | null = null;
    if (cameras.length === 0) {
      console.log('[receptor] nenhuma câmera em dados-locais/cameras.json: reconhecimento desligado');
    } else if (semSegredoProprio.length > 0 && token.length < 32) {
      console.log(
        `[receptor] ${semSegredoProprio.map((c) => c.nome).join(', ')} não tem "segredoEm" e CAMERAS_TOKEN está ausente ou curto: reconhecimento desligado`,
      );
    } else {
      if (semSegredoProprio.length > 0) {
        // §14 proíbe senha compartilhada entre equipamentos. Avisa alto, em vez
        // de deixar a instalação seguir achando que está tudo certo.
        console.log(
          `[receptor] ATENÇÃO: ${semSegredoProprio.map((c) => c.nome).join(', ')} usa(m) o segredo COMUM. Dê "segredoEm" a cada câmera: com um segredo só, arrancar uma câmera dá o direito de falar em nome de todas.`,
        );
      }
      const url = process.env.RECONHECIMENTO_URL;
      reconhecimento = new Reconhecimento(agente, url ? new MotorRemoto({ url, token: process.env.RECONHECIMENTO_TOKEN ?? null }) : null, configuracaoDoPacote(cadastros), {
        ...(portoes != null
          ? {
              portaoApto: (id) => portoes.aptoPara(id),
              estadoDoPortao: (id) => portoes.estados().find((p) => p.portaoId === id)?.estado ?? null,
              aoCapturar: (id) => portoes.informarCaptura(id),
              aoAvaliar: (id) => portoes.informarAvaliacao(id),
            }
          : {}),
        aoDecidir: (p) => {
          portoes?.aoDecidir(p);
          // Dúvida vai para a fila da portaria; o resto só avisa a tela.
          if (fila.receber(p) == null) portaria.avisar('passagem', { placa: p.placa, acao: p.acao });
        },
      });
      reconhecimento.iniciar();
      receptor = new Receptor(reconhecimento, {
        porta: Number(process.env.PORTA_DAS_CAMERAS ?? '8080'),
        token,
        cameras,
      });
      await receptor.iniciar();
      if (!url) console.log('[receptor] sem RECONHECIMENTO_URL: sem segunda leitura, toda passagem vira dúvida');
    }

    // --- recursos da máquina (§18) -------------------------------------------
    //
    // Disco é o que quebra em silêncio: sem ele o banco local não grava, e o
    // que não grava é a FILA DE EVENTOS. O portão continua abrindo e as
    // passagens somem. Por isso o vigia sobe junto com o agente, e não só no
    // comando de diagnóstico.
    const recursos = new VigiaDeRecursos({
      pasta: pastaDeDados(),
      aoMudar: async (m) => {
        await agente.registrarEvento('estado_do_equipamento', {
          equipamento: 'SERVIDOR',
          nome: 'servidor-local',
          situacao: m.gravidade === 'CRITICO' ? 'FALHA' : m.gravidade === 'ATENCAO' ? 'SEM_RESPOSTA' : 'NORMAL',
          mensagem: m.resumo,
        });
      },
    });
    recursos.iniciar();

    // Agora dá para dizer à nuvem o que este servidor tem de verdade.
    await registrarPartida(prisma, agente, VERSAO_DO_SOFTWARE, undefined, {
      cameras: cameras.map((c) => ({ nome: c.nome, driver: c.driver, sentido: c.sentido, portaoId: c.portaoId })),
      controladoras: [
        ...montados.map((p) => ({ nome: p.nome, driver: p.driver.nome, verificado: p.driver.verificado, portaoId: p.portaoId, ativo: true })),
        // Os recusados também vão: é o que explica um portão que não subiu.
        ...recusados.map((r) => ({ nome: r.nome, driver: 'recusado', verificado: false, portaoId: null, ativo: false })),
      ],
      segundaLeitura: process.env.RECONHECIMENTO_URL != null,
    });

    // Pacote novo da nuvem: limites do reconhecimento e do portão mudam juntos.
    const atualizar = setInterval(() => {
      void (async () => {
        const novo = await pacoteVigente(prisma);
        cadastrosVigentes = novo;
        reconhecimento?.aplicarConfiguracao(configuracaoDoPacote(novo));
        portoes?.aplicarCadastros(novo);
        // Senha trocada ou acesso revogado na nuvem derruba a sessão aqui.
        sessoes.aplicarUsuarios(novo?.usuariosDaPortaria ?? []);
        fila.vencer();
        await relogio.marcar();
      })();
    }, 30_000);

    let saindo = false;
    const sair = () => {
      if (saindo) return;
      saindo = true;
      clearInterval(atualizar);
      recursos.parar();
      agente.parar();
      void (async () => {
        await receptor?.parar();
        await reconhecimento?.parar();
        await portaria.parar();
        await portoes?.parar();
        await prisma.$disconnect();
        process.exit(0);
      })();
    };
    process.on('SIGINT', sair);
    process.on('SIGTERM', sair);
    return;
  }

  throw new Error(
    'Comando desconhecido. Use: inscrever | agente | diagnostico | simular-leitura | simular-cenario | simular-portao | ' +
      'simular-eventos | bloquear-placa | liberar-placa | revogar-placa | ordens-locais | bloquear-portao | liberar-portao | ' +
      'registrar-manual',
  );
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
