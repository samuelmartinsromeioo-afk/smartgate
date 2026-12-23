/**
 * Verificação ponta a ponta da Fase 3 (backend): cadastros, permissões,
 * visitantes, emergência, decisão no servidor do condomínio, histórico,
 * avisos e retenção.
 *
 * Pré-requisito: API rodando. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase3.ts
 */
import type { LeituraDoPortao } from '../../apps/local/src/decisor.js';
import { Agente } from '../../apps/local/src/agente.js';
import { lerChaves } from '../../apps/local/src/chaves.js';
import { inscrever } from '../../apps/local/src/inscrever.js';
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
  falhas,
  http,
  nuvem,
  secao,
  superadminDeTeste,
  sufixo,
} from './comum.js';

const codigos = (r: { decisao: { motivos: readonly { codigo: string }[] } }) => r.decisao.motivos.map((m) => m.codigo);

function ler(placa: string | null, o: Partial<LeituraDoPortao> = {}): LeituraDoPortao {
  return {
    portaoId: null,
    sentido: 'ENTRADA',
    camera: placa ? { placa, confianca: 0.96 } : null,
    servidor: placa ? { placa, confianca: 0.95 } : null,
    cor: null,
    corConfiavel: true,
    categoria: 'CARRO',
    viaturaDetectada: false,
    portaoApto: true,
    ...o,
  };
}

