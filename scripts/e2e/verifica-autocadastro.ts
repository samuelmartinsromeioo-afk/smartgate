/**
 * Autocadastro do morador e aprovação pelo síndico, ponta a ponta.
 *
 * O que esta suíte protege, e por que cada coisa importa:
 *
 *   - **o 403 antes da aprovação.** É a garantia central: entre "criei conta" e
 *     "sou morador" a pessoa não pode nada. Se um dia alguém criar o papel
 *     MORADOR junto com o pedido "para facilitar", estes testes caem;
 *   - **a resposta igual para e-mail com e sem conta.** Se diferirem, a rota
 *     vira um verificador de quem tem conta no SmartGate;
 *   - **o código que não revela nada.** Código errado e condomínio de pedidos
 *     fechados respondem igual a código inexistente;
 *   - **o limite de carros por unidade**, inclusive o caso de dois pedidos ao
 *     mesmo tempo, que é onde um limite mal feito vaza;
 *   - **o isolamento**: o síndico de um condomínio não vê nem decide o pedido de
 *     outro.
 */
import { randomUUID } from 'node:crypto';

import { comoPlataforma, confere, emailDe, encerrar, entrar, entrarConfigurandoMfa, http, nuvem, secao, superadminDeTeste } from './comum.js';

const SENHA_DO_MORADOR = 'Chuva-Pedra-Verde-77';
const SENHA_DA_GESTAO = 'Trovao-Areia-Monte-91';

/**
 * `/auth/criar-conta` aceita 5 por minuto por IP, e esta suíte cria mais que
 * isso. A disciplina é da SUÍTE: afrouxar o limite para o teste passar seria
 * afrouxar a porta da frente do sistema em produção, que é exatamente o que o
 * limite existe para impedir.
 *
 * Então ela espera a janela virar, como a suíte da Fase 7 já faz com o login.
 */
const TETO_DE_CONTAS = 4;
let contasCriadas = 0;
let janelaComecouEm = Date.now();

async function antesDeCriarConta(): Promise<void> {
  if (contasCriadas < TETO_DE_CONTAS) {
    contasCriadas += 1;
    return;
  }
  const faltam = 61_000 - (Date.now() - janelaComecouEm);
  if (faltam > 0) {
    console.log(`  (esperando ${Math.ceil(faltam / 1000)}s: o limite de criação de contas é por minuto)`);
    await new Promise((r) => setTimeout(r, faltam));
  }
  janelaComecouEm = Date.now();
  contasCriadas = 1;
}

/** Cria conta respeitando o limite, e devolve a resposta. */
async function criarConta(corpo: Record<string, unknown>) {
  await antesDeCriarConta();
  return http('POST', '/auth/criar-conta', corpo);
}

/** Lê o código de 6 números do e-mail gravado em arquivo (transporte sem SMTP). */
async function codigoDoEmail(endereco: string): Promise<string | null> {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const pasta = join(process.cwd(), 'dados-locais', 'emails');
  let arquivos: string[];
  try {
    arquivos = readdirSync(pasta).sort().reverse();
  } catch {
    return null;
  }
  for (const nome of arquivos.slice(0, 40)) {
    const texto = readFileSync(join(pasta, nome), 'utf8');
    if (!texto.includes(`Para: ${endereco}`)) continue;
    const m = /seu código é (\d{6})/.exec(texto);
    if (m?.[1] != null) return m[1];
  }
  return null;
}

