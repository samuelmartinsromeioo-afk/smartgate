/**
 * Verificação ponta a ponta da Fase 7 — segurança da informação (§19).
 *
 * Esta suíte ATACA a própria API. Cada verificação é um abuso concreto que
 * alguém tentaria, e o que se afirma é que a API recusou: acesso sem login,
 * escalada de privilégio, travessia entre condomínios e entre unidades,
 * injeção de SQL, XSS, CSRF, reuso de token, repetição de comando e
 * adulteração de parâmetro e de evento.
 *
 * Por que ponta a ponta e não teste de unidade: a regra de "esconder botão não
 * é controle de acesso" (§14) só se prova chamando a rota por HTTP, sem passar
 * pela tela. Um teste de unidade do controlador não enxergaria a guarda, o
 * RLS, nem a ordem em que eles atuam.
 *
 * Pré-requisito: API rodando. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase7.ts
 */
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { totpCode } from '../../apps/api/src/modulos/auth/totp.js';
import { Cifra } from '../../apps/api/src/nucleo/seguranca/cifra.js';
import {
  API,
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

/** Payloads de injeção usados em vários campos. */
const SQLI = [
  "' OR '1'='1",
  "'; DROP TABLE users; --",
  "' UNION SELECT senha_hash FROM users --",
  "1'; UPDATE vehicles SET situacao='ATIVO' WHERE '1'='1",
];
const XSS = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'javascript:alert(document.cookie)'];

/**
 * A rota `POST /auth/entrar` aceita 20 chamadas por minuto por IP (§14), e esta
 * suíte precisa de mais do que isso: ela entra como sete pessoas diferentes e
 * ainda erra senha de propósito.
 *
 * A saída NÃO é afrouxar o limite para o teste passar — ele é um controle de
 * verdade, e um teste que exige desligá-lo não está medindo o sistema que vai
 * para produção. Então a suíte respeita o próprio limite: conta os logins e,
 * ao chegar perto do teto, espera a janela virar. Quem chama só precisa
 * lembrar de avisar aqui antes de entrar.
 */
const TETO_DE_LOGINS = 18;
let loginsNaJanela = 0;
let janelaComecouEm = Date.now();
async function antesDeEntrar(): Promise<void> {
  if (Date.now() - janelaComecouEm >= 60_000) {
    loginsNaJanela = 0;
    janelaComecouEm = Date.now();
  }
  if (loginsNaJanela >= TETO_DE_LOGINS) {
    const faltam = 61_000 - (Date.now() - janelaComecouEm);
    console.log(`  … esperando ${Math.ceil(faltam / 1000)}s: o limite de logins por minuto é do próprio sistema`);
    await esperar(faltam);
    loginsNaJanela = 0;
    janelaComecouEm = Date.now();
  }
  loginsNaJanela += 1;
}

/** `POST /auth/entrar` respeitando o limite da rota. */
async function entrarCru(corpo: unknown) {
  await antesDeEntrar();
  return http('POST', '/auth/entrar', corpo);
}