async function main(): Promise<void> {
  const superToken = await superadminDeTeste();

  // --- montagem do condomínio -------------------------------------------------------
  secao('Condomínio, equipe e unidades');
  const c = await http('POST', '/plataforma/condominios', { nome: `E2E Fase 3 ${sufixo}` }, superToken);
  const C = c.corpo.id as string;
  const base = `/condominios/${C}`;
  const uAdmin = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f3-admin'), nome: 'Admin', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const uPorteiro = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f3-porteiro'), nome: 'Porteiro', papel: 'PORTEIRO' }, superToken);
  const admin = (await entrarConfigurandoMfa(emailDe('f3-admin'), uAdmin.corpo.senhaInicial)).acesso;
  const porteiro = await entrar(emailDe('f3-porteiro'), uPorteiro.corpo.senhaInicial);
  confere('porteiro entra sem MFA obrigatório', typeof porteiro === 'string');

  const un = async (bloco: string, numero: string) => (await http('POST', `${base}/unidades`, { bloco, numero }, admin)).corpo.id as string;
  const A101 = await un('A', '101');
  const A102 = await un('A', '102');
  const B201 = await un('B', '201');
  confere('gestão cria unidades', [A101, A102, B201].every((x) => typeof x === 'string'));
  confere('unidade repetida dá 409', (await http('POST', `${base}/unidades`, { bloco: 'A', numero: '101' }, admin)).status === 409);

  // Portão é instalação física e entra no contrato: só a plataforma cadastra.
  secao('Portões: a plataforma cadastra, a gestão só vê');
  const versaoAntes = (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  const pelaGestao = await http('POST', `${base}/portoes`, { nome: 'Portão do síndico', sentido: 'ENTRADA' }, admin);
  confere('gestão não cria portão (a rota não existe mais)', pelaGestao.status === 404, { status: pelaGestao.status, corpo: pelaGestao.corpo });
  const gestaoNaPlataforma = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'Portão do síndico', sentido: 'ENTRADA' }, admin);
  confere('gestão não usa a rota da plataforma (403)', gestaoNaPlataforma.status === 403, { status: gestaoNaPlataforma.status, corpo: gestaoNaPlataforma.corpo });
  const pelaPlataforma = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'Entrada principal', sentido: 'ENTRADA' }, superToken);
  confere('plataforma cadastra o portão', pelaPlataforma.status === 201 && pelaPlataforma.corpo.abrePeloLaco === false, pelaPlataforma.corpo);
  const versaoDepois = (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  confere('cadastrar portão sobe a versão dos cadastros (vai no pacote)', versaoDepois === versaoAntes + 1, { versaoAntes, versaoDepois });
  const repetido = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'entrada PRINCIPAL', sentido: 'ENTRADA' }, superToken);
  confere('nome de portão repetido dá 409', repetido.status === 409, { status: repetido.status, corpo: repetido.corpo });
  const vistosPelaGestao = (await http('GET', `${base}/portoes`, undefined, admin)).corpo as { id: string; nome: string }[];
  confere('gestão vê só o portão da plataforma', vistosPelaGestao.length === 1 && vistosPelaGestao[0]?.id === pelaPlataforma.corpo.id, vistosPelaGestao);
  const vistosPelaPlataforma = (await http('GET', `/plataforma/condominios/${C}/portoes`, undefined, superToken)).corpo as { id: string }[];
  confere('plataforma lista os portões do condomínio', vistosPelaPlataforma.length === 1, vistosPelaPlataforma);
  const audPortao = await comoPlataforma((tx) => tx.registroDeAuditoria.findFirst({ where: { condominioId: C, acao: 'PORTAO_CRIADO' } }));
  confere('cadastro do portão fica na auditoria', audPortao?.entidadeId === pelaPlataforma.corpo.id, audPortao);

  const morador = async (quem: string, unidadeId: string, tipo = 'TITULAR') => {
    const r = await http('POST', `${base}/moradores`, { email: emailDe(quem), nome: quem, unidadeId, tipo }, admin);
    return entrar(emailDe(quem), r.corpo.senhaInicial);
  };
  const m1 = await morador('f3-m1', A101);
  const dep = await morador('f3-dep', A101, 'DEPENDENTE');
  const m2 = await morador('f3-m2', A102);
  confere('moradores vinculados entram (MFA opcional)', [m1, dep, m2].every((x) => typeof x === 'string'));

  // Toda mudança de configuração passa pela plataforma e exige a origem do
  // pedido: é o que impede o poder de só mudar de mãos.
  const configurar = (configuracao: Record<string, unknown>, quem = superToken) =>
    http('PUT', `/plataforma/condominios/${C}/configuracao`, { configuracao, pedidoPor: 'e2e: pedido de teste' }, quem);

  secao('Permissões e privacidade');
  confere('morador não cria unidade (403)', (await http('POST', `${base}/unidades`, { numero: '999' }, m1)).status === 403);
  const unidadesM1 = (await http('GET', `${base}/unidades`, undefined, m1)).corpo as { id: string }[];
  confere('morador vê só a própria unidade', unidadesM1.length === 1 && unidadesM1[0]?.id === A101);
  const vizinhosM1 = (await http('GET', `${base}/moradores`, undefined, m1)).corpo as { nome: string; email?: string }[];
  confere('titular vê os moradores da unidade, sem e-mail', vizinhosM1.length === 2 && vizinhosM1.every((x) => x.email === undefined));
  confere('dependente vê só a si mesmo', ((await http('GET', `${base}/moradores`, undefined, dep)).corpo as unknown[]).length === 1);
  confere('morador de outra unidade não vê A-101', !((await http('GET', `${base}/moradores`, undefined, m2)).corpo as { unidadeId: string }[]).some((x) => x.unidadeId === A101));
  confere('morador não vê o painel da gestão (403)', (await http('GET', `${base}/painel`, undefined, m1)).status === 403);
  // A configuração saiu das mãos da gestão em 21/12/2026 — quem altera é a
  // plataforma, a pedido formal (ver verifica-autocadastro.ts, seção 14). A rota
  // antiga não existe mais; na nova, o morador continua barrado.
  confere('a rota antiga de configuração não existe mais', (await http('PUT', `${base}/configuracao`, { vagasDeVisitante: 99 }, m1)).status === 404);
  confere('morador não altera configuração pela plataforma (403)', (await configurar({ vagasDeVisitante: 99 }, m1)).status === 403);
  const outro = await http('POST', '/plataforma/condominios', { nome: `E2E Outro ${sufixo}` }, superToken);
  confere('morador não entra em outro condomínio (403)', (await http('GET', `/condominios/${outro.corpo.id}/unidades`, undefined, m1)).status === 403);
  confere('superadmin não lê dados do condomínio sem papel nele (403)', (await http('GET', `${base}/veiculos`, undefined, superToken)).status === 403);

  secao('Configuração');
  confere('configuração inválida é recusada (alta < média)', (await configurar({ limitesDeConfianca: { alta: 0.5, media: 0.8 } })).status === 400);
  const cfg = await configurar({ vagasDeVisitante: 1, visitantesSimultaneosPorUnidade: 2, prazoMaximoDeVisitanteDias: 10 });
  confere('a plataforma ajusta vagas, limites e prazo', cfg.corpo.vagasDeVisitante === 1 && cfg.corpo.minutosDoModoEmergencia === 20, cfg.corpo);
  const audCfg = await comoPlataforma((tx) => tx.registroDeAuditoria.findFirst({ where: { condominioId: C, acao: 'CONFIGURACAO_ALTERADA_PELA_PLATAFORMA' } }));
  confere('auditoria guarda antes e depois da configuração', (audCfg?.antes as { vagasDeVisitante?: number })?.vagasDeVisitante === 2 && (audCfg?.depois as { vagasDeVisitante?: number })?.vagasDeVisitante === 1);

  // Horário permitido para visitante (§12.2), que entrou na Fase 7. Vazio é o
  // padrão: restringir horário é escolha do condomínio, não nossa.
  confere('por padrão visitante não tem restrição de horário', Array.isArray(cfg.corpo.horariosDeVisitante) && cfg.corpo.horariosDeVisitante.length === 0, cfg.corpo.horariosDeVisitante);
  const comHorario = await configurar({ horariosDeVisitante: [{ dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1200 }] });
  confere('a plataforma define o horário de visitante', comHorario.status === 200 && comHorario.corpo.horariosDeVisitante?.length === 1, comHorario.corpo.horariosDeVisitante);
  const horarioRuim = await configurar({ horariosDeVisitante: [{ dias: [9], inicio: 480, fim: 1200 }] });
  confere('dia da semana inválido é recusado', horarioRuim.status === 400, horarioRuim.corpo);
  const semHorario = await configurar({ horariosDeVisitante: [] });
  confere('e dá para tirar a restrição de novo', semHorario.status === 200 && semHorario.corpo.horariosDeVisitante.length === 0);

  // --- veículos -------------------------------------------------------------------------
  secao('Veículos');
  const pedido = await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'abc-1d23', cor: 'prata', modelo: 'Onix' }, m1);
  const V1 = pedido.corpo.id as string;
  confere('morador cadastra veículo: fica PENDENTE', pedido.status === 201 && pedido.corpo.situacao === 'PENDENTE' && pedido.corpo.placa === 'ABC1D23');
  confere('morador não cadastra veículo em outra unidade (403)', (await http('POST', `${base}/veiculos`, { unidadeId: A102, placa: 'AAA1A11', cor: 'azul' }, m1)).status === 403);
  confere('placa inválida dá 400', (await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'AB12', cor: 'azul' }, m1)).corpo.codigo === 'PLACA_INVALIDA');
  confere('mesma placa no formato antigo (ABC1323) é duplicata (409)', (await http('POST', `${base}/veiculos`, { unidadeId: A102, placa: 'ABC-1323', cor: 'prata' }, m2)).status === 409);
  confere('morador de outra unidade não lista os veículos de A-101 (403)', (await http('GET', `${base}/veiculos?unidadeId=${A101}`, undefined, m2)).status === 403);
  confere('…e nem aparecem na lista dele', ((await http('GET', `${base}/veiculos`, undefined, m2)).corpo as unknown[]).length === 0);
  const avisoGestao = await comoPlataforma((tx) => tx.notificacao.count({ where: { condominioId: C, tipo: 'VEICULO_AGUARDANDO_APROVACAO' } }));
  confere('gestão é avisada do pedido', avisoGestao >= 1);
  confere('morador não aprova (403)', (await http('POST', `${base}/veiculos/${V1}/aprovar`, undefined, m1)).status === 403);
  const aprov = await http('POST', `${base}/veiculos/${V1}/aprovar`, undefined, admin);
  confere('gestão aprova: ATIVO', aprov.corpo.situacao === 'ATIVO');
  const linha = await comoPlataforma((tx) => tx.veiculo.findUniqueOrThrow({ where: { id: V1 } }));
  confere('placa guardada cifrada no banco', linha.placaCifrada.startsWith('v1:') && !JSON.stringify(linha).includes('ABC1D23'));
  confere('morador liga o aviso de entrada/saída', (await http('POST', `${base}/veiculos/${V1}/aviso`, undefined, m1)).status === 204);

  const v2 = await http('POST', `${base}/veiculos`, { unidadeId: A102, placa: 'DEF2G34', cor: 'branco', categoria: 'CARRO' }, admin);
  confere('gestão cadastra já ATIVO', v2.corpo.situacao === 'ATIVO');
  const v3 = await http('POST', `${base}/veiculos`, { unidadeId: B201, placa: 'GHI3J45', cor: 'preto' }, admin);
  const V3 = v3.corpo.id as string;
  confere('veículo de unidade sem moradores é aceito no cadastro', v3.status === 201);

  // --- visitantes -------------------------------------------------------------------------
  secao('Visitantes');
  const vis1 = await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'XYZ9A87', cor: 'preto', nome: 'Visitante Teste', duracao: '1d' }, m1);
  const L1 = vis1.corpo.id as string;
  confere('morador libera visitante por 1 dia', vis1.status === 201 && vis1.corpo.situacao === 'VIGENTE');
  confere('prazo acima do limite do condomínio dá 400', (await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'QQQ1Q11', cor: 'azul', duracao: '1m' }, m1)).corpo.codigo === 'PRAZO_ACIMA_DO_LIMITE');
  const vis2 = await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'JKL4M56', cor: 'azul', duracao: '2d' }, m1);
  const L2 = vis2.corpo.id as string;
  confere('limite de visitantes simultâneos por unidade (409)', (await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'RST7U89', cor: 'cinza', duracao: '1d' }, m1)).corpo.codigo === 'LIMITE_DE_VISITANTES');
  confere('vizinho não cancela visitante alheio (403)', (await http('POST', `${base}/visitantes/${L1}/cancelar`, undefined, m2)).status === 403);
  confere('vizinho não vê os visitantes de A-101', ((await http('GET', `${base}/visitantes`, undefined, m2)).corpo as unknown[]).length === 0);
  const hoje = (await http('GET', `${base}/visitantes?periodo=hoje`, undefined, porteiro)).corpo as { id: string; nome: string }[];
  confere('portaria vê os visitantes esperados hoje, com nome', hoje.some((x) => x.id === L1 && x.nome === 'Visitante Teste'));
  const avisoPortaria = await comoPlataforma((tx) => tx.notificacao.count({ where: { condominioId: C, tipo: 'VISITANTE_CADASTRADO' } }));
  confere('portaria é avisada de cada visitante', avisoPortaria >= 2);
  confere('cancelar visitante', (await http('POST', `${base}/visitantes/${L2}/cancelar`, undefined, m1)).corpo.situacao === 'CANCELADA');
  const linhaVis = await comoPlataforma((tx) => tx.liberacaoDeVisitante.findUniqueOrThrow({ where: { id: L1 } }));
  confere('nome e placa do visitante guardados cifrados', !JSON.stringify(linhaVis).includes('Visitante Teste') && !JSON.stringify(linhaVis).includes('XYZ9A87'));
  confere('liberação ainda não está na portaria (sem servidor local)', vis1.corpo.naPortaria === false);

  // --- servidor do condomínio -----------------------------------------------------------
  secao('Servidor do condomínio decide com o pacote');
  const s = await http('POST', `/plataforma/condominios/${C}/servidores-locais`, { nome: 'Portaria' }, superToken);
  const local = bancoLocalNovo();
  await inscrever(local, API, s.corpo.token);
  const identidade = await local.identidade.findUniqueOrThrow({ where: { id: 1 } });
  const agente = new Agente(local, identidade, lerChaves()!.privada, { intervaloDoOutboxMs: 200, log: () => undefined });
  agente.iniciar();
  const versaoNaNuvem = async () => (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  const sincronizado = () => ate(async () => (await agente.versaoAtual()) === (await versaoNaNuvem()), 10_000);
  confere('servidor recebe o pacote atual', await sincronizado());
  confere('visitante aparece como "na portaria" depois da sincronização', await ate(async () => ((await http('GET', `${base}/visitantes`, undefined, m1)).corpo as { id: string; naPortaria: boolean }[]).some((x) => x.id === L1 && x.naPortaria)));
  const pacote = await local.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  confere('pacote não traz veículo removido nem visitante cancelado', !JSON.stringify(pacote?.cadastros).includes('JKL4M56'));

  let r = await agente.processarLeitura(ler('ABC1D23', { cor: 'prata' }));
  confere('morador aprovado: ABRE', r.decisao.acao === 'ABRIR' && r.dados.tipo === 'MORADOR' && r.dados.unidadeId === A101, r.decisao);
  r = await agente.processarLeitura(ler('ABC1D23', { cor: 'prata' }));
  confere('entrou de novo sem sair: portaria', r.decisao.acao === 'CONSULTAR_PORTARIA' && codigos(r).includes('ENTRADA_SEM_SAIDA'));
  r = await agente.processarLeitura(ler('ABC1D23', { sentido: 'SAIDA' }));
  confere('saída livre: registra e identifica o morador', r.decisao.acao === 'REGISTRAR' && r.dados.tipo === 'MORADOR');
  r = await agente.processarLeitura(ler('ZZZ9Z99'));
  confere('placa desconhecida: NEGA', r.decisao.acao === 'NEGAR' && codigos(r).includes('PLACA_NAO_CADASTRADA'));
  r = await agente.processarLeitura(ler('DEF2G34', { cor: 'vermelho' }));
  confere('cor diferente da cadastrada: portaria (possível clone)', r.decisao.acao === 'CONSULTAR_PORTARIA' && codigos(r).includes('COR_DIVERGENTE'));
  r = await agente.processarLeitura(ler('GHI3J45', { cor: 'preto' }));
  confere('veículo sem morador ativo: NEGA', r.decisao.acao === 'NEGAR' && codigos(r).includes('SEM_MORADOR_ATIVO'));
  r = await agente.processarLeitura(ler('XYZ9A87', { cor: 'preto' }));
  confere('visitante no prazo: ABRE', r.decisao.acao === 'ABRIR' && r.dados.tipo === 'VISITANTE' && r.dados.unidadeId === A101);
  r = await agente.processarLeitura(ler('JKL4M56', { cor: 'azul' }));
  confere('visitante cancelado: NEGA', r.decisao.acao === 'NEGAR');
  r = await agente.processarLeitura(ler('ABC1D2O'));
  confere('placa com letra no lugar de número: portaria, nunca "corrige"', r.decisao.acao === 'CONSULTAR_PORTARIA' && codigos(r).includes('PLACA_ILEGIVEL'));
  r = await agente.processarLeitura(ler(null, { viaturaDetectada: true }));
  confere('viatura sem emergência acionada: portaria, não abre', r.decisao.acao === 'CONSULTAR_PORTARIA' && codigos(r).includes('VIATURA_SEM_EMERGENCIA'));

  secao('Mudanças chegam ao portão em segundos');
  let t0 = Date.now();
  await http('POST', `${base}/veiculos/${V1}/bloquear`, { motivo: 'teste de bloqueio' }, admin);
  confere('bloqueio sincronizado', await sincronizado());
  const segundos = (Date.now() - t0) / 1000;
  r = await agente.processarLeitura(ler('ABC1D23', { cor: 'prata' }));
  confere(`bloqueado: NEGA (chegou em ${segundos.toFixed(1)} s)`, r.decisao.acao === 'NEGAR' && codigos(r).includes('VEICULO_BLOQUEADO') && segundos < 5);
  await http('POST', `${base}/veiculos/${V1}/desbloquear`, undefined, admin);
  await http('PATCH', `${base}/unidades/${A102}`, { situacao: 'INATIVA' }, admin);
  await sincronizado();
  r = await agente.processarLeitura(ler('DEF2G34', { cor: 'branco' }));
  confere('unidade inativa: NEGA', r.decisao.acao === 'NEGAR' && codigos(r).includes('UNIDADE_INATIVA'));
  confere('morador de unidade inativa perde o acesso ao condomínio (403)', (await http('GET', `${base}/veiculos`, undefined, m2)).status === 403);
  await http('PATCH', `${base}/unidades/${A102}`, { situacao: 'ATIVA' }, admin);

  secao('Emergência');
  t0 = Date.now();
  const em = await http('POST', `${base}/emergencias`, { unidadeId: A101, tipo: 'SAUDE' }, m1);
  confere('morador aciona "Chamei uma emergência"', em.status === 201);
  confere('morador não aciona por outra unidade (403)', (await http('POST', `${base}/emergencias`, { unidadeId: A102 }, m1)).status === 403);
  const alerta = await comoPlataforma((tx) => tx.notificacao.findMany({ where: { condominioId: C, tipo: 'EMERGENCIA' }, select: { prioridade: true, usuarioId: true } }));
  confere('alerta em cascata: portaria e gestão, prioridade alta', alerta.length >= 2 && alerta.every((a) => a.prioridade === 'ALTA'));
  await sincronizado();
  r = await agente.processarLeitura(ler(null, { viaturaDetectada: true }));
  confere(`emergência acionada + viatura: ABRE (${((Date.now() - t0) / 1000).toFixed(1)} s do botão ao portão)`, r.decisao.acao === 'ABRIR' && r.dados.tipo === 'EMERGENCIA');
  for (let i = 0; i < 3; i += 1) await http('POST', `${base}/emergencias`, { unidadeId: A101 }, m1);
  const abuso = await comoPlataforma((tx) => tx.notificacao.count({ where: { condominioId: C, tipo: 'EMERGENCIA_ACIMA_DO_LIMITE' } }));
  confere('uso acima do limite alerta o síndico/gestão (sem bloquear o botão)', abuso >= 1);
  const ativas = (await http('GET', `${base}/emergencias`, undefined, m1)).corpo as { id: string }[];
  for (const e of ativas) await http('POST', `${base}/emergencias/${e.id}/encerrar`, undefined, m1);
  await sincronizado();
  r = await agente.processarLeitura(ler(null, { viaturaDetectada: true }));
  confere('emergência encerrada: viatura volta a ir para a portaria', r.decisao.acao === 'CONSULTAR_PORTARIA');

  secao('Vagas de visitante');
  const vis3 = await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'MNO5P67', cor: 'verde', duracao: '1d' }, m1);
  confere('segunda liberação aceita (a cancelada não conta)', vis3.status === 201);
  await sincronizado();
  r = await agente.processarLeitura(ler('MNO5P67', { cor: 'verde' }));
  confere('vaga única ocupada: portaria', r.decisao.acao === 'CONSULTAR_PORTARIA' && codigos(r).includes('SEM_VAGA_DE_VISITANTE'));
  r = await agente.processarLeitura(ler('XYZ9A87', { sentido: 'SAIDA' }));
  confere('visitante sai (registrado)', r.decisao.acao === 'REGISTRAR' && r.dados.tipo === 'VISITANTE');
  r = await agente.processarLeitura(ler('MNO5P67', { cor: 'verde' }));
  confere('vaga liberada: o outro visitante entra', r.decisao.acao === 'ABRIR');

  secao('Sem internet');
  agente.parar();
  await esperar(300);
  r = await agente.processarLeitura(ler('ABC1D23', { cor: 'prata' }));
  confere('sem internet, o portão continua decidindo', r.decisao.acao === 'ABRIR');
  const durante = await http('POST', `${base}/visitantes`, { unidadeId: A102, placa: 'PQR6S78', cor: 'cinza', duracao: '1d' }, m2);
  confere('visitante cadastrado durante a queda: ainda não está na portaria', durante.status === 201 && durante.corpo.naPortaria === false);
  const reconectado = new Agente(local, identidade, lerChaves()!.privada, { intervaloDoOutboxMs: 200, log: () => undefined });
  reconectado.iniciar();
  confere('internet volta: a liberação chega à portaria', await ate(async () => ((await http('GET', `${base}/visitantes`, undefined, m2)).corpo as { naPortaria: boolean }[]).some((x) => x.naPortaria)));
  confere('eventos acumulados chegam à nuvem', await ate(async () => (await local.outbox.count()) === 0));

  // --- histórico ---------------------------------------------------------------------------
  secao('Histórico de acessos');
  const todos = (await http('GET', `${base}/acessos?limite=500`, undefined, admin)).corpo as { placa: string | null; acao: string; tipo: string; unidadeId: string | null }[];
  confere('gestão vê todos os 18 acessos simulados, exatamente uma vez cada', todos.length === 18, todos.length);
  const porPlaca = (await http('GET', `${base}/acessos?placa=ABC1D23`, undefined, admin)).corpo as { placa: string }[];
  confere('filtro por placa', porPlaca.length >= 4 && porPlaca.every((x) => x.placa === 'ABC1D23'));
  const formatoAntigo = (await http('GET', `${base}/acessos?placa=ABC1323`, undefined, admin)).corpo as unknown[];
  confere('filtro pela placa no formato antigo acha a mesma', formatoAntigo.length === porPlaca.length);
  const negados = (await http('GET', `${base}/acessos?acao=NEGAR`, undefined, admin)).corpo as { acao: string }[];
  confere('filtro por resultado', negados.length >= 4 && negados.every((x) => x.acao === 'NEGAR'));
  const doMorador = (await http('GET', `${base}/acessos?limite=500`, undefined, dep)).corpo as { unidadeId: string }[];
  confere('morador vê só os acessos da própria unidade', doMorador.length > 0 && doMorador.every((x) => x.unidadeId === A101));
  confere('morador não pede acessos de outra unidade (403)', (await http('GET', `${base}/acessos?unidadeId=${A102}`, undefined, dep)).status === 403);
  confere('portaria vê o histórico', (await http('GET', `${base}/acessos`, undefined, porteiro)).status === 200);
  confere('portaria NÃO exporta (403)', (await http('GET', `${base}/acessos.csv`, undefined, porteiro)).status === 403);
  const csv = await http('GET', `${base}/acessos.csv`, undefined, admin);
  confere('gestão exporta CSV com placa e motivos', csv.status === 200 && csv.texto.includes('ocorrido_em') && csv.texto.includes('ABC1D23'));
  confere('exportação fica na auditoria', (await comoPlataforma((tx) => tx.registroDeAuditoria.count({ where: { condominioId: C, acao: 'HISTORICO_EXPORTADO' } }))) === 1);
  const bruto = await comoPlataforma((tx) => tx.eventoRecebido.findMany({ where: { condominioId: C, tipo: 'acesso' }, select: { dados: true } }));
  confere('evento bruto na nuvem não guarda a placa legível', bruto.length > 0 && !JSON.stringify(bruto).includes('ABC1D23'));
  const acessoDb = await comoPlataforma((tx) => tx.eventoDeAcesso.findFirst({ where: { condominioId: C } }));
  let alterou = true;
  try {
    await comoPlataforma(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sg.retencao', 'acessos-12-meses', true)`;
      await tx.eventoDeAcesso.delete({ where: { id: acessoDb!.id } });
    });
  } catch {
    alterou = false;
  }
  confere('nem a retenção apaga acesso com menos de 12 meses', !alterou);

  secao('Avisos');
  const minhas = (await http('GET', '/eu/notificacoes', undefined, m1)).corpo as { id: string; tipo: string }[];
  const tipos = new Set(minhas.map((n) => n.tipo));
  confere('morador recebe: veículo aprovado, passou, visitante entrou e saiu', ['VEICULO_APROVADO', 'VEICULO_PASSOU', 'VISITANTE_PASSOU'].every((t) => tipos.has(t)), [...tipos]);
  confere('gestão recebe alerta de possível clone', (await comoPlataforma((tx) => tx.notificacao.count({ where: { condominioId: C, tipo: 'POSSIVEL_CLONE' } }))) >= 1);
  const umaNotificacao = minhas[0]!.id;
  await http('POST', `/eu/notificacoes/${umaNotificacao}/lida`, undefined, m2);
  confere('outra pessoa não marca o meu aviso como lido', (await comoPlataforma((tx) => tx.notificacao.findUniqueOrThrow({ where: { id: umaNotificacao } }))).lidaEm == null);
  await http('POST', `/eu/notificacoes/${umaNotificacao}/lida`, undefined, m1);
  confere('marcar como lido', (await comoPlataforma((tx) => tx.notificacao.findUniqueOrThrow({ where: { id: umaNotificacao } }))).lidaEm != null);
  const meus = (await http('GET', '/eu/condominios', undefined, m1)).corpo as { id: string; unidades: { id: string }[] }[];
  confere('"meus condomínios" mostra a unidade do morador', meus.some((x) => x.id === C && x.unidades.some((u) => u.id === A101)));

  secao('Painel e auditoria');
  const painel = (await http('GET', `${base}/painel`, undefined, admin)).corpo;
  confere('painel com moradores, veículos, visitantes e negados do dia', painel.moradoresAtivos === 3 && painel.veiculosAtivos === 3 && painel.ultimas24h.negados >= 4, painel);
  confere('painel mostra o servidor sincronizado', painel.sincronizacao.servidores.length === 1);
  const aud = (await http('GET', `${base}/auditoria?limite=500`, undefined, admin)).corpo as { acao: string }[];
  const acoes = new Set(aud.map((a) => a.acao));
  confere('auditoria registra cadastros, aprovação, bloqueio, visitantes e emergências', ['UNIDADE_CRIADA', 'MORADOR_VINCULADO', 'VEICULO_APROVADO', 'VEICULO_BLOQUEADO', 'VISITANTE_LIBERADO', 'VISITANTE_CANCELADO', 'EMERGENCIA_ACIONADA', 'EMERGENCIA_ACIMA_DO_LIMITE'].every((a) => acoes.has(a)), [...acoes]);
  confere('morador não lê a auditoria (403)', (await http('GET', `${base}/auditoria`, undefined, m1)).status === 403);

  secao('Retenção (LGPD)');
  await comoPlataforma((tx) => tx.liberacaoDeVisitante.update({ where: { id: L2 }, data: { de: new Date(Date.now() - 40 * 86_400_000), ate: new Date(Date.now() - 31 * 86_400_000) } }));
  confere('só o superadmin dispara a retenção', (await http('POST', '/plataforma/manutencao/retencao', undefined, admin)).status === 403);
  const ret = await http('POST', '/plataforma/manutencao/retencao', undefined, superToken);
  const anon = await comoPlataforma((tx) => tx.liberacaoDeVisitante.findUniqueOrThrow({ where: { id: L2 } }));
  confere('visitante 30 dias após o fim: dados pessoais apagados', ret.status === 200 && anon.anonimizadaEm != null && anon.placaCifrada == null && anon.nomeCifrado == null && anon.cor == null);
  const ainda = await comoPlataforma((tx) => tx.liberacaoDeVisitante.findUniqueOrThrow({ where: { id: L1 } }));
  confere('visitante recente continua intacto', ainda.placaCifrada != null);

  secao('Transferência e remoção');
  const tr = await http('POST', `${base}/veiculos/${V3}/transferir`, { unidadeId: A102 }, admin);
  confere('transferir veículo para outra unidade vincula os moradores dela', tr.corpo.unidadeId === A102);
  await sincronizado();
  r = await reconectado.processarLeitura(ler('GHI3J45', { cor: 'preto' }));
  confere('após a transferência, o veículo entra', r.decisao.acao === 'ABRIR' && r.dados.unidadeId === A102);
  confere('morador remove o próprio veículo', (await http('POST', `${base}/veiculos/${V3}/remover`, undefined, m2)).corpo.situacao === 'REMOVIDO');
  await sincronizado();
  r = await reconectado.processarLeitura(ler('GHI3J45', { cor: 'preto', sentido: 'ENTRADA' }));
  confere('veículo removido: NEGA', r.decisao.acao === 'NEGAR');
  const recad = await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'GHI3J45', cor: 'preto' }, admin);
  confere('placa removida pode ser cadastrada de novo', recad.status === 201);

  reconectado.parar();
  await local.$disconnect();
}

main()
  .catch((e: unknown) => {
    console.error(e);
    falhas.push('erro inesperado');
  })
  .finally(() => {
    void nuvem;
    void encerrar();
  });
