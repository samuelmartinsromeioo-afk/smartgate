import { readFileSync } from 'node:fs';

import type { Cadastros } from '@sg/protocolo';

import { PrismaClient } from '../gerado/prisma/index.js';
import { Agente } from './agente.js';
import { lerCameras } from './cameras.js';
import { lerCenario, quadrosDoCenario } from './cenario.js';
import { lerChaves } from './chaves.js';
import { inscrever } from './inscrever.js';
import { MotorRemoto } from './motor-remoto.js';
import { Reconhecimento, configuracaoDoPacote } from './reconhecimento.js';
import { Receptor } from './receptor.js';
import { leituraDosArgumentos } from './simulador.js';

/**
 * Uso:
 *   node dist/main.js inscrever --api https://api.exemplo --token XXX
 *   node dist/main.js agente                    canal com a nuvem + receptor das câmeras
 *   node dist/main.js simular-leitura --placa ABC1D23 --cor prata
 *   node dist/main.js simular-cenario cenarios/noite-chuva.json
 *   node dist/main.js simular-eventos 10        (desenvolvimento: põe eventos na fila)
 *
 * Variáveis de ambiente do reconhecimento (Fase 4):
 *   CAMERAS_TOKEN        segredo que as câmeras enviam (mínimo 32 caracteres)
 *   PORTA_DAS_CAMERAS    porta do receptor (padrão 8080)
 *   RECONHECIMENTO_URL   serviço da segunda leitura (sem ela, tudo vira dúvida)
 */
function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Limites do reconhecimento conforme o último pacote aplicado. */
async function configuracaoVigente(prisma: PrismaClient) {
  const p = await prisma.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  return configuracaoDoPacote(p ? (p.cadastros as unknown as Cadastros) : null);
}

async function principal(): Promise<void> {
  const comando = process.argv[2];
  const prisma = new PrismaClient();

  if (comando === 'inscrever') {
    const api = argumento('api');
    const token = argumento('token');
    if (!api || !token) throw new Error('Informe --api e --token.');
    const r = await inscrever(prisma, api, token);
    console.log(`Servidor inscrito: ${r.servidorLocalId} (condomínio ${r.condominioId}).`);
    await prisma.$disconnect();
    return;
  }

  const identidade = await prisma.identidade.findUnique({ where: { id: 1 } });
  const chaves = lerChaves();
  if (identidade == null || chaves == null) throw new Error('Servidor não inscrito. Rode o comando inscrever primeiro.');
  const agente = new Agente(prisma, identidade, chaves.privada);

  if (comando === 'simular-eventos') {
    const n = Number(process.argv[3] ?? '5');
    for (let i = 0; i < n; i += 1) await agente.registrarEvento('diagnostico', { simulado: true, n: i });
    console.log(`${n} eventos na fila.`);
    await prisma.$disconnect();
    return;
  }

  if (comando === 'simular-leitura') {
    const r = await agente.processarLeitura(leituraDosArgumentos(process.argv.slice(3)));
    console.log(`${r.decisao.acao} (${r.decisao.tipo})`);
    for (const m of r.decisao.motivos) console.log(`  - ${m.mensagem}`);
    console.log('Evento na fila; sai para a nuvem quando o agente estiver conectado.');
    await prisma.$disconnect();
    return;
  }

  if (comando === 'simular-cenario') {
    const caminho = process.argv[3];
    if (!caminho) throw new Error('Informe o arquivo do cenário.');
    const cenario = lerCenario(readFileSync(caminho, 'utf8'));
    const cfg = await configuracaoVigente(prisma);
    const url = process.env.RECONHECIMENTO_URL;
    const reconhecimento = new Reconhecimento(
      agente,
      url ? new MotorRemoto({ url, log: () => undefined }) : null,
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
    await prisma.$disconnect();
    return;
  }

  if (comando === 'agente') {
    agente.iniciar();

    // Receptor das câmeras: só sobe com câmera configurada e segredo definido.
    const cameras = lerCameras();
    const token = process.env.CAMERAS_TOKEN ?? '';
    let reconhecimento: Reconhecimento | null = null;
    let receptor: Receptor | null = null;
    if (cameras.length === 0) {
      console.log('[receptor] nenhuma câmera em dados-locais/cameras.json: reconhecimento desligado');
    } else if (token.length < 32) {
      console.log('[receptor] CAMERAS_TOKEN ausente ou curto (mínimo 32 caracteres): reconhecimento desligado');
    } else {
      const url = process.env.RECONHECIMENTO_URL;
      reconhecimento = new Reconhecimento(agente, url ? new MotorRemoto({ url }) : null, await configuracaoVigente(prisma));
      reconhecimento.iniciar();
      receptor = new Receptor(reconhecimento, {
        porta: Number(process.env.PORTA_DAS_CAMERAS ?? '8080'),
        token,
        cameras,
      });
      await receptor.iniciar();
      if (!url) console.log('[receptor] sem RECONHECIMENTO_URL: sem segunda leitura, toda passagem vira dúvida');
    }

    let saindo = false;
    const sair = () => {
      if (saindo) return;
      saindo = true;
      agente.parar();
      void (async () => {
        await receptor?.parar();
        await reconhecimento?.parar();
        await prisma.$disconnect();
        process.exit(0);
      })();
    };
    process.on('SIGINT', sair);
    process.on('SIGTERM', sair);
    return;
  }

  throw new Error('Comando desconhecido. Use: inscrever | agente | simular-leitura | simular-cenario | simular-eventos');
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
