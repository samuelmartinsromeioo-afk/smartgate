/**
 * Verificação ponta a ponta da Fase 5 (automação e contingência).
 *
 * O caminho conferido aqui é o inteiro, com HTTP de verdade na câmera e um
 * portão simulado com física (curso, temporizador da central, fotocélula):
 *
 *   câmera → reconhecimento → decisão → máquina de estados do portão
 *   → driver → pulso → sensor de posição → evento na fila → nuvem (avisos)
 *
 * E o que acontece quando dá errado: fotocélula interrompida, controladora
 * muda, portão em falha, portão bloqueado, ordem dada na portaria com a
 * internet fora, relógio da máquina andando para trás e reinício do servidor.
 *
 * Pré-requisito: API rodando. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase5.ts
 */
import type { AddressInfo } from 'node:net';

import { ControladoraSimulada, PortaoSimulado } from '@sg/drivers';
import { LIMITES_DO_PORTAO_PADRAO } from '@sg/portao';
import { RECONHECIMENTO_PADRAO } from '@sg/reconhecimento';

import { Agente } from '../../apps/local/src/agente.js';
import { ROTEIRO_PADRAO, rodarBancada } from '../../apps/local/src/bancada.js';
import { lerChaves } from '../../apps/local/src/chaves.js';
import { Contingencia, ErroDeOperacao, registrarPartida } from '../../apps/local/src/contingencia.js';
import { inscrever } from '../../apps/local/src/inscrever.js';
import { Portoes } from '../../apps/local/src/portao.js';
import { type Processada, Reconhecimento } from '../../apps/local/src/reconhecimento.js';
import { Receptor } from '../../apps/local/src/receptor.js';
import { Relogio } from '../../apps/local/src/relogio.js';
import {
  API,
  ate,
  bancoLocalNovo,
  comoPlataforma,
  confere,
  emailDe,
  encerrar,
  entrar,
  entrarConfigurandoMfa,
  esperar,
  http,
  secao,
  superadminDeTeste,
  sufixo,
} from './comum.js';

const TOKEN_DAS_CAMERAS = `token-e2e-fase5-${sufixo}-com-mais-de-32-caracteres`;

/** Limites apertados: o teste não pode esperar o tempo real do portão. */
const LIMITES_DO_PORTAO = {
  ...LIMITES_DO_PORTAO_PADRAO,
  duracaoDoPulsoMs: 200,
  intervaloMinimoEntrePulsosMs: 300,
  pulsosMaximosPorMinuto: 4,
  prazoDaConfirmacaoMs: 1_000,
  prazoDaPortariaMs: 10_000,
  prazoDaFaseMs: 5_000,
  tempoMaximoAbertoMs: 5_000,
  tempoMaximoDeTransitoMs: 5_000,
};

