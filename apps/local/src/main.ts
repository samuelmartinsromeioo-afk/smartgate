import { PrismaClient } from '../gerado/prisma/index.js';
import { Agente } from './agente.js';
import { lerChaves } from './chaves.js';
import { inscrever } from './inscrever.js';
import { leituraDosArgumentos } from './simulador.js';

/**
 * Uso:
 *   node dist/main.js inscrever --api https://api.exemplo --token XXX
 *   node dist/main.js agente
 *   node dist/main.js simular-leitura --placa ABC1D23 --cor prata   (simulador de câmera)
 *   node dist/main.js simular-eventos 10     (desenvolvimento: põe eventos na fila)
 */
function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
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

  if (comando === 'agente') {
    agente.iniciar();
    const sair = () => {
      agente.parar();
      void prisma.$disconnect().then(() => process.exit(0));
    };
    process.on('SIGINT', sair);
    process.on('SIGTERM', sair);
    return;
  }

  throw new Error('Comando desconhecido. Use: inscrever | agente | simular-leitura | simular-eventos');
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