async function main(): Promise<void> {
  const token = await superadminDeTeste();

  // --- cenário: dois condomínios, para provar o isolamento -------------------
  const condA = (await http('POST', '/plataforma/condominios', { nome: `Autocadastro A ${randomUUID().slice(0, 8)}` }, token)).corpo;
  const condB = (await http('POST', '/plataforma/condominios', { nome: `Autocadastro B ${randomUUID().slice(0, 8)}` }, token)).corpo;

  const sindicoA = await http('POST', `/plataforma/condominios/${condA.id}/usuarios`, { email: emailDe('sindico-a'), nome: 'Gestora A', papel: 'SINDICO' }, token);
  const sindicoB = await http('POST', `/plataforma/condominios/${condB.id}/usuarios`, { email: emailDe('sindico-b'), nome: 'Gestor B', papel: 'SINDICO' }, token);

  // Senha conhecida e MFA configurado: a gestão exige segundo fator.
  await comoPlataforma(async (tx) => {
    const { hashPassword } = await import('../../apps/api/src/modulos/auth/password.js');
    const hash = await hashPassword(SENHA_DA_GESTAO);
    await tx.usuario.updateMany({ where: { id: { in: [sindicoA.corpo.usuarioId, sindicoB.corpo.usuarioId] } }, data: { senhaHash: hash } });
  });
  const tokenA = (await entrarConfigurandoMfa(emailDe('sindico-a'), SENHA_DA_GESTAO)).acesso;
  const tokenB = (await entrarConfigurandoMfa(emailDe('sindico-b'), SENHA_DA_GESTAO)).acesso;

  const unidadeA = (await http('POST', `/condominios/${condA.id}/unidades`, { bloco: 'A', numero: '101' }, tokenA)).corpo;
  await http('POST', `/condominios/${condA.id}/unidades`, { bloco: 'A', numero: '102' }, tokenA);

  // --- 1. criar conta --------------------------------------------------------
  secao('1. Criar conta');

  const email = emailDe('morador');
  const criar = await criarConta({ nome: 'Morador de Teste', email, senha: SENHA_DO_MORADOR, aceitouOsTermos: true });
  confere('criar conta responde 204', criar.status === 204, criar.corpo);

  const semTermos = await criarConta({ nome: 'Outro', email: emailDe('sem-termos'), senha: SENHA_DO_MORADOR });
  confere('sem aceitar os termos, recusa', semTermos.status === 400, semTermos.corpo);

  const comTermosFalso = await criarConta({ nome: 'Outro', email: emailDe('termos-falso'), senha: SENHA_DO_MORADOR, aceitouOsTermos: false });
  confere('aceite "false" é recusado, não aceito como ausente', comTermosFalso.status === 400, comTermosFalso.corpo);

  // A MESMA senha nos dois, para a comparação valer: senha fraca responderia
  // 400 nos dois casos e esconderia uma diferença de verdade.
  const repetido = await criarConta({ nome: 'Impostor Qualquer', email, senha: SENHA_DO_MORADOR, aceitouOsTermos: true });
  confere('e-mail que JÁ TEM conta responde igual (204)', repetido.status === 204, repetido.corpo);
  confere('e o corpo também é igual', JSON.stringify(repetido.corpo) === JSON.stringify(criar.corpo), {
    primeira: criar.corpo,
    segunda: repetido.corpo,
  });

  const contaCriada = await comoPlataforma((tx) => tx.usuario.findUnique({ where: { email }, select: { id: true, emailConfirmadoEm: true, termosAceitosVersao: true, papeis: { select: { papel: true } } } }));
  confere('a conta nasce com e-mail NÃO confirmado', contaCriada?.emailConfirmadoEm == null);
  confere('a conta nasce SEM papel nenhum', (contaCriada?.papeis.length ?? -1) === 0, contaCriada?.papeis);
  confere('a versão dos termos fica registrada', typeof contaCriada?.termosAceitosVersao === 'string', contaCriada?.termosAceitosVersao);

  // --- 2. confirmar o e-mail -------------------------------------------------
  secao('2. Confirmar o e-mail');

  const errado = await http('POST', '/auth/confirmar-email', { email, codigo: '000000' });
  confere('código errado é recusado', errado.status === 401, errado.corpo);

  const codigo = await codigoDoEmail(email);
  confere('o código chegou por e-mail', codigo != null);
  const confirmou = await http('POST', '/auth/confirmar-email', { email, codigo: codigo ?? '000000' });
  confere('código certo confirma', confirmou.status === 204, confirmou.corpo);

  const tokenMorador = await entrar(email, SENHA_DO_MORADOR);
  confere('a pessoa entra com a conta nova', tokenMorador.length > 20);

  // --- 3. o código do condomínio ---------------------------------------------
  secao('3. O código do condomínio');

  const semCodigo = await http('GET', `/condominios/${condA.id}/codigo-de-entrada`, undefined, tokenA);
  confere('antes de gerar, o código é nulo', semCodigo.status === 200 && semCodigo.corpo.codigo === null, semCodigo.corpo);

  const gerado = await http('POST', `/condominios/${condA.id}/codigo-de-entrada`, { diasDeValidade: 30 }, tokenA);
  confere('o convite traz o link pronto para mandar', typeof gerado.corpo.link === 'string' && gerado.corpo.link.includes('/entrar/'), gerado.corpo);
  confere('e a mensagem pronta para colar no grupo', typeof gerado.corpo.mensagemParaCompartilhar === 'string', gerado.corpo);
  // O link é para MANDAR a outras pessoas: apontando para localhost, ele morre
  // no celular de todo mundo. O sistema tem de dizer isso, não entregar calado.
  confere(
    'com ENDERECO_DO_PAINEL em localhost, avisa que o link não serve para mandar',
    typeof gerado.corpo.avisoSobreOLink === 'string' && gerado.corpo.avisoSobreOLink.includes('só funciona neste computador'),
    gerado.corpo.avisoSobreOLink,
  );
  confere('o síndico gera o código', gerado.status === 201 && typeof gerado.corpo.codigo === 'string', gerado.corpo);
  const codigoDoCondominio = gerado.corpo.codigo as string;
  confere('o código vem com hífen, para ler e ditar', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codigoDoCondominio), codigoDoCondominio);
  confere('o alfabeto não tem 0, O, 1, I nem L', !/[01OIL]/.test(codigoDoCondominio), codigoDoCondominio);

  const inexistente = await http('POST', '/condominios/por-codigo', { codigo: 'ZZZZ-9999' }, tokenMorador);
  confere('código inexistente responde 404', inexistente.status === 404, inexistente.corpo);

  const achado = await http('POST', '/condominios/por-codigo', { codigo: codigoDoCondominio }, tokenMorador);
  confere('código certo devolve o nome do condomínio', achado.status === 201 && achado.corpo.nome === condA.nome, achado.corpo);
  confere('e devolve as unidades para escolher', Array.isArray(achado.corpo.unidades) && achado.corpo.unidades.length === 2, achado.corpo.unidades);
  confere(
    'e NADA além de id, nome e unidades',
    JSON.stringify(Object.keys(achado.corpo).sort()) === JSON.stringify(['condominioId', 'nome', 'unidades']),
    Object.keys(achado.corpo),
  );

  // Pedidos fechados tem de responder IGUAL a código inexistente.
  await http('POST', `/condominios/${condA.id}/codigo-de-entrada/abertura`, { pedidosAbertos: false }, tokenA);
  const fechado = await http('POST', '/condominios/por-codigo', { codigo: codigoDoCondominio }, tokenMorador);
  confere('com pedidos fechados, responde 404 como código inexistente', fechado.status === 404, fechado.corpo);
  confere('com a mesma mensagem, sem revelar que o condomínio existe', JSON.stringify(fechado.corpo) === JSON.stringify(inexistente.corpo), {
    fechado: fechado.corpo,
    inexistente: inexistente.corpo,
  });
  await http('POST', `/condominios/${condA.id}/codigo-de-entrada/abertura`, { pedidosAbertos: true }, tokenA);

  // Girar invalida o anterior.
  const girado = await http('POST', `/condominios/${condA.id}/codigo-de-entrada`, {}, tokenA);
  const antigo = await http('POST', '/condominios/por-codigo', { codigo: codigoDoCondominio }, tokenMorador);
  confere('o código antigo deixa de valer ao girar', antigo.status === 404, antigo.corpo);
  const novoCodigo = girado.corpo.codigo as string;
  confere('e o novo vale', (await http('POST', '/condominios/por-codigo', { codigo: novoCodigo }, tokenMorador)).status === 201);

  // --- 4. pedir para entrar --------------------------------------------------
  secao('4. Pedir para entrar');

  // O condomínio A fica no modo SÍNDICO para o resto da suíte exercitar a fila;
  // a entrada automática, que é o padrão, é testada no §12 com o condomínio B.
  await http('PUT', `/condominios/${condA.id}/configuracao`, { aprovacaoDeMorador: 'SINDICO' }, tokenA);

  const pedido = await http('POST', `/condominios/${condA.id}/pedidos`, { unidadeId: unidadeA.id, tipo: 'TITULAR' }, tokenMorador);
  confere('no modo SÍNDICO, o pedido fica PENDENTE', pedido.status === 201 && pedido.corpo.situacao === 'PENDENTE', pedido.corpo);

  const repetidoPedido = await http('POST', `/condominios/${condA.id}/pedidos`, { unidadeId: unidadeA.id, tipo: 'TITULAR' }, tokenMorador);
  confere('um pedido pendente por pessoa: o segundo é recusado', repetidoPedido.status === 409, repetidoPedido.corpo);

  const meus = await http('GET', '/eu/pedidos', undefined, tokenMorador);
  confere('a pessoa vê o próprio pedido', meus.status === 200 && meus.corpo.length === 1, meus.corpo);
  confere('com a data, para saber desde quando espera', typeof meus.corpo[0]?.criadoEm === 'string');
  confere('e com o nome do condomínio', meus.corpo[0]?.condominio?.nome === condA.nome);

  // --- 5. O 403 antes da aprovação (o teste que mais importa) -----------------
  secao('5. Antes da aprovação, não pode nada');

  for (const rota of ['veiculos', 'visitantes', 'acessos', 'unidades', 'painel']) {
    const r = await http('GET', `/condominios/${condA.id}/${rota}`, undefined, tokenMorador);
    confere(`GET /${rota} responde 403 antes da aprovação`, r.status === 403, { rota, status: r.status, corpo: r.corpo });
  }
  const carroCedo = await http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'PRE1A11', cor: 'prata' }, tokenMorador);
  confere('cadastrar carro antes da aprovação responde 403', carroCedo.status === 403, carroCedo.corpo);

  const visitanteCedo = await http('POST', `/condominios/${condA.id}/visitantes`, { unidadeId: unidadeA.id, placa: 'PRE2B22', cor: 'preto', duracao: '1d' }, tokenMorador);
  confere('liberar visitante antes da aprovação responde 403', visitanteCedo.status === 403, visitanteCedo.corpo);

  // --- 6. Isolamento entre condomínios ---------------------------------------
  secao('6. O síndico do outro condomínio não vê nem decide');

  const filaDoB = await http('GET', `/condominios/${condA.id}/pedidos`, undefined, tokenB);
  confere('o síndico de B não lê a fila de A', filaDoB.status === 403, filaDoB.corpo);

  const aprovaDoB = await http('POST', `/condominios/${condA.id}/pedidos/${pedido.corpo.id}/aprovar`, {}, tokenB);
  confere('o síndico de B não aprova pedido de A', aprovaDoB.status === 403, aprovaDoB.corpo);

  const filaDeB = await http('GET', `/condominios/${condB.id}/pedidos`, undefined, tokenB);
  confere('e a fila do próprio condomínio dele está vazia', filaDeB.status === 200 && filaDeB.corpo.length === 0, filaDeB.corpo);

  // --- 7. Recusa, com o motivo que o morador lê ------------------------------
  secao('7. Recusar');

  const outroEmail = emailDe('recusado');
  await criarConta({ nome: 'Vai Ser Recusado', email: outroEmail, senha: SENHA_DO_MORADOR, aceitouOsTermos: true });
  const codigoOutro = await codigoDoEmail(outroEmail);
  await http('POST', '/auth/confirmar-email', { email: outroEmail, codigo: codigoOutro ?? '000000' });
  const tokenOutro = await entrar(outroEmail, SENHA_DO_MORADOR);
  const pedidoOutro = await http('POST', `/condominios/${condA.id}/pedidos`, { unidadeId: unidadeA.id, tipo: 'DEPENDENTE' }, tokenOutro);

  const semMotivo = await http('POST', `/condominios/${condA.id}/pedidos/${pedidoOutro.corpo.id}/recusar`, { motivo: 'x' }, tokenA);
  confere('motivo curto demais é recusado', semMotivo.status === 400, semMotivo.corpo);

  const MOTIVO = 'Este apartamento não é o seu. Confira o número e peça de novo.';
  const recusou = await http('POST', `/condominios/${condA.id}/pedidos/${pedidoOutro.corpo.id}/recusar`, { motivo: MOTIVO }, tokenA);
  confere('o síndico recusa com motivo', recusou.status === 201 && recusou.corpo.situacao === 'RECUSADO', recusou.corpo);

  const meusDepois = await http('GET', '/eu/pedidos', undefined, tokenOutro);
  confere('o morador LÊ o motivo da recusa', meusDepois.corpo[0]?.motivo === MOTIVO, meusDepois.corpo);

  const avisoDaRecusa = await http('GET', '/eu/notificacoes', undefined, tokenOutro);
  confere('e recebe um aviso na caixa', avisoDaRecusa.corpo.some((a: { tipo: string }) => a.tipo === 'PEDIDO_DE_CADASTRO_RECUSADO'), avisoDaRecusa.corpo);

  confere(
    'recusado pode pedir de novo (o índice é só sobre PENDENTE)',
    (await http('POST', `/condominios/${condA.id}/pedidos`, { unidadeId: unidadeA.id, tipo: 'TITULAR' }, tokenOutro)).status === 201,
  );

  // --- 8. Aprovar ------------------------------------------------------------
  secao('8. Aprovar');

  const avisoDoSindico = await http('GET', '/eu/notificacoes', undefined, tokenA);
  confere('o síndico foi avisado do pedido', avisoDoSindico.corpo.some((a: { tipo: string }) => a.tipo === 'PEDIDO_DE_CADASTRO'), avisoDoSindico.corpo);

  const aprovado = await http('POST', `/condominios/${condA.id}/pedidos/${pedido.corpo.id}/aprovar`, {}, tokenA);
  confere('o síndico aprova', aprovado.status === 201 && aprovado.corpo.situacao === 'APROVADO', aprovado.corpo);

  const deNovo = await http('POST', `/condominios/${condA.id}/pedidos/${pedido.corpo.id}/aprovar`, {}, tokenA);
  confere('aprovar duas vezes é recusado', deNovo.status === 409, deNovo.corpo);

  const tokenAprovado = await entrar(email, SENHA_DO_MORADOR);
  const veiculosAgora = await http('GET', `/condominios/${condA.id}/veiculos`, undefined, tokenAprovado);
  confere('agora o morador lê os veículos da unidade dele', veiculosAgora.status === 200, veiculosAgora.corpo);

  const papeis = await comoPlataforma((tx) => tx.papelDoUsuario.findMany({ where: { condominioId: condA.id, usuario: { email } }, select: { papel: true } }));
  confere('e ganhou exatamente o papel MORADOR', papeis.length === 1 && papeis[0]?.papel === 'MORADOR', papeis);

  const avisoDoMorador = await http('GET', '/eu/notificacoes', undefined, tokenAprovado);
  confere('o morador é avisado da aprovação', avisoDoMorador.corpo.some((a: { tipo: string }) => a.tipo === 'PEDIDO_DE_CADASTRO_APROVADO'), avisoDoMorador.corpo);

  const jaMora = await http('POST', `/condominios/${condA.id}/pedidos`, { unidadeId: unidadeA.id, tipo: 'TITULAR' }, tokenAprovado);
  confere('quem já é morador não pede de novo', jaMora.status === 409, jaMora.corpo);

  // --- 9. Limite de carros por unidade ---------------------------------------
  secao('9. Limite de carros por unidade');

  const semLimite = await http('GET', `/condominios/${condA.id}/posso`, undefined, tokenAprovado);
  confere('sem limite configurado, o padrão é sem limite', semLimite.corpo.veiculosPorUnidade === null, semLimite.corpo);
  confere('e a unidade diz "cabem: null"', semLimite.corpo.unidades[0]?.cabem === null, semLimite.corpo.unidades);

  await http('PUT', `/condominios/${condA.id}/configuracao`, { veiculosPorUnidade: 1 }, tokenA);

  const primeiro = await http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'LIM1A11', cor: 'prata' }, tokenAprovado);
  confere('o primeiro carro entra', primeiro.status === 201, primeiro.corpo);

  const segundo = await http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'LIM2B22', cor: 'preto' }, tokenAprovado);
  confere('o segundo é recusado com 409', segundo.status === 409, segundo.corpo);
  confere('e a mensagem é para gente, sem jargão', typeof segundo.corpo?.mensagem === 'string' && segundo.corpo.mensagem.includes('até 1 carro'), segundo.corpo);

  const posso = await http('GET', `/condominios/${condA.id}/posso`, undefined, tokenAprovado);
  confere('o app sabe que não cabe mais, sem tentar', posso.corpo.unidades[0]?.cabem === 0, posso.corpo.unidades);

  // Carro PENDENTE conta: senão bastaria pedir vários de uma vez.
  confere('o carro pendente conta para o limite', posso.corpo.unidades[0]?.usados >= 1, posso.corpo.unidades);

  // Dois ao mesmo tempo: a trava por unidade é o que impede os dois passarem.
  await http('PUT', `/condominios/${condA.id}/configuracao`, { veiculosPorUnidade: 2 }, tokenA);
  const [a, b] = await Promise.all([
    http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'PAR1C33', cor: 'azul' }, tokenAprovado),
    http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'PAR2D44', cor: 'verde' }, tokenAprovado),
  ]);
  const passaram = [a, b].filter((r) => r.status === 201).length;
  confere('dois pedidos ao mesmo tempo não passam do limite', passaram === 1, { a: a.status, b: b.status, corpoA: a.corpo, corpoB: b.corpo });

  // Exceção da unidade: substitui o limite do condomínio.
  await http('PATCH', `/condominios/${condA.id}/unidades/${unidadeA.id}`, { limiteDeVeiculos: 5 }, tokenA);
  const comExcecao = await http('GET', `/condominios/${condA.id}/posso`, undefined, tokenAprovado);
  confere('a exceção da unidade vale sobre o limite do condomínio', comExcecao.corpo.unidades[0]?.limite === 5, comExcecao.corpo.unidades);
  confere('e a origem do limite é dita', comExcecao.corpo.unidades[0]?.origem === 'EXCECAO_DA_UNIDADE', comExcecao.corpo.unidades);
  confere(
    'com a exceção, cadastrar volta a funcionar',
    (await http('POST', `/condominios/${condA.id}/veiculos`, { unidadeId: unidadeA.id, placa: 'EXC1E55', cor: 'cinza' }, tokenAprovado)).status === 201,
  );

  // --- 10. Visitante quando o condomínio não permite -------------------------
  secao('10. Visitante desligado pelo condomínio');

  await http('PUT', `/condominios/${condA.id}/configuracao`, { visitantesPermitidos: false }, tokenA);
  const possoSem = await http('GET', `/condominios/${condA.id}/posso`, undefined, tokenAprovado);
  confere('o app sabe que visitante está desligado', possoSem.corpo.visitantesPermitidos === false, possoSem.corpo);

  const visitanteRecusado = await http('POST', `/condominios/${condA.id}/visitantes`, { unidadeId: unidadeA.id, placa: 'VIS1F66', cor: 'branco', duracao: '1d' }, tokenAprovado);
  confere('e a API recusa mesmo assim, se alguém tentar', visitanteRecusado.status >= 400, { status: visitanteRecusado.status, corpo: visitanteRecusado.corpo });

  // --- 11. Auditoria ---------------------------------------------------------
  secao('11. Auditoria');

  const auditoria = await http('GET', `/condominios/${condA.id}/auditoria`, undefined, tokenA);
  const acoes = new Set((auditoria.corpo as { acao: string }[]).map((r) => r.acao));
  for (const esperada of ['PEDIDO_DE_CADASTRO_CRIADO', 'PEDIDO_DE_CADASTRO_APROVADO', 'PEDIDO_DE_CADASTRO_RECUSADO', 'CODIGO_DE_ENTRADA_GERADO']) {
    confere(`${esperada} fica na auditoria`, acoes.has(esperada), [...acoes]);
  }

  const registros = await comoPlataforma((tx) =>
    tx.registroDeAuditoria.findMany({ where: { condominioId: condA.id, acao: 'CODIGO_DE_ENTRADA_GERADO' }, select: { depois: true } }),
  );
  confere(
    'o código NÃO vai para a auditoria: é segredo de acesso',
    registros.every((r) => !JSON.stringify(r.depois ?? {}).includes(novoCodigo.replace('-', ''))),
    registros,
  );

  // --- 12. O convite por link, com entrada automática ------------------------
  secao('12. Convite por link: entra na hora');

  const unidadeB = (await http('POST', `/condominios/${condB.id}/unidades`, { bloco: '', numero: '7' }, tokenB)).corpo;
  const conviteB = await http('POST', `/condominios/${condB.id}/codigo-de-entrada`, { diasDeValidade: 30, usos: 1 }, tokenB);
  const codigoB = conviteB.corpo.codigo as string;

  const vizinhoEmail = emailDe('vizinho');
  await criarConta({ nome: 'Vizinho do Link', email: vizinhoEmail, senha: SENHA_DO_MORADOR, aceitouOsTermos: true });
  const codigoVizinho = await codigoDoEmail(vizinhoEmail);
  await http('POST', '/auth/confirmar-email', { email: vizinhoEmail, codigo: codigoVizinho ?? '000000' });
  const tokenVizinho = await entrar(vizinhoEmail, SENHA_DO_MORADOR);

  const achouB = await http('POST', '/condominios/por-codigo', { codigo: codigoB }, tokenVizinho);
  confere('o link leva ao condomínio', achouB.status === 201 && achouB.corpo.nome === condB.nome, achouB.corpo);

  const entrouDireto = await http('POST', `/condominios/${condB.id}/pedidos`, { unidadeId: unidadeB.id, tipo: 'TITULAR' }, tokenVizinho);
  confere('preencheu e JÁ ENTROU, sem fila', entrouDireto.status === 201 && entrouDireto.corpo.situacao === 'APROVADO', entrouDireto.corpo);

  const veiculosDoVizinho = await http('GET', `/condominios/${condB.id}/veiculos`, undefined, await entrar(vizinhoEmail, SENHA_DO_MORADOR));
  confere('e já consegue usar o condomínio', veiculosDoVizinho.status === 200, veiculosDoVizinho.corpo);

  const papelDoVizinho = await comoPlataforma((tx) =>
    tx.papelDoUsuario.findMany({ where: { condominioId: condB.id, usuario: { email: vizinhoEmail } }, select: { papel: true } }),
  );
  confere('com o papel MORADOR, e só ele', papelDoVizinho.length === 1 && papelDoVizinho[0]?.papel === 'MORADOR', papelDoVizinho);

  const avisoDeB = await http('GET', '/eu/notificacoes', undefined, tokenB);
  confere(
    'o síndico é avisado de quem entrou pelo link',
    avisoDeB.corpo.some((a: { tipo: string }) => a.tipo === 'MORADOR_ENTROU_PELO_LINK'),
    avisoDeB.corpo,
  );

  const auditoriaB = await http('GET', `/condominios/${condB.id}/auditoria`, undefined, tokenB);
  confere(
    'e a auditoria registra que foi pelo link, não pela mão do síndico',
    (auditoriaB.corpo as { acao: string }[]).some((r) => r.acao === 'MORADOR_ENTROU_PELO_LINK'),
    auditoriaB.corpo,
  );

  // --- 13. O link se esgota e vence -----------------------------------------
  secao('13. O link se esgota e vence');

  const terceiroEmail = emailDe('tarde-demais');
  await criarConta({ nome: 'Chegou Tarde', email: terceiroEmail, senha: SENHA_DO_MORADOR, aceitouOsTermos: true });
  const codigoTerceiro = await codigoDoEmail(terceiroEmail);
  await http('POST', '/auth/confirmar-email', { email: terceiroEmail, codigo: codigoTerceiro ?? '000000' });
  const tokenTerceiro = await entrar(terceiroEmail, SENHA_DO_MORADOR);

  const esgotado = await http('POST', '/condominios/por-codigo', { codigo: codigoB }, tokenTerceiro);
  confere('o link de 1 uso não vale para a segunda pessoa', esgotado.status === 404, esgotado.corpo);
  confere('e responde IGUAL a um código que não existe', JSON.stringify(esgotado.corpo) === JSON.stringify(inexistente.corpo), {
    esgotado: esgotado.corpo,
    inexistente: inexistente.corpo,
  });

  // Vencimento: o relógio é empurrado no banco, que é o único jeito de testar
  // prazo sem esperar o prazo passar.
  const comPrazo = await http('POST', `/condominios/${condB.id}/codigo-de-entrada`, { diasDeValidade: 30 }, tokenB);
  await comoPlataforma((tx) =>
    tx.condominio.update({ where: { id: condB.id }, data: { codigoExpiraEm: new Date(Date.now() - 1000) } }),
  );
  const vencido = await http('POST', '/condominios/por-codigo', { codigo: comPrazo.corpo.codigo }, tokenTerceiro);
  confere('link vencido não vale', vencido.status === 404, vencido.corpo);

  const semPrazo = await http('POST', `/condominios/${condB.id}/codigo-de-entrada`, { diasDeValidade: null }, tokenB);
  confere(
    'link sem prazo volta a valer (é escolha explícita de quem gerou)',
    (await http('POST', '/condominios/por-codigo', { codigo: semPrazo.corpo.codigo }, tokenTerceiro)).status === 201,
  );

  await nuvem.$disconnect();
}

void main().then(encerrar, async (e: unknown) => {
  console.error(e);
  await nuvem.$disconnect();
  process.exit(1);
});