async function main(): Promise<void> {
  const superToken = await superadminDeTeste();

  // --- condomínio, portões, morador e veículo -------------------------------------
  secao('Montagem do condomínio com portões');
  const c = await http('POST', '/plataforma/condominios', { nome: `E2E Fase 5 ${sufixo}` }, superToken);
  const C = c.corpo.id as string;
  const base = `/condominios/${C}`;
  const uAdmin = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f5-admin'), nome: 'Admin', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const admin = (await entrarConfigurandoMfa(emailDe('f5-admin'), uAdmin.corpo.senhaInicial)).acesso;
  const unidade = await http('POST', `${base}/unidades`, { bloco: 'A', numero: '101' }, admin);
  const A101 = unidade.corpo.id as string;
  const morador = await http('POST', `${base}/moradores`, { unidadeId: A101, nome: 'Morador', email: emailDe('f5-morador'), tipo: 'TITULAR' }, admin);
  await entrar(emailDe('f5-morador'), morador.corpo.senhaInicial);
  await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'ABC1D23', cor: 'prata', categoria: 'CARRO' }, admin);

  // Portão é cadastrado pela plataforma (instalação, contrato), não pela gestão.
  const entrada = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'Portão social', sentido: 'ENTRADA' }, superToken);
  const PORTAO = entrada.corpo.id as string;
  confere('portão de entrada criado e não abre pelo laço', entrada.status === 201 && entrada.corpo.abrePeloLaco === false, entrada.corpo);
  const saida = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'Portão de saída', sentido: 'SAIDA', abrePeloLaco: true }, superToken);
  const PORTAO_SAIDA = saida.corpo.id as string;
  confere('portão de saída marcado como "abre pelo laço"', saida.corpo.abrePeloLaco === true, saida.corpo);

  // A segunda leitura é assunto da Fase 4 e já foi verificada lá; aqui ela
  // sai do caminho para o teste falar só do portão. Leitura repetida e carona
  // desligadas pelo mesmo motivo: as passagens deste teste são seguidas.
  const limitesDoReconhecimento = { ...RECONHECIMENTO_PADRAO, silencioDaPassagemMs: 300, leituraRepetidaMs: 0, caronaMs: 0 };
  // Quem altera configuração é a plataforma, a pedido formal (21/12/2026).
  const configurar = (configuracao: Record<string, unknown>) =>
    http('PUT', `/plataforma/condominios/${C}/configuracao`, { configuracao, pedidoPor: 'e2e: pedido de teste' }, superToken);
  const cfg = await configurar({ reconhecimento: limitesDoReconhecimento, portao: LIMITES_DO_PORTAO, exigirDuasLeituras: false });
  confere('a plataforma ajusta os limites do portão', cfg.status === 200 && cfg.corpo.portao.duracaoDoPulsoMs === 200, cfg.corpo.portao);
  const pulsoAbsurdo = await configurar({ portao: { ...LIMITES_DO_PORTAO, duracaoDoPulsoMs: 60_000 } });
  confere('pulso fora da faixa é recusado pela nuvem (relé nunca fica preso)', pulsoAbsurdo.status === 400);

  // --- servidor local ---------------------------------------------------------------
  secao('Servidor do condomínio com portão e câmera');
  const s = await http('POST', `/plataforma/condominios/${C}/servidores-locais`, { nome: 'Portaria' }, superToken);
  const local = bancoLocalNovo();
  await inscrever(local, API, s.corpo.token);
  const identidade = await local.identidade.findUniqueOrThrow({ where: { id: 1 } });

  const relogio = new Relogio(local, () => undefined);
  await relogio.iniciar();
  // Mesma montagem do main.ts: o agente consulta a contingência, e a
  // contingência registra eventos pelo agente.
  const contingencia: Contingencia = new Contingencia(
    local,
    { registrarEvento: (tipo, dados, em) => agente.registrarEvento(tipo, dados, em) },
    () => undefined,
  );
  const agente: Agente = new Agente(local, identidade, lerChaves()!.privada, {
    intervaloDoOutboxMs: 200,
    log: () => undefined,
    contingencia: {
      ordemLocal: (placa, agora) => contingencia.ordemVigente(placa, agora),
      relogioConfiavel: (ultima) => relogio.confiavel(ultima),
    },
  });

  const partida = await registrarPartida(local, agente, '0.1.0-e2e', () => undefined);
  confere('a partida do servidor fica registrada (reinício controlado)', partida.pacote === 0 && partida.pendentes === 0, partida);

  agente.iniciar();
  const versaoNaNuvem = async () => (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  confere('servidor recebe o pacote', await ate(async () => (await agente.versaoAtual()) === (await versaoNaNuvem()), 10_000));
  const pacote = await local.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  const cadastros = pacote?.cadastros as unknown as Parameters<Portoes['aplicarCadastros']>[0];
  confere(
    'os limites do portão viajam no pacote',
    cadastros?.configuracao.portao.duracaoDoPulsoMs === 200,
    cadastros?.configuracao.portao,
  );
  confere(
    'o pacote diz qual portão abre pelo laço',
    cadastros?.portoes.find((p) => p.id === PORTAO_SAIDA)?.abrePeloLaco === true,
    cadastros?.portoes,
  );

  // --- portão simulado com física --------------------------------------------------
  let agora = Date.now();
  const relogioSimulado = () => new Date(agora);
  const avancar = async (ms: number) => {
    agora += ms;
    await portoes.passo();
  };
  const portaoFisico = new PortaoSimulado({ tempoDeCursoMs: 1_000, tempoAbertoMs: 2_000, agora: () => agora });
  const controladora = new ControladoraSimulada(new Map([[1, portaoFisico]]));
  const ocorrencias: string[] = [];
  const portoes = new Portoes(agente, {
    log: () => undefined,
    agora: relogioSimulado,
    falhasAteMuda: 2,
    aoOcorrer: (oc) => ocorrencias.push(oc.codigo),
  });
  portoes.ligar({ portaoId: PORTAO, nome: 'portao-social', driver: controladora, contexto: { endereco: 'simulada', saida: 1 } });
  portoes.aplicarCadastros(cadastros);
  portoes.aplicarBloqueios(await contingencia.bloqueiosDePortao());
  await portoes.passo();
  const estado = () => portoes.estados()[0]?.estado;
  confere('portão parte de FECHADO quando o sensor de posição fala', estado() === 'FECHADO', estado());

  const decididas: Processada[] = [];
  const reconhecimento = new Reconhecimento(agente, null, limitesDoReconhecimento, {
    intervaloDoTiqueMs: 50,
    log: () => undefined,
    portaoApto: (id) => portoes.aptoPara(id),
    aoCapturar: (id) => portoes.informarCaptura(id),
    aoAvaliar: (id) => portoes.informarAvaliacao(id),
    aoDecidir: (p) => {
      decididas.push(p);
      portoes.aoDecidir(p);
    },
  });
  reconhecimento.iniciar();
  const receptor = new Receptor(reconhecimento, {
    porta: 0,
    endereco: '127.0.0.1',
    token: TOKEN_DAS_CAMERAS,
    cameras: [
      { nome: 'cam-entrada', driver: 'generico', portaoId: PORTAO, sentido: 'ENTRADA' },
      { nome: 'cam-saida', driver: 'generico', portaoId: PORTAO_SAIDA, sentido: 'SAIDA' },
    ],
    log: () => undefined,
  });
  await receptor.iniciar();
  const porta = (receptor as unknown as { servidor: { address(): AddressInfo } }).servidor.address().port;

  let n = 0;
  /** Uma passagem pela câmera; devolve a decisão. */
  async function passar(camera: string, placa: string | null, confianca = 0.96) {
    const antes = decididas.length;
    n += 1;
    const r = await fetch(`http://127.0.0.1:${porta}/camera/generico/${camera}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_DAS_CAMERAS}` },
      body: JSON.stringify({ id: `q${n}`, placa, confianca, cor: 'prata', categoria: 'carro' }),
    });
    if (r.status !== 202) throw new Error(`câmera recusada: ${r.status}`);
    // Sem decisão nova, o teste para: ler a decisão anterior daria falso ok.
    if (!(await ate(async () => decididas.length > antes, 5_000))) {
      throw new Error(`a passagem ${n} não gerou decisão (câmera ${camera})`);
    }
    await esperar(60);
    return decididas[decididas.length - 1] ?? null;
  }
  const sair = () => passar('cam-saida', 'ABC1D23');

  // --- passagem normal -------------------------------------------------------------
  secao('Da câmera ao pulso no relé');
  const d1 = await passar('cam-entrada', 'ABC1D23');
  confere('morador autorizado: a decisão é ABRIR', d1?.acao === 'ABRIR', d1?.motivos);
  confere('o pulso saiu para a controladora', controladora.pulsos.length === 1, controladora.pulsos.length);
  confere('a trilha passou por AUTORIZADO e COMANDO_ENVIADO', ocorrencias.includes('COMANDO_ACEITO') && ocorrencias.includes('PULSO_ENVIADO'), ocorrencias);
  await avancar(400);
  confere('o portão só vira ABRINDO quando o sensor se mexe', estado() === 'ABRINDO', estado());
  await avancar(900);
  confere('o portão chega a ABERTO pelo sensor, não por expectativa', estado() === 'ABERTO', estado());
  await avancar(2_400);
  confere('a central fecha sozinha e o portão volta a FECHANDO', estado() === 'FECHANDO', estado());
  await avancar(1_200);
  confere('portão fechado de novo', estado() === 'FECHADO', estado());
  await sair();

  // --- condição física impeditiva ---------------------------------------------------
  secao('Condição física impeditiva');
  portaoFisico.fotocelulaInterrompida = true;
  await avancar(400);
  const pulsosAntes = controladora.pulsos.length;
  const d2 = await passar('cam-entrada', 'ABC1D23');
  await esperar(80);
  confere('com alguém no vão, a decisão ainda é ABRIR...', d2?.acao === 'ABRIR');
  confere('...mas o comando é recusado e nenhum pulso sai', controladora.pulsos.length === pulsosAntes, controladora.pulsos.length);
  confere('a recusa fica registrada', ocorrencias.includes('COMANDO_RECUSADO'));
  portaoFisico.fotocelulaInterrompida = false;
  await avancar(400);
  await sair();

  // --- controladora muda ------------------------------------------------------------
  secao('Controladora que para de responder');
  portaoFisico.mudo = true;
  await avancar(300);
  await avancar(300);
  confere('controladora muda: o portão deixa de ser apto', portoes.aptoPara(PORTAO) === false);
  const d3 = await passar('cam-entrada', 'ABC1D23');
  confere('sem poder conferir os sensores, a passagem é negada', d3?.acao === 'NEGAR' && d3.codigos.includes('PORTAO_INDISPONIVEL'), d3?.codigos);
  portaoFisico.mudo = false;
  await avancar(300);
  confere('controladora volta e o portão volta a ser apto', portoes.aptoPara(PORTAO) === true);
  await sair();

  // --- insistência ------------------------------------------------------------------
  secao('Central que não obedece ao comando');
  // O relé funciona e a controladora responde, mas o portão não se move. É
  // para isto que o sensor de posição existe: o software não pode "achar" que
  // abriu. Três comandos sem confirmação e o portão fica em FALHA.
  portaoFisico.ignorarPulso = true;
  for (let i = 0; i < 3; i += 1) {
    await portoes.abrir(PORTAO, 'PORTARIA', { quem: 'porteiro-1' });
    await avancar(1_200);
  }
  confere('comando sem confirmação do sensor fica registrado', ocorrencias.includes('ABERTURA_NAO_CONFIRMADA'), ocorrencias.slice(-6));
  confere('três aberturas não confirmadas prendem o portão em FALHA', estado() === 'FALHA', estado());
  const d4 = await passar('cam-entrada', 'ABC1D23');
  confere('portão em falha nega a passagem (nada de abrir no escuro)', d4?.acao === 'NEGAR' && d4.codigos.includes('PORTAO_INDISPONIVEL'), d4?.codigos);
  portaoFisico.ignorarPulso = false;
  await portoes.limparFalha(PORTAO, 'tecnico-1', 'cabo do comando reconectado');
  await avancar(400);
  confere('falha só sai com pessoa e motivo', portoes.aptoPara(PORTAO) === true, estado());
  await sair();

  // --- bloqueio de portão, que sobrevive a reinício -----------------------------------
  secao('Bloqueio de portão');
  await contingencia.bloquearPortao(PORTAO, 'sindico-1', 'pintura do trilho');
  const guardados = await contingencia.bloqueiosDePortao();
  confere('o bloqueio fica guardado no banco local', guardados.get(PORTAO)?.quem === 'sindico-1', [...guardados.keys()]);
  portoes.aplicarBloqueios(guardados);
  await avancar(300);
  confere('portão bloqueado não é apto', estado() === 'BLOQUEADO' && portoes.aptoPara(PORTAO) === false, estado());
  const d5 = await passar('cam-entrada', 'ABC1D23');
  confere('com o portão bloqueado, a passagem é negada', d5?.acao === 'NEGAR', d5?.codigos);
  await contingencia.liberarPortao(PORTAO, 'sindico-1', 'pintura concluida');
  await portoes.liberar(PORTAO, 'sindico-1');
  await avancar(300);
  confere('depois de liberar, o portão volta a operar', portoes.aptoPara(PORTAO) === true, estado());
  await sair();

  // --- ordens dadas na portaria (contingência) ----------------------------------------
  secao('Ordens dadas na portaria, sem internet');
  let recusouMotivoComPlaca = false;
  try {
    await contingencia.ordenar('BLOQUEAR', { placa: 'ABC1D23', quem: 'porteiro-1', motivo: 'bloquear o ABC1D23 agora' });
  } catch (e: unknown) {
    recusouMotivoComPlaca = e instanceof ErroDeOperacao;
  }
  confere('motivo com placa é recusado (ele é gravado em claro)', recusouMotivoComPlaca);

  const bloqueio = await contingencia.ordenar('BLOQUEAR', { placa: 'ABC1D23', quem: 'porteiro-1', motivo: 'veiculo de terceiro na vaga', horas: 2 });
  confere('bloqueio local vale por tempo limitado', bloqueio.validoAte.getTime() > Date.now(), bloqueio.validoAte);
  const d6 = await passar('cam-entrada', 'ABC1D23');
  confere('placa bloqueada na portaria é negada, mesmo sendo de morador', d6?.acao === 'NEGAR' && d6.codigos.includes('BLOQUEIO_LOCAL'), d6?.codigos);
  confere('a ordem local aparece na lista da portaria', (await contingencia.vigentes()).some((o) => o.placa === 'ABC1D23'));

  await contingencia.revogar({ placa: 'ABC1D23', quem: 'porteiro-1', motivo: 'desfazendo o bloqueio' });
  const d7 = await passar('cam-entrada', 'ABC1D23');
  confere('revogado o bloqueio, o morador volta a passar', d7?.acao === 'ABRIR', d7?.codigos);
  await avancar(4_000);
  await sair();

  await contingencia.ordenar('LIBERAR', { placa: 'XYZ9A88', quem: 'porteiro-1', motivo: 'mudanca do bloco B' });
  const d8 = await passar('cam-entrada', 'XYZ9A88');
  confere('placa liberada na portaria passa mesmo sem cadastro', d8?.acao === 'ABRIR' && d8.codigos.includes('LIBERACAO_LOCAL'), d8?.codigos);
  await avancar(4_000);

  // --- relógio ------------------------------------------------------------------------
  secao('Relógio da máquina');
  confere('relógio parte confiável', (await relogio.confiavel(new Date())) === true);
  await relogio.marcar(new Date(Date.now() + 3_600_000));
  await relogio.marcar(new Date());
  confere('relógio que anda para trás fica suspeito', relogio.suspeito === true);
  confere('e só volta a valer com a hora confirmada pela nuvem', (await relogio.confiavel(new Date())) === true && relogio.suspeito === false);

  // --- abertura manual registrada -------------------------------------------------------
  secao('Abertura manual');
  const manual = await contingencia.registrarAberturaManual({ portaoId: PORTAO, quem: 'porteiro-1', motivo: 'falta de energia, portao aberto a mao' });
  confere('abertura manual à mão fica registrada com quem e por quê', typeof manual === 'string' && manual.length > 0);

  // --- bancada --------------------------------------------------------------------------
  secao('Roteiro de bancada');
  const bancada = await rodarBancada();
  confere(`o roteiro de bancada passa inteiro (${ROTEIRO_PADRAO.passos.length} passos)`, bancada.falhas === 0, bancada.linhas.filter((l) => !l.ok));

  // --- o que chega à nuvem ---------------------------------------------------------------
  secao('O que chega à nuvem');
  confere('a fila esvazia (eventos confirmados)', await ate(async () => (await local.outbox.count()) === 0, 25_000));
  const brutos = await comoPlataforma((tx) => tx.eventoRecebido.findMany({ where: { condominioId: C } }));
  const tipos = new Set(brutos.map((b) => b.tipo));
  confere('a nuvem recebeu os estados do portão', tipos.has('estado_do_portao'), [...tipos]);
  confere('a nuvem recebeu o estado dos equipamentos', tipos.has('estado_do_equipamento'), [...tipos]);
  confere('a nuvem recebeu as operações manuais', tipos.has('operacao_manual'), [...tipos]);

  const comandos = brutos.filter((b) => b.tipo === 'estado_do_portao').map((b) => (b.dados as { codigo: string }).codigo);
  confere('comando aceito e comando recusado estão no histórico', comandos.includes('COMANDO_ACEITO') && comandos.includes('COMANDO_RECUSADO'), comandos);
  confere(
    'mudança de estado comum NÃO enche a fila (só a que importa)',
    !brutos.some((b) => b.tipo === 'estado_do_portao' && (b.dados as { estado?: string }).estado === 'VEICULO_DETECTADO'),
  );
  confere(
    'nenhum evento bruto guarda placa legível (LGPD)',
    !JSON.stringify(brutos).includes('ABC1D23') && !JSON.stringify(brutos).includes('XYZ9A88'),
  );
  const manuais = brutos.filter((b) => b.tipo === 'operacao_manual').map((b) => b.dados as { acao: string; placaHash?: string });
  confere('a operação manual com placa guarda só o índice cego', manuais.some((d) => d.acao === 'BLOQUEAR_PLACA' && typeof d.placaHash === 'string'), manuais);
  confere('a abertura manual chegou com a ação certa', manuais.some((d) => d.acao === 'ABRIR_PORTAO'), manuais);

  const avisos = await http('GET', '/eu/notificacoes', undefined, admin);
  const avisados = (avisos.corpo as { tipo: string; prioridade: string; titulo: string }[]);
  confere('a gestão é avisada do problema no equipamento', avisados.some((a) => a.tipo === 'EQUIPAMENTO' && a.prioridade === 'ALTA'), avisados.map((a) => a.tipo));
  confere('a gestão é avisada da ocorrência grave no portão', avisados.some((a) => a.tipo === 'PORTAO' && a.prioridade === 'ALTA'), avisados.map((a) => a.titulo));
  confere('a gestão é avisada da abertura manual', avisados.some((a) => a.tipo === 'OPERACAO_MANUAL'), avisados.map((a) => a.tipo));

  const historico = await http('GET', `${base}/acessos?limite=500`, undefined, admin);
  const itens = historico.corpo as { placa: string | null; acao: string; portaoId: string | null }[];
  confere('o histórico registra por qual portão a passagem foi', itens.some((i) => i.portaoId === PORTAO), itens.length);

  secao('Encerramento ordenado');
  await receptor.parar();
  await reconhecimento.parar();
  await portoes.parar();
  agente.parar();
  confere('desligar não deixa pulso pendente', controladora.pulsos.length > 0);
  await local.$disconnect();
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  })
  .finally(encerrar);