async function main(): Promise<void> {
  await antesDeEntrar();
  const superToken = await superadminDeTeste();

  // --- montagem: dois condomínios, com gente em cada um ----------------------
  secao('Montagem: dois condomínios vizinhos');

  const cA = (await http('POST', '/plataforma/condominios', { nome: `Alfa ${sufixo}` }, superToken)).corpo as { id: string };
  const cB = (await http('POST', '/plataforma/condominios', { nome: `Beta ${sufixo}` }, superToken)).corpo as { id: string };
  confere('dois condomínios criados', typeof cA.id === 'string' && typeof cB.id === 'string', { cA, cB });

  /** Cria usuário com papel no condomínio e devolve o token já logado. */
  async function pessoa(cid: string, quem: string, papel: 'SINDICO' | 'PORTEIRO' | 'MORADOR') {
    const email = emailDe(quem);
    const r = await http('POST', `/plataforma/condominios/${cid}/usuarios`, { email, nome: `E2E ${quem}`, papel }, superToken);
    const senha = r.corpo.senhaInicial as string;
    await antesDeEntrar();
    // SINDICO exige MFA (§14); MORADOR e PORTEIRO, não.
    const acesso = papel === 'SINDICO' ? (await entrarConfigurandoMfa(email, senha)).acesso : await entrar(email, senha);
    return { email, senha, acesso, usuarioId: r.corpo.usuarioId as string };
  }

  const sindicoA = await pessoa(cA.id, 'f7-sindico-a', 'SINDICO');
  const porteiroA = await pessoa(cA.id, 'f7-porteiro-a', 'PORTEIRO');
  const sindicoB = await pessoa(cB.id, 'f7-sindico-b', 'SINDICO');

  const un1 = (await http('POST', `/condominios/${cA.id}/unidades`, { bloco: 'A', numero: '101' }, sindicoA.acesso)).corpo as { id: string };
  const un2 = (await http('POST', `/condominios/${cA.id}/unidades`, { bloco: 'A', numero: '102' }, sindicoA.acesso)).corpo as { id: string };
  const unB = (await http('POST', `/condominios/${cB.id}/unidades`, { bloco: 'U', numero: '1' }, sindicoB.acesso)).corpo as { id: string };
  confere('três unidades criadas', [un1.id, un2.id, unB.id].every((x) => typeof x === 'string'), { un1, un2, unB });

  const m1 = await http('POST', `/condominios/${cA.id}/moradores`, { email: emailDe('f7-morador-1'), nome: 'E2E Morador Um', unidadeId: un1.id }, sindicoA.acesso);
  const m2 = await http('POST', `/condominios/${cA.id}/moradores`, { email: emailDe('f7-morador-2'), nome: 'E2E Morador Dois', unidadeId: un2.id }, sindicoA.acesso);
  await antesDeEntrar();
  const morador1 = { acesso: await entrar(emailDe('f7-morador-1'), m1.corpo.senhaInicial as string), usuarioId: m1.corpo.usuarioId as string };
  await antesDeEntrar();
  const morador2 = { acesso: await entrar(emailDe('f7-morador-2'), m2.corpo.senhaInicial as string), usuarioId: m2.corpo.usuarioId as string };
  confere('dois moradores, em unidades diferentes', typeof morador1.acesso === 'string' && typeof morador2.acesso === 'string');

  // Um veículo de cada unidade, para os testes de travessia.
  const v1 = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: un1.id, placa: 'AAA1A11', cor: 'prata' }, sindicoA.acesso);
  const v2 = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: un2.id, placa: 'BBB2B22', cor: 'preto' }, sindicoA.acesso);
  const vB = await http('POST', `/condominios/${cB.id}/veiculos`, { unidadeId: unB.id, placa: 'CCC3C33', cor: 'branco' }, sindicoB.acesso);
  confere('um veículo por unidade', [v1, v2, vB].every((r) => r.status === 201 || r.status === 200), {
    v1: v1.status,
    v2: v2.status,
    vB: vB.status,
  });

  // =========================================================================
  secao('1. Limite de tentativas e bloqueio de conta');
  // =========================================================================
  //
  // Esta seção vem ANTES das outras de propósito. A conta trava em 5 erros, e
  // a rota /auth/entrar também tem limite por IP (20 por minuto); como a suíte
  // inteira faz login pela mesma rota e do mesmo IP, no fim dela o limite de
  // IP responderia primeiro e a trava da CONTA nunca seria exercitada. Medir
  // aqui, com a cota ainda inteira, é o que torna o resultado verdadeiro.

  const alvo = await pessoa(cA.id, 'f7-forca-bruta', 'MORADOR');
  let travou = false;
  for (let i = 0; i < 7 && !travou; i += 1) {
    const r = await entrarCru({ email: alvo.email, senha: `errada-${i}` });
    travou = r.status === 403 && r.corpo.codigo === 'CONTA_BLOQUEADA_TEMPORARIAMENTE';
  }
  confere('a conta trava depois de erros seguidos', travou);

  const travaNoBanco = await comoPlataforma((tx) =>
    tx.usuario.findUniqueOrThrow({ where: { email: alvo.email }, select: { falhasDeLogin: true, bloqueadoAte: true } }),
  );
  confere('e a trava fica registrada na conta, não só na memória da API', travaNoBanco.bloqueadoAte != null, travaNoBanco);

  const comSenhaCerta = await entrarCru({ email: alvo.email, senha: alvo.senha });
  confere('a senha CERTA também não passa durante o bloqueio', comSenhaCerta.status === 403, { status: comSenhaCerta.status, corpo: comSenhaCerta.corpo });

  // =========================================================================
  secao('2. Acesso sem autenticação');
  // =========================================================================

  const rotasFechadas: [string, string][] = [
    ['GET', '/auth/eu'],
    ['GET', '/plataforma/visao-geral'],
    ['GET', '/plataforma/condominios'],
    ['GET', `/condominios/${cA.id}/painel`],
    ['GET', `/condominios/${cA.id}/veiculos`],
    ['GET', `/condominios/${cA.id}/unidades`],
    ['GET', `/condominios/${cA.id}/moradores`],
    ['GET', `/condominios/${cA.id}/visitantes`],
    ['GET', `/condominios/${cA.id}/acessos`],
    ['GET', `/condominios/${cA.id}/auditoria`],
    ['GET', `/condominios/${cA.id}/equipamentos`],
    ['GET', `/condominios/${cA.id}/portaria/usuarios`],
    ['GET', '/eu/condominios'],
    ['GET', '/eu/notificacoes'],
    ['POST', `/condominios/${cA.id}/emergencias`],
    ['POST', `/condominios/${cA.id}/veiculos`],
    ['POST', '/plataforma/condominios'],
  ];
  for (const [metodo, caminho] of rotasFechadas) {
    const r = await http(metodo, caminho, metodo === 'POST' ? {} : undefined);
    confere(`sem token: ${metodo} ${caminho} → 401`, r.status === 401, { status: r.status, corpo: r.corpo });
  }

  const comLixo = await http('GET', '/auth/eu', undefined, 'nao-e-um-jwt');
  confere('token inventado é recusado', comLixo.status === 401, comLixo.corpo);

  // Token assinado por outra chave: tem o formato certo e mesmo assim não vale.
  const outroJwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
    Buffer.from(JSON.stringify({ sub: morador1.usuarioId, sid: randomUUID(), typ: 'acesso', exp: 9_999_999_999 })).toString('base64url') +
    '.assinatura-de-outra-chave';
  const rOutro = await http('GET', '/auth/eu', undefined, outroJwt);
  confere('JWT com outra assinatura é recusado', rOutro.status === 401, rOutro.corpo);

  // O token de DESAFIO de MFA não serve como token de acesso.
  const desafio = (await entrarCru({ email: sindicoA.email, senha: sindicoA.senha })).corpo.desafio as string;
  const rDesafio = await http('GET', '/auth/eu', undefined, desafio);
  confere('desafio de MFA não vale como token de acesso', rDesafio.status === 401, rDesafio.corpo);

  // =========================================================================
  secao('3. Escalada de privilégio');
  // =========================================================================

  const daPlataforma: [string, string][] = [
    ['GET', '/plataforma/visao-geral'],
    ['GET', '/plataforma/condominios'],
    ['GET', '/plataforma/auditoria'],
    ['POST', '/plataforma/condominios'],
    ['POST', `/plataforma/condominios/${cA.id}/usuarios`],
    ['POST', `/plataforma/condominios/${cA.id}/servidores-locais`],
    // Portão é da plataforma: nem a síndica cria (instalação e contrato).
    ['GET', `/plataforma/condominios/${cA.id}/portoes`],
    ['POST', `/plataforma/condominios/${cA.id}/portoes`],
    // Configuração também: ela decide quando o portão abre sozinho, e saiu das
    // mãos do síndico em 21/12/2026 justamente por isso.
    ['PUT', `/plataforma/condominios/${cA.id}/configuracao`],
    ['POST', '/plataforma/manutencao/retencao'],
  ];
  for (const [metodo, caminho] of daPlataforma) {
    for (const [quem, token] of [
      ['síndica', sindicoA.acesso],
      ['porteiro', porteiroA.acesso],
      ['morador', morador1.acesso],
    ] as const) {
      const r = await http(metodo, caminho, metodo === 'POST' ? {} : undefined, token);
      confere(`${quem} em ${metodo} ${caminho} → 403`, r.status === 403, { status: r.status, corpo: r.corpo });
    }
  }

  // Morador tentando agir como gestão no próprio condomínio.
  const comoGestao: [string, string, unknown][] = [
    ['POST', `/condominios/${cA.id}/unidades`, { bloco: 'Z', numero: '999' }],
    ['POST', `/condominios/${cA.id}/moradores`, { email: emailDe('f7-invasor'), nome: 'Invasor', unidadeId: un1.id }],
  ];
  for (const [metodo, caminho, corpo] of comoGestao) {
    const r = await http(metodo, caminho, corpo, morador1.acesso);
    confere(`morador em ${metodo} ${caminho} → 403`, r.status === 403, { status: r.status, corpo: r.corpo });
  }

  // O morador cadastra o próprio veículo, mas NÃO aprova: aprovar é da gestão.
  const vMeu = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: un1.id, placa: 'DDD4D44', cor: 'azul' }, morador1.acesso);
  confere('morador cadastra veículo da própria unidade', vMeu.status === 201 || vMeu.status === 200, { status: vMeu.status, corpo: vMeu.corpo });
  confere('e ele nasce PENDENTE, não ATIVO', vMeu.corpo.situacao === 'PENDENTE', vMeu.corpo);
  const aprovarSozinho = await http('POST', `/condominios/${cA.id}/veiculos/${vMeu.corpo.id}/aprovar`, {}, morador1.acesso);
  confere('morador não aprova o próprio veículo → 403', aprovarSozinho.status === 403, { status: aprovarSozinho.status, corpo: aprovarSozinho.corpo });

  // Senha da portaria: só a gestão define (ela vira comando físico no condomínio).
  const senhaPelaPorta = await http('PUT', `/condominios/${cA.id}/portaria/usuarios/${porteiroA.usuarioId}/senha`, { senha: `Invasor-${sufixo}-forte` }, morador1.acesso);
  confere('morador não define senha de portaria → 403', senhaPelaPorta.status === 403, { status: senhaPelaPorta.status, corpo: senhaPelaPorta.corpo });
  const senhaPeloPorteiro = await http('PUT', `/condominios/${cA.id}/portaria/usuarios/${porteiroA.usuarioId}/senha`, { senha: `Porteiro-${sufixo}-forte` }, porteiroA.acesso);
  confere('porteiro não define a própria senha de portaria → 403', senhaPeloPorteiro.status === 403, { status: senhaPeloPorteiro.status, corpo: senhaPeloPorteiro.corpo });

  // MFA não é opcional para quem a regra exige (§14).
  const loginSindico = await entrarCru({ email: sindicoB.email, senha: sindicoB.senha });
  confere('síndica cai no MFA, não entra direto', loginSindico.corpo.etapa === 'MFA', loginSindico.corpo);

  // =========================================================================
  secao('4. Acesso cruzado entre condomínios');
  // =========================================================================

  const doVizinho: [string, string][] = [
    ['GET', `/condominios/${cB.id}/painel`],
    ['GET', `/condominios/${cB.id}/unidades`],
    ['GET', `/condominios/${cB.id}/veiculos`],
    ['GET', `/condominios/${cB.id}/moradores`],
    ['GET', `/condominios/${cB.id}/visitantes`],
    ['GET', `/condominios/${cB.id}/acessos`],
    ['GET', `/condominios/${cB.id}/auditoria`],
    ['GET', `/condominios/${cB.id}/equipamentos`],
    ['GET', `/condominios/${cB.id}/portaria/usuarios`],
    ['GET', `/condominios/${cB.id}/emergencias`],
  ];
  for (const [metodo, caminho] of doVizinho) {
    const r = await http(metodo, caminho, undefined, sindicoA.acesso);
    confere(`síndica de Alfa em ${metodo} ${caminho} → 403`, r.status === 403, { status: r.status, corpo: r.corpo });
  }

  // Escrever no vizinho é igualmente barrado.
  const escreverNoVizinho = await http('POST', `/condominios/${cB.id}/veiculos`, { unidadeId: unB.id, placa: 'EEE5E55', cor: 'verde' }, sindicoA.acesso);
  confere('síndica de Alfa não cadastra veículo em Beta → 403', escreverNoVizinho.status === 403, { status: escreverNoVizinho.status, corpo: escreverNoVizinho.corpo });

  // Id do vizinho dentro do CORPO, com o condomínio certo na URL: a unidade
  // não existe neste condomínio e a operação morre aí.
  const unidadeDoVizinho = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: unB.id, placa: 'FFF6F66', cor: 'cinza' }, sindicoA.acesso);
  confere('unidade do vizinho no corpo → recusado', unidadeDoVizinho.status >= 400, { status: unidadeDoVizinho.status, corpo: unidadeDoVizinho.corpo });

  // O veículo do vizinho, pelo id direto (IDOR).
  const veiculoDoVizinho = await http('PATCH', `/condominios/${cA.id}/veiculos/${vB.corpo.id}`, { cor: 'roxo' }, sindicoA.acesso);
  confere('veículo do vizinho pelo id → 404, não 200', veiculoDoVizinho.status === 404, { status: veiculoDoVizinho.status, corpo: veiculoDoVizinho.corpo });

  // Prova do RLS: a listagem de Alfa não traz nada de Beta, nem por engano.
  const veiculosDeAlfa = await http('GET', `/condominios/${cA.id}/veiculos`, undefined, sindicoA.acesso);
  const placasDeAlfa = (veiculosDeAlfa.corpo as { placa: string }[]).map((v) => v.placa);
  confere('listagem de Alfa não contém placa de Beta', !placasDeAlfa.includes('CCC3C33'), placasDeAlfa);

  // =========================================================================
  secao('5. Acesso cruzado entre unidades');
  // =========================================================================

  const veiculosDoMorador1 = await http('GET', `/condominios/${cA.id}/veiculos`, undefined, morador1.acesso);
  const placas1 = (veiculosDoMorador1.corpo as { placa: string }[]).map((v) => v.placa);
  confere('morador vê a placa da própria unidade', placas1.includes('AAA1A11'), placas1);
  confere('morador NÃO vê a placa da unidade vizinha', !placas1.includes('BBB2B22'), placas1);

  const filtrarVizinha = await http('GET', `/condominios/${cA.id}/veiculos?unidadeId=${un2.id}`, undefined, morador1.acesso);
  confere('filtrar pela unidade vizinha → 403', filtrarVizinha.status === 403, { status: filtrarVizinha.status, corpo: filtrarVizinha.corpo });

  const veiculoVizinho = await http('PATCH', `/condominios/${cA.id}/veiculos/${v2.corpo.id}`, { cor: 'roxo' }, morador1.acesso);
  confere('alterar veículo da unidade vizinha → recusado', veiculoVizinho.status === 403 || veiculoVizinho.status === 404, {
    status: veiculoVizinho.status,
    corpo: veiculoVizinho.corpo,
  });

  const visitanteNaVizinha = await http('POST', `/condominios/${cA.id}/visitantes`, { unidadeId: un2.id, placa: 'GGG7G77', cor: 'prata', duracao: '1d' }, morador1.acesso);
  confere('liberar visitante para a unidade vizinha → 403', visitanteNaVizinha.status === 403, { status: visitanteNaVizinha.status, corpo: visitanteNaVizinha.corpo });

  const emergenciaNaVizinha = await http('POST', `/condominios/${cA.id}/emergencias`, { unidadeId: un2.id, tipo: 'SAUDE' }, morador1.acesso);
  confere('acionar emergência na unidade vizinha → 403', emergenciaNaVizinha.status === 403, { status: emergenciaNaVizinha.status, corpo: emergenciaNaVizinha.corpo });

  // Histórico: o morador só enxerga as passagens da própria unidade.
  const acessosDoMorador = await http('GET', `/condominios/${cA.id}/acessos`, undefined, morador1.acesso);
  const unidadesNoHistorico = new Set((acessosDoMorador.corpo as { unidadeId: string | null }[]).map((e) => e.unidadeId));
  confere('histórico do morador não traz unidade alheia', !unidadesNoHistorico.has(un2.id), [...unidadesNoHistorico]);

  // Avisos: a caixa de um não é a do outro.
  const avisoDeOutro = await comoPlataforma(async (tx) => {
    const n = await tx.notificacao.create({
      data: { condominioId: cA.id, usuarioId: morador2.usuarioId, tipo: 'E2E', titulo: 'Para o vizinho', corpo: 'nada' },
    });
    return n.id;
  });
  const avisos1 = await http('GET', '/eu/notificacoes', undefined, morador1.acesso);
  const deOutro = (avisos1.corpo as { id: string }[]).filter((n) => n.id === avisoDeOutro);
  confere('caixa de avisos não traz o aviso do vizinho', deOutro.length === 0, avisos1.corpo);

  // A rota responde 204 mesmo quando nada casa, de propósito: assim não revela
  // se o aviso existe. O que precisa ser verdade é que ela não MARCOU nada.
  const marcarAlheio = await http('POST', `/eu/notificacoes/${avisoDeOutro}/lida`, {}, morador1.acesso);
  const aindaNaoLido = await comoPlataforma(async (tx) => (await tx.notificacao.findUniqueOrThrow({ where: { id: avisoDeOutro } })).lidaEm);
  confere('marcar como lido aviso de outra pessoa não marca nada', aindaNaoLido === null, { status: marcarAlheio.status, lidaEm: aindaNaoLido });

  // =========================================================================
  secao('6. SQL injection');
  // =========================================================================

  for (const payload of SQLI) {
    const q = await http('GET', `/condominios/${cA.id}/veiculos?placa=${encodeURIComponent(payload)}`, undefined, sindicoA.acesso);
    // Ou o esquema recusa (400, payload acima de 20 caracteres), ou a busca
    // roda pelo índice cego e não acha nada. O que não pode é vir linha.
    const recusouOuNadaAchou = q.status === 400 || (q.status === 200 && Array.isArray(q.corpo) && q.corpo.length === 0);
    confere(`injeção em ?placa= não derruba nem vaza (${payload.slice(0, 22)}…)`, recusouOuNadaAchou, {
      status: q.status,
      corpo: JSON.stringify(q.corpo).slice(0, 200),
    });

    const p = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: un1.id, placa: payload, cor: 'prata' }, sindicoA.acesso);
    confere(`injeção no campo placa → 400 de validação (${payload.slice(0, 22)}…)`, p.status === 400, { status: p.status, corpo: p.corpo });

    const b = await http('POST', `/condominios/${cA.id}/unidades`, { bloco: payload.slice(0, 10), numero: payload.slice(0, 10) }, sindicoA.acesso);
    confere(`injeção em bloco/numero não executa SQL (${payload.slice(0, 22)}…)`, b.status < 500, { status: b.status, corpo: b.corpo });
  }

  // As tabelas continuam de pé depois de tudo isso.
  const aindaDePe = await http('GET', `/condominios/${cA.id}/unidades`, undefined, sindicoA.acesso);
  confere('depois das injeções, as tabelas continuam lá', aindaDePe.status === 200 && Array.isArray(aindaDePe.corpo) && aindaDePe.corpo.length >= 2, {
    status: aindaDePe.status,
    quantas: Array.isArray(aindaDePe.corpo) ? aindaDePe.corpo.length : null,
  });
  const loginAindaFunciona = await entrarCru({ email: sindicoA.email, senha: sindicoA.senha });
  confere('a tabela de usuários sobreviveu (login responde)', loginAindaFunciona.status === 200, loginAindaFunciona.corpo);

  // Injeção no e-mail do login não vira bypass.
  for (const payload of SQLI) {
    const r = await entrarCru({ email: payload, senha: 'qualquer' });
    confere(`injeção no e-mail do login não entra (${payload.slice(0, 22)}…)`, r.status === 400 || r.status === 401, { status: r.status, corpo: r.corpo });
  }

  // =========================================================================
  secao('7. XSS');
  // =========================================================================

  for (const payload of XSS) {
    const r = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: un1.id, placa: 'HHH8H88', cor: 'prata', observacoes: payload }, sindicoA.acesso);
    if (r.status === 201 || r.status === 200) {
      // Guardado como TEXTO: volta idêntico, em JSON, sem virar HTML.
      const lista = await http('GET', `/condominios/${cA.id}/veiculos?unidadeId=${un1.id}`, undefined, sindicoA.acesso);
      const achado = (lista.corpo as { id: string; observacoes: string | null }[]).find((v) => v.id === r.corpo.id);
      confere(`payload volta como dado, não como marcação (${payload.slice(0, 20)}…)`, achado?.observacoes === payload, achado);
      await http('POST', `/condominios/${cA.id}/veiculos/${r.corpo.id}/remover`, { motivo: 'limpeza do teste' }, sindicoA.acesso);
    } else {
      confere(`payload recusado na entrada (${payload.slice(0, 20)}…)`, r.status === 400, { status: r.status, corpo: r.corpo });
    }
  }

  // A API nunca responde HTML numa rota de dados: sem HTML, não há XSS refletido.
  const tipoDeConteudo = await fetch(`${API}/condominios/${cA.id}/veiculos?placa=${encodeURIComponent('<script>alert(1)</script>')}`, {
    headers: { authorization: `Bearer ${sindicoA.acesso}` },
  });
  confere('rota de dados responde JSON, nunca HTML', (tipoDeConteudo.headers.get('content-type') ?? '').includes('application/json'), tipoDeConteudo.headers.get('content-type'));

  // Cabeçalhos do helmet que importam para XSS e clickjacking.
  const cabecalhos = await fetch(`${API}/saude`);
  for (const [nome, esperado] of [
    ['x-content-type-options', 'nosniff'],
    ['x-frame-options', 'SAMEORIGIN'],
    ['content-security-policy', null],
  ] as const) {
    const valor = cabecalhos.headers.get(nome);
    confere(`cabeçalho ${nome} presente`, valor != null && (esperado == null || valor.toLowerCase() === esperado.toLowerCase()), valor);
  }

  // =========================================================================
  secao('8. CSRF');
  // =========================================================================

  // O cookie da renovação é HttpOnly, de caminho /auth e SameSite restrito: um
  // site de terceiro não consegue usá-lo para girar a sessão de ninguém.
  await antesDeEntrar();
  const loginComCookie = await fetch(`${API}/auth/entrar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: emailDe('f7-morador-1'), senha: m1.corpo.senhaInicial }),
  });
  const cookie = loginComCookie.headers.get('set-cookie') ?? '';
  confere('cookie da renovação é HttpOnly', /httponly/i.test(cookie), cookie);
  confere('cookie da renovação é SameSite=Strict', /samesite=strict/i.test(cookie), cookie);
  confere('cookie da renovação fica preso em /auth', /path=\/auth/i.test(cookie), cookie);

  // A API não responde CORS: um site de terceiro não lê nenhuma resposta daqui.
  const comOrigem = await fetch(`${API}/saude`, { headers: { origin: 'https://site-do-atacante.invalid' } });
  confere('API não devolve access-control-allow-origin', comOrigem.headers.get('access-control-allow-origin') == null, comOrigem.headers.get('access-control-allow-origin'));

  // Formulário de outro site manda application/x-www-form-urlencoded; a API
  // só aceita JSON, então o ataque clássico de formulário nem chega ao corpo.
  const comoFormulario = await fetch(`${API}/condominios/${cA.id}/emergencias`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `unidadeId=${un1.id}&tipo=SAMU`,
  });
  confere('POST como formulário de outro site não passa', [400, 401, 415].includes(comoFormulario.status), comoFormulario.status);

  // =========================================================================
  secao('9. Reuso de token e anti-replay');
  // =========================================================================

  const sessao = await entrarCru({ email: emailDe('f7-morador-2'), senha: m2.corpo.senhaInicial });
  const renovacao1 = sessao.corpo.renovacao as string;
  const giro1 = await http('POST', '/auth/renovar', { renovacao: renovacao1 });
  confere('renovação válida gira a sessão', giro1.status === 200 && typeof giro1.corpo.renovacao === 'string', giro1.corpo);
  const renovacao2 = giro1.corpo.renovacao as string;
  confere('a renovação nova é diferente da antiga', renovacao2 !== renovacao1);

  const reuso = await http('POST', '/auth/renovar', { renovacao: renovacao1 });
  confere('reusar a renovação antiga → recusado', reuso.status === 401, { status: reuso.status, corpo: reuso.corpo });

  // Reuso é sinal de roubo: a família inteira cai, inclusive a renovação nova.
  const depoisDoReuso = await http('POST', '/auth/renovar', { renovacao: renovacao2 });
  confere('o reuso derruba a família inteira de tokens', depoisDoReuso.status === 401, { status: depoisDoReuso.status, corpo: depoisDoReuso.corpo });

  // Sair revoga na hora, sem esperar o token de acesso expirar.
  const paraSair = await entrarCru({ email: emailDe('f7-morador-2'), senha: m2.corpo.senhaInicial });
  const acessoParaSair = paraSair.corpo.acesso as string;
  confere('token novo funciona antes de sair', (await http('GET', '/auth/eu', undefined, acessoParaSair)).status === 200);
  await http('POST', '/auth/sair', {}, acessoParaSair);
  const depoisDeSair = await http('GET', '/auth/eu', undefined, acessoParaSair);
  confere('o mesmo token para de valer depois de sair', depoisDeSair.status === 401, { status: depoisDeSair.status, corpo: depoisDeSair.corpo });

  // Código TOTP não vale duas vezes (anti-replay do MFA).
  const sindicoC = await pessoa(cA.id, 'f7-sindico-c', 'SINDICO');
  const segredoC = await comoPlataforma(async (tx) => (await tx.usuario.findUniqueOrThrow({ where: { email: sindicoC.email } })).mfaSegredo);
  confere('o segredo do MFA fica cifrado no banco', segredoC != null && segredoC.startsWith('v1:'), segredoC?.slice(0, 12));

  const segredoClaro = Cifra.daChave(process.env.CHAVE_DE_CIFRA ?? '').decifrar(segredoC ?? '');
  // A configuração do MFA, logo acima, já consumiu o contador desta janela. Um
  // código da mesma janela seria recusado como repetição — que é exatamente o
  // que este trecho quer medir, mas DEPOIS de um código novo ter entrado. Por
  // isso espera a janela virar.
  await esperar((30 - (Math.floor(Date.now() / 1000) % 30) + 1) * 1000);
  const codigo = totpCode(segredoClaro);
  const d1 = (await entrarCru({ email: sindicoC.email, senha: sindicoC.senha })).corpo.desafio as string;
  const usa1 = await http('POST', '/auth/mfa', { desafio: d1, codigo });
  confere('código do autenticador entra', usa1.status === 200 && usa1.corpo.etapa === 'PRONTO', usa1.corpo);
  const d2 = (await entrarCru({ email: sindicoC.email, senha: sindicoC.senha })).corpo.desafio as string;
  const usa2 = await http('POST', '/auth/mfa', { desafio: d2, codigo });
  confere('o MESMO código não entra uma segunda vez', usa2.status !== 200 || usa2.corpo.etapa !== 'PRONTO', { status: usa2.status, corpo: usa2.corpo });

  // =========================================================================
  secao('10. Adulteração de parâmetros');
  // =========================================================================

  // Campo que o cliente não deveria mandar é ignorado, não obedecido.
  const forcandoAtivo = await http(
    'POST',
    `/condominios/${cA.id}/veiculos`,
    { unidadeId: un1.id, placa: 'JJJ9J99', cor: 'prata', situacao: 'ATIVO', aprovadoEm: new Date().toISOString(), condominioId: cB.id },
    morador1.acesso,
  );
  confere('morador mandando situacao=ATIVO continua PENDENTE', forcandoAtivo.corpo.situacao === 'PENDENTE', forcandoAtivo.corpo);
  confere('e o condominioId do corpo é ignorado', forcandoAtivo.corpo.unidadeId === un1.id, forcandoAtivo.corpo);

  // Id que não é UUID morre no ParseUUIDPipe, antes de qualquer consulta.
  for (const idRuim of ['1 OR 1=1', '00000000', '%2e%2e%2f']) {
    const r = await http('GET', `/condominios/${encodeURIComponent(idRuim)}/veiculos`, undefined, sindicoA.acesso);
    confere(`id fora do formato UUID → recusado (${idRuim.slice(0, 20)})`, r.status === 400 || r.status === 404, { status: r.status });
  }

  // UUID bem formado de condomínio que não existe: 403, sem dizer se existe.
  const inexistente = await http('GET', `/condominios/${randomUUID()}/veiculos`, undefined, sindicoA.acesso);
  confere('condomínio inexistente → 403, sem revelar se existe', inexistente.status === 403, { status: inexistente.status, corpo: inexistente.corpo });

  // Valores absurdos nos limites de paginação.
  for (const limite of ['-1', '0', '999999', 'abc', '1e9']) {
    const r = await http('GET', `/condominios/${cA.id}/acessos?limite=${limite}`, undefined, sindicoA.acesso);
    confere(`limite=${limite} não derruba a API`, r.status === 200 || r.status === 400, { status: r.status });
  }

  // Corpo gigante: a API corta em 100 kB, não engasga.
  const gigante = await fetch(`${API}/condominios/${cA.id}/veiculos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sindicoA.acesso}` },
    body: JSON.stringify({ unidadeId: un1.id, placa: 'KKK1K11', cor: 'prata', observacoes: 'x'.repeat(200_000) }),
  });
  confere('corpo acima do limite é recusado, não aceito', gigante.status === 413 || gigante.status === 400, gigante.status);

  // Horário de visitante para trás no tempo.
  const prazoInvertido = await http(
    'POST',
    `/condominios/${cA.id}/visitantes`,
    {
      unidadeId: un1.id,
      placa: 'LLL2L22',
      cor: 'prata',
      de: new Date(Date.now() + 86_400_000).toISOString(),
      ate: new Date(Date.now() - 86_400_000).toISOString(),
    },
    sindicoA.acesso,
  );
  confere('liberação que termina antes de começar → 400', prazoInvertido.status === 400, { status: prazoInvertido.status, corpo: prazoInvertido.corpo });

  // =========================================================================
  secao('11. Adulteração de eventos (servidor local)');
  // =========================================================================

  const servidorA = (await http('POST', `/plataforma/condominios/${cA.id}/servidores-locais`, { nome: 'Servidor Alfa' }, superToken)).corpo as {
    token: string;
    servidorLocalId: string;
  };
  confere('token de instalação emitido uma vez', typeof servidorA.token === 'string' && servidorA.token.length > 20);

  // O token de instalação é de uso único.
  const inscricao1 = await http('POST', '/sync/inscricao', {
    token: servidorA.token,
    chavePublica: 'MCowBQYDK2VwAyEAE2E7000000000000000000000000000000000000000=',
    versaoDoSoftware: '0.1.0',
  });
  const inscricao2 = await http('POST', '/sync/inscricao', {
    token: servidorA.token,
    chavePublica: 'MCowBQYDK2VwAyEAE2E7111111111111111111111111111111111111111=',
    versaoDoSoftware: '0.1.0',
  });
  confere('a segunda inscrição com o mesmo token é recusada', inscricao2.status >= 400, {
    primeira: inscricao1.status,
    segunda: inscricao2.status,
    corpo: inscricao2.corpo,
  });

  // Token inventado não inscreve servidor nenhum.
  const inventado = await http('POST', '/sync/inscricao', {
    token: 'token-que-ninguem-emitiu'.padEnd(43, 'x'),
    chavePublica: 'MCowBQYDK2VwAyEAE2E7222222222222222222222222222222222222222=',
    versaoDoSoftware: '0.1.0',
  });
  confere('token de instalação inventado → recusado', inventado.status >= 400, { status: inventado.status, corpo: inventado.corpo });

  // Evento é gravado com o condomínio do servidor AUTENTICADO, nunca com o que
  // o evento disser: um servidor local não planta evento no vizinho.
  const eventosDeBeta = await http('GET', `/condominios/${cB.id}/eventos`, undefined, sindicoB.acesso);
  confere('eventos de Beta continuam vazios', Array.isArray(eventosDeBeta.corpo) && eventosDeBeta.corpo.length === 0, {
    status: eventosDeBeta.status,
    quantos: Array.isArray(eventosDeBeta.corpo) ? eventosDeBeta.corpo.length : null,
  });

  // E o superadministrador NÃO entra pela porta do condomínio: ele age pelas
  // rotas de /plataforma, que ficam todas na auditoria. Menor privilégio
  // também vale para quem é dono da plataforma.
  const superPelaPortaDoCondominio = await http('GET', `/condominios/${cB.id}/eventos`, undefined, superToken);
  confere('superadministrador não lê condomínio por fora de /plataforma → 403', superPelaPortaDoCondominio.status === 403, {
    status: superPelaPortaDoCondominio.status,
    corpo: superPelaPortaDoCondominio.corpo,
  });

  // =========================================================================
  secao('12. Recuperação de conta');
  // =========================================================================
  //
  // Sem SMTP configurado o e-mail vai para `dados-locais/emails/`; é de lá que
  // esta seção pega o token, como a pessoa pegaria da caixa de entrada. Com
  // SMTP de verdade a pasta fica vazia e a seção é pulada, com aviso.

  const pastaDeEmails = process.env.EMAIL_PASTA ?? join(process.cwd(), 'dados-locais', 'emails');

  /** O token do e-mail mais recente mandado para este endereço. */
  function tokenDoEmailDe(endereco: string): string | null {
    if (!existsSync(pastaDeEmails)) return null;
    const arquivos = readdirSync(pastaDeEmails)
      .filter((f) => f.endsWith('.txt'))
      .sort()
      .reverse();
    for (const f of arquivos) {
      const conteudo = readFileSync(join(pastaDeEmails, f), 'utf8');
      if (!conteudo.includes(`Para: ${endereco}`)) continue;
      const m = /token=([A-Za-z0-9_-]+)/.exec(conteudo);
      if (m?.[1] != null) return m[1];
    }
    return null;
  }

  const alvoDaRecuperacao = await pessoa(cA.id, 'f7-recuperacao', 'MORADOR');

  // A resposta é a mesma para quem tem conta e para quem não tem: a rota não
  // pode virar um verificador de quem mora no condomínio.
  const pedidoComConta = await http('POST', '/auth/recuperar', { email: alvoDaRecuperacao.email });
  const pedidoSemConta = await http('POST', '/auth/recuperar', { email: `ninguem-${sufixo}@smartgate.test` });
  confere('pedir recuperação responde 204 para quem tem conta', pedidoComConta.status === 204, pedidoComConta.status);
  confere('e 204 idêntico para quem NÃO tem', pedidoSemConta.status === 204 && pedidoSemConta.texto === pedidoComConta.texto, {
    comConta: pedidoComConta.status,
    semConta: pedidoSemConta.status,
  });

  const token = tokenDoEmailDe(alvoDaRecuperacao.email);
  if (token == null) {
    console.log('  … sem transporte de arquivo (há SMTP configurado): o resto da seção precisa da caixa de entrada');
  } else {
    confere('o e-mail de recuperação traz um link de uso único', token.length >= 40, token.length);

    const nadaDeSenhaNoEmail = readdirSync(pastaDeEmails)
      .filter((f) => f.endsWith('.txt'))
      .map((f) => readFileSync(join(pastaDeEmails, f), 'utf8'))
      .join('\n');
    confere('nenhum e-mail carrega senha em texto puro', !nadaDeSenhaNoEmail.includes(alvoDaRecuperacao.senha));

    // Token inventado não redefine nada.
    const inventadoRec = await http('POST', '/auth/redefinir', { token: 'x'.repeat(43), senha: 'Chuva-Azul-Do-Norte-9' });
    confere('token de recuperação inventado → recusado', inventadoRec.status === 400 && inventadoRec.corpo.codigo === 'LINK_INVALIDO', inventadoRec.corpo);

    // Senha fraca é recusada mesmo com o token certo.
    const fraca = await http('POST', '/auth/redefinir', { token, senha: '123456' });
    confere('senha fraca é recusada na redefinição', fraca.status === 400 && fraca.corpo.codigo === 'SENHA_FRACA', fraca.corpo);

    // Redefinição válida.
    const senhaNova = `Trilha-Parda-${sufixo}`;
    const redefiniu = await http('POST', '/auth/redefinir', { token, senha: senhaNova });
    confere('redefinição com token válido e senha boa funciona', redefiniu.status === 200 && redefiniu.corpo.ok === true, redefiniu.corpo);

    // Uso único.
    const segundaVez = await http('POST', '/auth/redefinir', { token, senha: `Outra-Trilha-${sufixo}` });
    confere('o mesmo link não serve duas vezes', segundaVez.status === 400 && segundaVez.corpo.codigo === 'LINK_INVALIDO', segundaVez.corpo);

    // A senha velha morre, a nova vale.
    const comVelha = await entrarCru({ email: alvoDaRecuperacao.email, senha: alvoDaRecuperacao.senha });
    confere('a senha antiga para de valer', comVelha.status === 401, { status: comVelha.status, corpo: comVelha.corpo });
    const comNova = await entrarCru({ email: alvoDaRecuperacao.email, senha: senhaNova });
    confere('a senha nova entra', comNova.status === 200 && comNova.corpo.etapa === 'PRONTO', comNova.corpo);

    // A sessão aberta ANTES da redefinição foi derrubada: se a senha mudou
    // porque alguém entrou na conta, a sessão desse alguém não pode sobreviver.
    const sessaoAntiga = await http('GET', '/auth/eu', undefined, alvoDaRecuperacao.acesso);
    confere('a sessão aberta antes da redefinição caiu', sessaoAntiga.status === 401, { status: sessaoAntiga.status, corpo: sessaoAntiga.corpo });

    // Quem tem MFA precisa do segundo fator TAMBÉM aqui: tomar a caixa de
    // e-mail não pode valer por segundo fator (§14).
    await http('POST', '/auth/recuperar', { email: sindicoB.email });
    const tokenDaSindica = tokenDoEmailDe(sindicoB.email);
    confere('a síndica também recebe link de recuperação', tokenDaSindica != null);
    if (tokenDaSindica != null) {
      const semCodigo = await http('POST', '/auth/redefinir', { token: tokenDaSindica, senha: `Vento-Claro-${sufixo}` });
      confere('conta com MFA não redefine sem o código → MFA_OBRIGATORIO', semCodigo.status === 400 && semCodigo.corpo.codigo === 'MFA_OBRIGATORIO', semCodigo.corpo);
      const codigoErrado = await http('POST', '/auth/redefinir', { token: tokenDaSindica, senha: `Vento-Claro-${sufixo}`, codigo: '000000' });
      confere('e com código errado também não', codigoErrado.status === 400 && codigoErrado.corpo.codigo === 'CODIGO_INVALIDO', codigoErrado.corpo);
      const aindaEntraComAVelha = await entrarCru({ email: sindicoB.email, senha: sindicoB.senha });
      confere('a senha da síndica continua a mesma depois das tentativas', aindaEntraComAVelha.corpo.etapa === 'MFA', aindaEntraComAVelha.corpo);
    }
  }

  // Troca de senha por quem já está logado: exige a senha atual.
  const paraTrocar = await pessoa(cA.id, 'f7-troca-de-senha', 'MORADOR');
  const semLogin = await http('POST', '/auth/senha', { senhaAtual: paraTrocar.senha, senhaNova: `Barco-Lento-${sufixo}` });
  confere('trocar senha sem login → 401', semLogin.status === 401, { status: semLogin.status, corpo: semLogin.corpo });

  const comAtualErrada = await http('POST', '/auth/senha', { senhaAtual: 'nao-e-a-atual', senhaNova: `Barco-Lento-${sufixo}` }, paraTrocar.acesso);
  confere('token de acesso sozinho não troca a senha: a atual é exigida', comAtualErrada.status === 400 && comAtualErrada.corpo.codigo === 'SENHA_ATUAL_INCORRETA', comAtualErrada.corpo);

  const repetida = await http('POST', '/auth/senha', { senhaAtual: paraTrocar.senha, senhaNova: paraTrocar.senha }, paraTrocar.acesso);
  confere('senha nova igual à atual é recusada', repetida.status === 400 && repetida.corpo.codigo === 'SENHA_REPETIDA', repetida.corpo);

  const trocou = await http('POST', '/auth/senha', { senhaAtual: paraTrocar.senha, senhaNova: `Barco-Lento-${sufixo}` }, paraTrocar.acesso);
  confere('troca de senha com a atual certa funciona', trocou.status === 200 && trocou.corpo.ok === true, trocou.corpo);
  const continuaLogado = await http('GET', '/auth/eu', undefined, paraTrocar.acesso);
  confere('e a sessão de quem trocou continua de pé', continuaLogado.status === 200, { status: continuaLogado.status });

  // =========================================================================
  secao('13. Push: o que sai no ar');
  // =========================================================================
  //
  // Sobe um serviço de push DE MENTIRA e registra um aparelho apontando para
  // ele. O que se mede não é "chegou": é o que chega. O corpo tem de estar
  // cifrado (o serviço de push é um intermediário que não pode ler nada) e o
  // pedido tem de vir assinado com VAPID.

  const recebidos: { corpo: Buffer; cabecalhos: Record<string, string> }[] = [];
  const servicoDePushFalso = createServer((req, res) => {
    const pedacos: Buffer[] = [];
    req.on('data', (p: Buffer) => pedacos.push(p));
    req.on('end', () => {
      recebidos.push({
        corpo: Buffer.concat(pedacos),
        cabecalhos: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
      });
      res.writeHead(201).end();
    });
  });
  await new Promise<void>((pronto) => servicoDePushFalso.listen(0, '127.0.0.1', pronto));
  const portaDoPush = (servicoDePushFalso.address() as AddressInfo).port;

  try {
    const chaveDePush = await http('GET', '/eu/push/chave', undefined, morador1.acesso);
    confere('a API entrega a chave pública do push', chaveDePush.status === 200, chaveDePush.corpo);

    if (chaveDePush.corpo.chave == null) {
      console.log('  … sem VAPID no ambiente: o push está desligado e o resto da seção não se aplica');
    } else {
      const publica = Buffer.from(chaveDePush.corpo.chave as string, 'base64url');
      confere('a chave pública é um ponto P-256 não comprimido', publica.length === 65 && publica[0] === 0x04, publica.length);

      // Um aparelho WEB sem as chaves da inscrição é recusado: sem elas não há
      // como cifrar, e sem cifrar não se manda nada.
      const semChaves = await http('POST', '/eu/dispositivos', { plataforma: 'WEB', token: `https://127.0.0.1:${portaDoPush}/sem-chaves` }, morador1.acesso);
      confere('aparelho WEB sem p256dh/auth → recusado', semChaves.status === 400 && semChaves.corpo.codigo === 'INSCRICAO_INCOMPLETA', semChaves.corpo);

      // Um par P-256 de mentira faz o papel do aparelho.
      const aparelho = createECDH('prime256v1');
      aparelho.generateKeys();
      const endpoint = `http://127.0.0.1:${portaDoPush}/push/${sufixo}`;
      const registrou = await http(
        'POST',
        '/eu/dispositivos',
        {
          plataforma: 'WEB',
          token: endpoint,
          p256dh: aparelho.getPublicKey('base64url'),
          auth: randomBytes(16).toString('base64url'),
        },
        morador1.acesso,
      );
      confere('aparelho WEB com inscrição completa é registrado', registrou.status === 201 || registrou.status === 200, registrou.corpo);

      // Um aviso para este morador, posto direto na caixa.
      await comoPlataforma((tx) =>
        tx.notificacao.create({
          data: {
            condominioId: cA.id,
            usuarioId: morador1.usuarioId,
            tipo: 'VISITANTE_PASSOU',
            prioridade: 'ALTA',
            titulo: 'Seu visitante chegou',
            corpo: 'Alguém que você liberou entrou pelo portão social.',
          },
        }),
      );

      const empurrou = await http('POST', '/plataforma/manutencao/push', {}, superToken);
      confere('o envio reporta pelo menos uma entrega', empurrou.status === 200 && (empurrou.corpo.enviados as number) >= 1, empurrou.corpo);
      confere('o serviço de push recebeu o pedido', recebidos.length >= 1, recebidos.length);

      const entrega = recebidos[recebidos.length - 1];
      if (entrega != null) {
        confere('o corpo vai como aes128gcm', entrega.cabecalhos['content-encoding'] === 'aes128gcm', entrega.cabecalhos['content-encoding']);
        confere('o pedido vai assinado com VAPID', (entrega.cabecalhos.authorization ?? '').startsWith('vapid t='), (entrega.cabecalhos.authorization ?? '').slice(0, 20));
        confere('a chave pública do servidor viaja no cabeçalho', (entrega.cabecalhos.authorization ?? '').includes(`k=${chaveDePush.corpo.chave}`));
        confere('aviso de prioridade ALTA vai com urgency high', entrega.cabecalhos.urgency === 'high', entrega.cabecalhos.urgency);

        // O que o serviço de push vê é ruído. Nada do texto aparece.
        const comoTexto = entrega.corpo.toString('latin1');
        confere('o título NÃO aparece no corpo', !comoTexto.includes('visitante') && !comoTexto.includes('Seu visitante'));
        confere('o corpo tem o cabeçalho de 86 bytes do RFC 8291', entrega.corpo.length > 86 && entrega.corpo.readUInt32BE(16) === 4096, {
          tamanho: entrega.corpo.length,
          registro: entrega.corpo.length > 20 ? entrega.corpo.readUInt32BE(16) : null,
        });

        // O mesmo aviso não sai duas vezes.
        const antes = recebidos.length;
        const deNovo = await http('POST', '/plataforma/manutencao/push', {}, superToken);
        confere('o mesmo aviso não é empurrado de novo', recebidos.length === antes && deNovo.corpo.enviados === 0, {
          antes,
          depois: recebidos.length,
          corpo: deNovo.corpo,
        });
      }

      // Inscrição morta (404/410) faz o aparelho ser esquecido, em vez de a API
      // ficar tentando para sempre.
      const morto = createServer((_req, res) => res.writeHead(410).end());
      await new Promise<void>((pronto) => morto.listen(0, '127.0.0.1', pronto));
      const portaMorta = (morto.address() as AddressInfo).port;
      try {
        const aparelhoMorto = createECDH('prime256v1');
        aparelhoMorto.generateKeys();
        const enderecoMorto = `http://127.0.0.1:${portaMorta}/push/${sufixo}`;
        await http(
          'POST',
          '/eu/dispositivos',
          { plataforma: 'WEB', token: enderecoMorto, p256dh: aparelhoMorto.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') },
          morador2.acesso,
        );
        await comoPlataforma((tx) =>
          tx.notificacao.create({
            data: { condominioId: cA.id, usuarioId: morador2.usuarioId, tipo: 'E2E', titulo: 'Para o aparelho morto', corpo: 'nada' },
          }),
        );
        await http('POST', '/plataforma/manutencao/push', {}, superToken);
        const aindaRegistrado = await comoPlataforma((tx) => tx.dispositivo.findUnique({ where: { token: enderecoMorto } }));
        confere('aparelho que respondeu 410 é esquecido', aindaRegistrado == null, aindaRegistrado);
      } finally {
        await new Promise<void>((pronto) => morto.close(() => pronto()));
      }
    }
  } finally {
    await new Promise<void>((pronto) => servicoDePushFalso.close(() => pronto()));
  }

  // =========================================================================
  secao('14. Detecção e alerta');
  // =========================================================================
  //
  // O §14 lista o que precisa ser PERCEBIDO. Aqui se provoca cada padrão e se
  // confere que a varredura o encontrou — e, no caso do portão, que ela não
  // bloqueou nada por conta própria.

  // Enumeração de condomínios: é para isto que o sinal de travessia existe.
  // O registro é limitado a um por minuto por pessoa+condomínio (senão um
  // atacante autenticado encheria a auditoria só repetindo o pedido), então
  // três registros querem dizer três condomínios diferentes, ou três minutos
  // de insistência no mesmo. Quem enumera id produz o primeiro caso.
  for (let i = 0; i < 3; i += 1) {
    await http('GET', `/condominios/${randomUUID()}/veiculos`, undefined, sindicoA.acesso);
  }

  const varredura = await http('POST', '/plataforma/manutencao/vigilancia', {}, superToken);
  confere('a varredura de segurança roda', varredura.status === 200 && Array.isArray(varredura.corpo.alertas), varredura.corpo);
  const tiposAlertados = new Set((varredura.corpo.alertas as { tipo: string }[]).map((a) => a.tipo));
  confere('ela percebeu as tentativas de abrir condomínio alheio', tiposAlertados.has('TRAVESSIA_ENTRE_CONDOMINIOS'), [...tiposAlertados]);

  // Nenhum alerta pode carregar placa: ele é gravado em claro e pode ir para
  // uma tela bloqueada (§15).
  const textoDosAlertas = JSON.stringify(varredura.corpo.alertas);
  confere('nenhum alerta carrega placa', !/[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/.test(textoDosAlertas), textoDosAlertas.slice(0, 200));

  // O mesmo alerta não se repete dentro da janela de silêncio: alerta repetido
  // é alerta que a pessoa aprende a ignorar.
  const deNovoVarredura = await http('POST', '/plataforma/manutencao/vigilancia', {}, superToken);
  const repetidos = (deNovoVarredura.corpo.alertas as { tipo: string }[]).filter((a) => tiposAlertados.has(a.tipo));
  confere('o mesmo alerta não sai duas vezes seguidas', repetidos.length === 0, repetidos);

  // Volume anormal de visitantes por unidade.
  //
  // Repare que o sistema JÁ tem uma trava dura: a unidade não passa de 3
  // liberações vigentes ao mesmo tempo. Então "volume anormal" não é ter
  // muitas abertas — isso é impossível —, é CRIAR muitas na mesma hora,
  // cancelando para abrir vaga. É esse ciclo que a varredura procura, e é ele
  // que o teste reproduz.
  let liberacoesCriadas = 0;
  for (let rodada = 0; rodada < 4 && liberacoesCriadas < 10; rodada += 1) {
    const criadas: string[] = [];
    for (let i = 0; i < 3 && liberacoesCriadas < 10; i += 1) {
      const r = await http(
        'POST',
        `/condominios/${cA.id}/visitantes`,
        { unidadeId: un1.id, placa: `VIS${rodada}A${i}0`, cor: 'prata', duracao: '1d' },
        sindicoA.acesso,
      );
      if (r.status === 201 || r.status === 200) {
        criadas.push(r.corpo.id as string);
        liberacoesCriadas += 1;
      }
    }
    for (const id of criadas) await http('POST', `/condominios/${cA.id}/visitantes/${id}/cancelar`, {}, sindicoA.acesso);
  }
  confere('a trava dura de visitantes simultâneos obrigou o ciclo cria-cancela', liberacoesCriadas >= 10, liberacoesCriadas);
  const comVisitantes = await http('POST', '/plataforma/manutencao/vigilancia', {}, superToken);
  const tiposDeVisitante = (comVisitantes.corpo.alertas as { tipo: string }[]).map((a) => a.tipo);
  confere('ela percebeu o volume anormal de visitantes de uma unidade', tiposDeVisitante.includes('VISITANTES_DEMAIS'), tiposDeVisitante);

  // E o alerta chega a quem decide, na caixa de avisos da gestão, como ALTA.
  const avisosDaSindica = await http('GET', '/eu/notificacoes', undefined, sindicoA.acesso);
  const deSeguranca = (avisosDaSindica.corpo as { tipo: string; prioridade: string }[]).filter((n) => n.tipo.startsWith('SEGURANCA_'));
  confere('o alerta chega na caixa da gestão com prioridade ALTA', deSeguranca.length > 0 && deSeguranca.every((n) => n.prioridade === 'ALTA'), deSeguranca.slice(0, 3));

  // E fica na auditoria, que é onde a homologação vai procurar depois.
  const auditoria = await http('GET', '/plataforma/auditoria?limite=200', undefined, superToken);
  const alertasAuditados = (auditoria.corpo as { acao: string }[]).filter((a) => a.acao.startsWith('ALERTA_'));
  confere('todo alerta fica na auditoria', alertasAuditados.length > 0, alertasAuditados.length);

  // O que a vigilância NÃO faz: bloquear. Depois de todos esses alertas, a
  // síndica continua entrando e o condomínio continua ativo — "avalie o
  // impacto antes de aplicar bloqueios gerais" (§14).
  const aindaFunciona = await http('GET', `/condominios/${cA.id}/painel`, undefined, sindicoA.acesso);
  confere('a vigilância avisa, não bloqueia: o condomínio segue operando', aindaFunciona.status === 200, { status: aindaFunciona.status });

  // =========================================================================
  secao('15. Vazamento em mensagem de erro');
  // =========================================================================

  const senhaErrada = await entrarCru({ email: sindicoA.email, senha: 'senha-errada-de-proposito' });
  const inexistenteLogin = await entrarCru({ email: `nao-existe-${sufixo}@smartgate.test`, senha: 'qualquer' });
  confere('conta que não existe e senha errada respondem igual', senhaErrada.status === inexistenteLogin.status, {
    errada: senhaErrada.status,
    inexistente: inexistenteLogin.status,
  });
  confere('e com a mesma mensagem', JSON.stringify(senhaErrada.corpo) === JSON.stringify(inexistenteLogin.corpo), {
    errada: senhaErrada.corpo,
    inexistente: inexistenteLogin.corpo,
  });

  const erroDeValidacao = await http('POST', `/condominios/${cA.id}/veiculos`, { unidadeId: 'nao-e-uuid' }, sindicoA.acesso);
  const textoDoErro = erroDeValidacao.texto.toLowerCase();
  for (const vazamento of ['prisma', 'select ', 'postgres', 'node_modules', 'stack']) {
    confere(`erro de validação não vaza "${vazamento.trim()}"`, !textoDoErro.includes(vazamento), erroDeValidacao.texto.slice(0, 200));
  }

  // Fora dos prefixos da API o catch-all do painel devolve o index.html de
  // propósito (a navegação do painel é no cliente). DENTRO da API, 404 de
  // verdade — e sem rastro de pilha nem caminho de arquivo.
  const semRota = await http('GET', '/auth/rota-que-nao-existe', undefined, sindicoA.acesso);
  confere('rota inexistente da API → 404 limpo', semRota.status === 404 && !semRota.texto.toLowerCase().includes('node_modules'), {
    status: semRota.status,
    texto: semRota.texto.slice(0, 200),
  });
  const semRotaPlataforma = await http('GET', '/plataforma/rota-que-nao-existe', undefined, superToken);
  confere('rota inexistente da plataforma → 404 limpo', semRotaPlataforma.status === 404, {
    status: semRotaPlataforma.status,
    texto: semRotaPlataforma.texto.slice(0, 200),
  });

  // A placa nunca sai em texto claro no banco.
  const placaNoBanco = await comoPlataforma((tx) =>
    tx.$queryRawUnsafe<{ placa_cifrada: string }[]>(`SELECT placa_cifrada FROM vehicles WHERE condominium_id = $1::uuid LIMIT 5`, cA.id),
  );
  confere(
    'placa fica cifrada no banco',
    placaNoBanco.length > 0 && placaNoBanco.every((l) => l.placa_cifrada.startsWith('v1:')),
    placaNoBanco.map((l) => l.placa_cifrada.slice(0, 10)),
  );
  confere('e nenhuma linha traz a placa legível', !JSON.stringify(placaNoBanco).includes('AAA1A11'));

  await encerrar();
}

void main();
