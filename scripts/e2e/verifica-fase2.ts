/**
 * Verificação ponta a ponta da Fase 2 (fundação).
 *
 * Pré-requisitos: API rodando (npm run build && node --env-file=.env apps/api/dist/main.js)
 * e o .env de desenvolvimento. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase2.ts
 *
 * Usa o banco da nuvem de desenvolvimento (cria condomínios e usuários com
 * prefixo e2e-) e, no banco local, um esquema novo por execução (e2e_<id>).
 * Não apaga nada. Só roda contra localhost.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';
import { assinar, gerarParDeChaves, lerMensagem, mensagemDaNuvemSchema } from '@sg/protocolo';
import { WebSocket, WebSocketServer } from 'ws';

import { hashPassword } from '../../apps/api/src/modulos/auth/password.js';
import { totpCode } from '../../apps/api/src/modulos/auth/totp.js';
import { PrismaClient as PrismaLocal } from '../../apps/local/gerado/prisma/index.js';
import { Agente } from '../../apps/local/src/agente.js';
import { lerChaves } from '../../apps/local/src/chaves.js';
import { inscrever } from '../../apps/local/src/inscrever.js';
import { uuidv7 } from '../../apps/local/src/uuidv7.js';

const API = process.env.E2E_API ?? 'http://localhost:4000';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(API)) throw new Error('Este teste só roda contra a API local.');

let ok = 0;
const falhas: string[] = [];
function confere(nome: string, condicao: boolean, detalhe?: unknown): void {
  if (condicao) {
    ok += 1;
    console.log(`  ✓ ${nome}`);
  } else {
    falhas.push(nome);
    console.log(`  ✗ ${nome}${detalhe !== undefined ? ` — ${JSON.stringify(detalhe)}` : ''}`);
  }
}
const secao = (t: string) => console.log(`\n${t}`);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(condicao: () => Promise<boolean>, ms = 15_000): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await condicao()) return true;
    await esperar(200);
  }
  return false;
}

type Resposta = { status: number; corpo: Record<string, unknown> & { [k: string]: unknown } };
async function http(metodo: string, caminho: string, corpo?: unknown, token?: string): Promise<Resposta> {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await r.text();
  return { status: r.status, corpo: texto ? (JSON.parse(texto) as Resposta['corpo']) : {} };
}

const nuvem = new PrismaClient();
const comoPlataforma = <T>(fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>) =>
  nuvem.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true)`;
    return fn(tx);
  });

const sufixo = Date.now().toString(36);
const emailDe = (quem: string) => `e2e-${quem}-${sufixo}@smartgate.test`;

/** Login completo de quem precisa configurar o MFA. Devolve o token de acesso e o segredo. */
async function entrarConfigurandoMfa(email: string, senha: string) {
  const l = await http('POST', '/auth/entrar', { email, senha });
  const desafio = l.corpo.desafio as string;
  const c = await http('POST', '/auth/mfa/configurar', { desafio });
  const segredo = c.corpo.segredo as string;
  const a = await http('POST', '/auth/mfa/ativar', { desafio, codigo: totpCode(segredo) });
  return { login: l, ativar: a, segredo, acesso: a.corpo.acesso as string };
}

async function main(): Promise<void> {
  // --- preparação -------------------------------------------------------------
  // Esquema novo e vazio a cada execução: nada é apagado, nada se mistura.
  const urlLocal = `${process.env.LOCAL_DATABASE_URL!.split('?')[0]}?schema=e2e_${sufixo}`;
  execFileSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'apps/local/prisma/schema.prisma'], {
    env: { ...process.env, LOCAL_DATABASE_URL: urlLocal },
    stdio: 'ignore',
    shell: true,
  });
  const local = new PrismaLocal({ datasources: { db: { url: urlLocal } } });
  process.env.SG_DADOS_LOCAIS = mkdtempSync(join(tmpdir(), 'sg-e2e-'));

  const senhaSuper = `Super-${sufixo}-forte-e2e`;
  await comoPlataforma(async (tx) => {
    const u = await tx.usuario.create({ data: { email: emailDe('super'), nome: 'E2E Super', senhaHash: await hashPassword(senhaSuper) } });
    await tx.papelDoUsuario.create({ data: { usuarioId: u.id, papel: 'SUPERADMIN' } });
  });

  // --- login e MFA ----------------------------------------------------------------
  secao('Login e MFA');
  confere('rota protegida sem login dá 401', (await http('GET', '/plataforma/condominios')).status === 401);
  const errada = await http('POST', '/auth/entrar', { email: emailDe('super'), senha: 'senha-errada-123' });
  const inexistente = await http('POST', '/auth/entrar', { email: emailDe('ninguem'), senha: 'senha-errada-123' });
  confere('senha errada e e-mail inexistente dão a MESMA resposta', errada.status === 401 && JSON.stringify(errada.corpo) === JSON.stringify(inexistente.corpo));

  const l1 = await http('POST', '/auth/entrar', { email: emailDe('super'), senha: senhaSuper });
  confere('SUPERADMIN sem MFA é obrigado a configurar (não recebe token)', l1.corpo.etapa === 'CONFIGURAR_MFA' && l1.corpo.acesso === undefined, l1.corpo);
  const cfg = await http('POST', '/auth/mfa/configurar', { desafio: l1.corpo.desafio });
  const segredoSuper = cfg.corpo.segredo as string;
  confere('configurar MFA devolve segredo e URL otpauth', typeof segredoSuper === 'string' && String(cfg.corpo.url).startsWith('otpauth://totp/SmartGate'));
  const ativErrado = await http('POST', '/auth/mfa/ativar', { desafio: l1.corpo.desafio, codigo: '000000' });
  confere('código errado não ativa o MFA', ativErrado.status === 401);
  const codigoUsado = totpCode(segredoSuper);
  const ativ = await http('POST', '/auth/mfa/ativar', { desafio: l1.corpo.desafio, codigo: codigoUsado });
  const recuperacao = ativ.corpo.codigosDeRecuperacao as string[];
  confere('ativar MFA entrega tokens e 10 códigos de recuperação', ativ.corpo.etapa === 'PRONTO' && recuperacao?.length === 10);
  const superToken = ativ.corpo.acesso as string;
  const eu = await http('GET', '/auth/eu', undefined, superToken);
  confere('/auth/eu mostra MFA ativo e papel SUPERADMIN', eu.corpo.mfaAtivo === true && JSON.stringify(eu.corpo.papeis).includes('SUPERADMIN'));

  const l2 = await http('POST', '/auth/entrar', { email: emailDe('super'), senha: senhaSuper });
  confere('com MFA ativo, a senha sozinha não basta', l2.corpo.etapa === 'MFA' && l2.corpo.acesso === undefined);
  const reuso = await http('POST', '/auth/mfa', { desafio: l2.corpo.desafio, codigo: codigoUsado });
  confere('o MESMO código TOTP não vale duas vezes', reuso.status === 401);
  const porRecuperacao = await http('POST', '/auth/mfa', { desafio: l2.corpo.desafio, codigo: recuperacao[0] });
  confere('código de recuperação permite entrar', porRecuperacao.corpo.etapa === 'PRONTO');
  const l3 = await http('POST', '/auth/entrar', { email: emailDe('super'), senha: senhaSuper });
  const recuperacaoDeNovo = await http('POST', '/auth/mfa', { desafio: l3.corpo.desafio, codigo: recuperacao[0] });
  confere('código de recuperação vale uma vez só', recuperacaoDeNovo.status === 401);
  confere('desafio de MFA não serve como token de acesso', (await http('GET', '/auth/eu', undefined, l3.corpo.desafio as string)).status === 401);

  // --- sessão ------------------------------------------------------------------------
  secao('Sessão');
  const r1 = porRecuperacao.corpo.renovacao as string;
  const ren = await http('POST', '/auth/renovar', { renovacao: r1 });
  confere('renovar troca os tokens', ren.corpo.etapa === 'PRONTO' && ren.corpo.renovacao !== r1);
  const roubo = await http('POST', '/auth/renovar', { renovacao: r1 });
  confere('reusar token já trocado é recusado', roubo.status === 401);
  confere('…e derruba a família inteira (o token novo também morre)', (await http('POST', '/auth/renovar', { renovacao: ren.corpo.renovacao })).status === 401);
  confere('…e o acesso da sessão nova cai na hora', (await http('GET', '/auth/eu', undefined, ren.corpo.acesso as string)).status === 401);
  const reusoAuditado = await comoPlataforma((tx) => tx.registroDeAuditoria.count({ where: { acao: 'SESSAO_REUSO_DE_TOKEN', criadoEm: { gte: new Date(Date.now() - 60_000) } } }));
  confere('reuso de token fica na auditoria', reusoAuditado >= 1);

  // --- condomínios e isolamento ----------------------------------------------------------
  secao('Condomínios e isolamento');
  const cA = await http('POST', '/plataforma/condominios', { nome: `E2E Residencial A ${sufixo}` }, superToken);
  const cB = await http('POST', '/plataforma/condominios', { nome: `E2E Residencial B ${sufixo}` }, superToken);
  const A = cA.corpo.id as string;
  const B = cB.corpo.id as string;
  confere('SUPERADMIN cria condomínios', cA.status === 201 && cB.status === 201);

  const uA = await http('POST', `/plataforma/condominios/${A}/usuarios`, { email: emailDe('admin-a'), nome: 'Admin A', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const uB = await http('POST', `/plataforma/condominios/${B}/usuarios`, { email: emailDe('admin-b'), nome: 'Admin B', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const uM = await http('POST', `/plataforma/condominios/${A}/usuarios`, { email: emailDe('morador'), nome: 'Morador', papel: 'MORADOR' }, superToken);
  confere('usuários criados com senha inicial', typeof uA.corpo.senhaInicial === 'string' && typeof uM.corpo.senhaInicial === 'string');

  const adminA = await entrarConfigurandoMfa(emailDe('admin-a'), uA.corpo.senhaInicial as string);
  confere('ADMIN_CONDOMINIO também é obrigado a ter MFA', adminA.login.corpo.etapa === 'CONFIGURAR_MFA' && adminA.ativar.corpo.etapa === 'PRONTO');
  const adminB = await entrarConfigurandoMfa(emailDe('admin-b'), uB.corpo.senhaInicial as string);
  const morador = await http('POST', '/auth/entrar', { email: emailDe('morador'), senha: uM.corpo.senhaInicial });
  confere('MORADOR entra sem MFA (opcional para ele)', morador.corpo.etapa === 'PRONTO');

  confere('admin A vê o próprio condomínio', (await http('GET', `/condominios/${A}/servidores-locais`, undefined, adminA.acesso)).status === 200);
  confere('admin A NÃO vê o condomínio B (403)', (await http('GET', `/condominios/${B}/eventos`, undefined, adminA.acesso)).status === 403);
  confere('admin B NÃO vê o condomínio A (403)', (await http('GET', `/condominios/${A}/eventos`, undefined, adminB.acesso)).status === 403);
  confere('admin de condomínio NÃO acessa a plataforma (403)', (await http('GET', '/plataforma/condominios', undefined, adminA.acesso)).status === 403);
  confere('morador NÃO acessa a gestão do próprio condomínio (403)', (await http('GET', `/condominios/${A}/eventos`, undefined, morador.corpo.acesso as string)).status === 403);
  confere('id malformado dá 400, não 500', (await http('GET', '/condominios/nao-e-uuid/eventos', undefined, adminA.acesso)).status === 400);

  secao('Isolamento no banco (RLS)');
  confere('sem contexto, o banco não mostra NENHUM condomínio', (await nuvem.condominio.count()) === 0);
  const vistosPorA = await nuvem.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'condominio', true), set_config('sg.condominio', ${A}, true)`;
    return tx.condominio.findMany({ select: { id: true } });
  });
  confere('no contexto de A, só A existe', vistosPorA.length === 1 && vistosPorA[0]?.id === A);
  let escreveuEmB = true;
  try {
    await nuvem.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sg.escopo', 'condominio', true), set_config('sg.condominio', ${A}, true)`;
      await tx.registroDeAuditoria.create({ data: { acao: 'E2E_INVASAO', condominioId: B } });
    });
  } catch {
    escreveuEmB = false;
  }
  confere('no contexto de A, gravar dado de B é recusado', !escreveuEmB);

  secao('Auditoria imutável');
  const apagar = async (sql: string) => {
    try {
      await nuvem.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true)`;
        await tx.$executeRawUnsafe(sql);
      });
      return true;
    } catch {
      return false;
    }
  };
  confere('UPDATE na auditoria é recusado', !(await apagar(`UPDATE audit_logs SET acao = 'X' WHERE acao = 'CONDOMINIO_CRIADO'`)));
  confere('DELETE na auditoria é recusado', !(await apagar(`DELETE FROM audit_logs WHERE acao = 'CONDOMINIO_CRIADO'`)));
  confere('TRUNCATE na auditoria é recusado', !(await apagar('TRUNCATE audit_logs')));
  const auditado = await comoPlataforma((tx) => tx.registroDeAuditoria.count({ where: { condominioId: A, acao: { in: ['CONDOMINIO_CRIADO', 'PAPEL_CONCEDIDO'] } } }));
  confere('criação de condomínio e concessão de papel ficam na auditoria', auditado >= 3);

  // --- servidor local ------------------------------------------------------------------
  secao('Inscrição do servidor local');
  const s1 = await http('POST', `/plataforma/condominios/${A}/servidores-locais`, { nome: 'Portaria principal' }, superToken);
  const token = s1.corpo.token as string;
  confere('cadastrar servidor gera token de instalação', s1.status === 201 && token?.length >= 40);
  const tokenNoBanco = await comoPlataforma((tx) => tx.tokenDeInscricao.findFirst({ where: { servidorLocalId: s1.corpo.servidorLocalId as string } }));
  confere('o token NÃO fica no banco, só o hash', tokenNoBanco != null && tokenNoBanco.tokenHash !== token && !JSON.stringify(tokenNoBanco).includes(token));
  const insc = await inscrever(local, API, token);
  confere('servidor se inscreve com o token', insc.servidorLocalId === s1.corpo.servidorLocalId && insc.condominioId === A);
  const outraChave = gerarParDeChaves();
  const reusoToken = await http('POST', '/sync/inscricao', { token, chavePublica: outraChave.publica });
  confere('token de instalação vale uma vez só', reusoToken.status === 401);
  const s2 = await http('POST', `/plataforma/condominios/${A}/servidores-locais`, { nome: 'Vencido' }, superToken);
  await comoPlataforma((tx) => tx.tokenDeInscricao.updateMany({ where: { servidorLocalId: s2.corpo.servidorLocalId as string }, data: { expiraEm: new Date(Date.now() - 1000) } }));
  confere('token vencido é recusado', (await http('POST', '/sync/inscricao', { token: s2.corpo.token, chavePublica: outraChave.publica })).status === 401);
  confere('chave pública que não é Ed25519 é recusada', (await http('POST', '/sync/inscricao', { token: 'x'.repeat(43), chavePublica: 'AAAA' })).status === 400);

  const identidade = (await local.identidade.findUniqueOrThrow({ where: { id: 1 } }));
  const minhaChave = lerChaves()!;
  const servidorId = identidade.servidorLocalId;

  /** Conecta "na mão" ao canal. Devolve o código de fechamento, ou o socket se ficou aberto. */
  function conectarCru(chavePrivada: string, op: { nonceErrado?: boolean; idDeOutro?: string; versao?: number } = {}) {
    return new Promise<{ fechado: number | null; ws: WebSocket; mensagens: unknown[] }>((resolve) => {
      const ws = new WebSocket(`${API.replace('http', 'ws')}/sync`);
      const mensagens: unknown[] = [];
      let fechado: number | null = null;
      ws.on('message', (d) => {
        const m = lerMensagem(mensagemDaNuvemSchema, d.toString());
        mensagens.push(m);
        if (m?.tipo === 'desafio') {
          const conteudo = { servidorLocalId: op.idDeOutro ?? servidorId, nonce: op.nonceErrado ? 'A'.repeat(43) : m.nonce, em: new Date().toISOString() };
          ws.send(JSON.stringify({ tipo: 'resposta', ...conteudo, versaoDoPacote: op.versao ?? 999, versaoDoSoftware: 'e2e', assinatura: assinar(chavePrivada, 'sg/desafio/v1', conteudo) }));
        }
      });
      ws.on('close', (c) => (fechado = c));
      ws.on('error', () => undefined);
      setTimeout(() => resolve({ fechado, ws, mensagens }), 1500);
    });
  }

  secao('Canal de sincronização');
  const chaveErrada = await conectarCru(outraChave.privada);
  confere('assinatura com chave errada: conexão recusada (4003)', chaveErrada.fechado === 4003);
  const nonceErrado = await conectarCru(minhaChave.privada, { nonceErrado: true });
  confere('resposta a outro desafio (replay): recusada', nonceErrado.fechado === 4003);
  const lixo = await new Promise<number | null>((resolve) => {
    const ws = new WebSocket(`${API.replace('http', 'ws')}/sync`);
    ws.on('open', () => ws.send('{"tipo":"eventos","eventos":[]}'));
    ws.on('close', (c) => resolve(c));
    ws.on('error', () => undefined);
  });
  confere('mensagem fora do protocolo derruba a conexão', lixo === 1008 || lixo === 4003);

  const logs: string[] = [];
  const opcoes = { intervaloDoOutboxMs: 200, log: (m: string) => logs.push(m) };
  let agente = new Agente(local, identidade, minhaChave.privada, opcoes);
  agente.iniciar();
  confere('agente conecta e aplica o pacote assinado (versão 1)', await ate(async () => (await agente.versaoAtual()) === 1));
  const pacote = await local.pacoteAplicado.findUnique({ where: { versao: 1 } });
  confere('pacote traz o condomínio e a configuração aprovada (cache 7 dias, emergência 20 min)', JSON.stringify(pacote?.cadastros).includes('"diasMaximosSemSincronizar":7') && JSON.stringify(pacote?.cadastros).includes('"minutosDoModoEmergencia":20'));
  confere('a nuvem registra a versão aplicada', await ate(async () => (await comoPlataforma((tx) => tx.servidorLocal.findUniqueOrThrow({ where: { id: servidorId } }))).versaoAplicada === 1));

  secao('Outbox: cada evento chega exatamente uma vez');
  const ids: string[] = [];
  for (let i = 0; i < 250; i += 1) ids.push(await agente.registrarEvento('diagnostico', { e2e: true, i }));
  const naNuvem = () => comoPlataforma((tx) => tx.eventoRecebido.count({ where: { id: { in: ids } } }));
  confere('250 eventos chegam (lotes de 100) e saem da fila', await ate(async () => (await local.outbox.count()) === 0 && (await naNuvem()) === 250));

  // Queda no meio do envio.
  agente.parar();
  const ids2: string[] = [];
  for (let i = 0; i < 150; i += 1) ids2.push(await agente.registrarEvento('diagnostico', { e2e: true, lote: 2, i }));
  agente = new Agente(local, identidade, minhaChave.privada, opcoes);
  agente.iniciar();
  await ate(async () => (await local.outbox.count()) < 150, 10_000);
  agente.parar(); // cai no meio
  await esperar(300);
  agente = new Agente(local, identidade, minhaChave.privada, opcoes);
  agente.iniciar();
  const todos = [...ids, ...ids2];
  confere('após cair no meio e voltar, os 400 eventos estão lá, sem faltar', await ate(async () => (await local.outbox.count()) === 0 && (await comoPlataforma((tx) => tx.eventoRecebido.count({ where: { id: { in: todos } } }))) === 400));
  agente.parar();
  await esperar(300);

  // Reenvio explícito do mesmo lote: idempotente.
  const cru = await conectarCru(minhaChave.privada);
  const confirmacao = new Promise<string[]>((resolve) => {
    cru.ws.on('message', (d) => {
      const m = lerMensagem(mensagemDaNuvemSchema, d.toString());
      if (m?.tipo === 'eventos_confirmados') resolve(m.ids);
    });
  });
  const repetidos = ids.slice(0, 50).map((id) => ({ id, tipo: 'diagnostico', ocorridoEm: new Date().toISOString(), dados: { repetido: true } }));
  cru.ws.send(JSON.stringify({ tipo: 'eventos', eventos: repetidos }));
  const confirmados = await Promise.race([confirmacao, esperar(5000).then(() => [] as string[])]);
  confere('reenvio do mesmo lote é confirmado…', confirmados.length === 50);
  confere('…sem duplicar nada na nuvem', (await comoPlataforma((tx) => tx.eventoRecebido.count({ where: { id: { in: todos } } }))) === 400);
  cru.ws.close();
  confere('DELETE de evento recebido é recusado', !(await apagar(`DELETE FROM local_sync_events WHERE id = '${ids[0]}'`)));
  confere('UPDATE de evento recebido é recusado', !(await apagar(`UPDATE local_sync_events SET tipo = 'x' WHERE id = '${ids[0]}'`)));

  secao('Eventos e isolamento');
  const evA = await http('GET', `/condominios/${A}/eventos`, undefined, adminA.acesso);
  confere('admin A vê os eventos do servidor de A', evA.status === 200 && Array.isArray(evA.corpo) && (evA.corpo as unknown as unknown[]).length === 100);
  const evB = await http('GET', `/condominios/${B}/eventos`, undefined, adminB.acesso);
  confere('admin B não vê nenhum evento de A', evB.status === 200 && (evB.corpo as unknown as unknown[]).length === 0);

  secao('Pacotes forjados (nuvem falsa)');
  const falsa = new WebSocketServer({ port: 0 });
  await new Promise((r) => falsa.on('listening', r));
  const porta = (falsa.address() as { port: number }).port;
  const pacotesFalsos: Array<Record<string, unknown>> = [];
  falsa.on('connection', (ws) => {
    ws.send(JSON.stringify({ tipo: 'desafio', nonce: 'B'.repeat(43), em: new Date().toISOString() }));
    for (const p of pacotesFalsos) ws.send(JSON.stringify(p));
  });
  const cadastros = (pacote!.cadastros as Record<string, unknown>);
  const forjar = (chave: string, mudar: Record<string, unknown>) => {
    const conteudo = { servidorLocalId: servidorId, condominioId: A, versao: 50, geradoEm: new Date().toISOString(), cadastros, ...mudar };
    return { tipo: 'pacote', ...conteudo, assinatura: assinar(chave, 'sg/pacote/v1', conteudo) };
  };
  pacotesFalsos.push(forjar(gerarParDeChaves().privada, {}));
  pacotesFalsos.push(forjar(process.env.NUVEM_CHAVE_PRIVADA!, { servidorLocalId: uuidv7() }));
  pacotesFalsos.push(forjar(process.env.NUVEM_CHAVE_PRIVADA!, { versao: 1 }));
  const adulterado = forjar(process.env.NUVEM_CHAVE_PRIVADA!, { versao: 60 });
  pacotesFalsos.push({ ...adulterado, cadastros: { ...cadastros, configuracao: { ...(cadastros.configuracao as object), diasMaximosSemSincronizar: 30 } } });
  const enganado = new Agente(local, { ...identidade, apiUrl: `http://localhost:${porta}` }, minhaChave.privada, opcoes);
  enganado.iniciar();
  await ate(async () => (await local.outbox.count({ where: { tipo: 'diagnostico', dados: { path: ['problema'], string_starts_with: 'PACOTE_RECUSADO' } } })) >= 4, 8000);
  enganado.parar();
  falsa.close();
  const problemas = (await local.outbox.findMany({ where: { tipo: 'diagnostico' } })).map((e) => (e.dados as { problema?: string }).problema);
  confere('pacote assinado por outra chave: recusado', problemas.includes('PACOTE_RECUSADO:ASSINATURA_INVALIDA'));
  confere('pacote para outro servidor: recusado', problemas.includes('PACOTE_RECUSADO:PACOTE_DE_OUTRO_DESTINO'));
  confere('pacote de versão antiga (rollback): recusado', problemas.includes('PACOTE_RECUSADO:VERSAO_ANTIGA'));
  confere('pacote adulterado depois de assinado: recusado', problemas.filter((p) => p === 'PACOTE_RECUSADO:ASSINATURA_INVALIDA').length >= 2);
  confere('nenhum pacote falso foi aplicado', (await agente.versaoAtual()) === 1);

  secao('Nova versão e revogação');
  await comoPlataforma((tx) => tx.condominio.update({ where: { id: A }, data: { versaoDosCadastros: 2 } }));
  agente = new Agente(local, identidade, minhaChave.privada, opcoes);
  agente.iniciar();
  confere('nova versão dos cadastros chega na reconexão', await ate(async () => (await agente.versaoAtual()) === 2));
  await ate(async () => agente.conectado);
  const painel = (await http('GET', `/plataforma/condominios/${A}/servidores-locais`, undefined, superToken)).corpo as unknown as Array<{ id: string; conectado: boolean }>;
  confere('painel mostra o servidor conectado', painel.some((s) => s.id === servidorId && s.conectado));
  confere('revogar responde 204', (await http('POST', `/plataforma/servidores-locais/${servidorId}/revogar`, undefined, superToken)).status === 204);
  confere('revogado: a conexão aberta cai na hora', await ate(async () => !agente.conectado, 5000));
  agente.parar();
  confere('revogado: nem com a chave certa reconecta', (await conectarCru(minhaChave.privada)).fechado === 4003);

  // --- bloqueio e limites (por último: deixam a conta e o IP travados) -------------------
  secao('Bloqueio e limite de tentativas');
  for (let i = 0; i < 5; i += 1) await http('POST', '/auth/entrar', { email: emailDe('morador'), senha: `errada-${i}-xxxx` });
  const bloqueado = await http('POST', '/auth/entrar', { email: emailDe('morador'), senha: uM.corpo.senhaInicial });
  confere('5 senhas erradas bloqueiam a conta (nem a certa entra)', bloqueado.status === 403 && bloqueado.corpo.codigo === 'CONTA_BLOQUEADA_TEMPORARIAMENTE');
  let limitado = false;
  for (let i = 0; i < 25 && !limitado; i += 1) limitado = (await http('POST', '/auth/entrar', { email: 'x', senha: 'y' })).status === 429;
  confere('excesso de tentativas por IP recebe 429', limitado);

  await local.$disconnect();
}

main()
  .catch((e: unknown) => {
    console.error(e);
    falhas.push('erro inesperado');
  })
  .finally(async () => {
    await nuvem.$disconnect();
    console.log(`\n${ok} verificações ok, ${falhas.length} falha(s).`);
    process.exit(falhas.length > 0 ? 1 : 0);
  });
