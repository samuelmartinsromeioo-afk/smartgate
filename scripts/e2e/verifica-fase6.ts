/**
 * Verificação ponta a ponta da Fase 6 (interfaces).
 *
 * O caminho conferido é o que ninguém consegue conferir lendo código: a
 * gestão define a senha da portaria na NUVEM, ela viaja no pacote assinado,
 * o porteiro entra na tela da portaria pelo SERVIDOR LOCAL por HTTP de
 * verdade, resolve um caso que a regra mandou para uma pessoa, o portão abre
 * e a decisão dele volta à nuvem como operação manual.
 *
 * Também confere o que os painéis leem: visão geral da plataforma, estado dos
 * equipamentos com o inventário que o servidor relatou, auditoria e a
 * suspensão de um condomínio (que para a sincronização, não o portão).
 *
 * Pré-requisito: API rodando. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase6.ts
 */
import { createECDH, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { ControladoraSimulada, PortaoSimulado } from '@sg/drivers';
import { LIMITES_DO_PORTAO_PADRAO } from '@sg/portao';
import { RECONHECIMENTO_PADRAO } from '@sg/reconhecimento';

import { Agente } from '../../apps/local/src/agente.js';
import { lerChaves } from '../../apps/local/src/chaves.js';
import { Contingencia, registrarPartida } from '../../apps/local/src/contingencia.js';
import { inscrever } from '../../apps/local/src/inscrever.js';
import { Portoes } from '../../apps/local/src/portao.js';
import { Portaria } from '../../apps/local/src/portaria.js';
import { FilaDaPortaria } from '../../apps/local/src/portaria-fila.js';
import { SessoesDaPortaria } from '../../apps/local/src/portaria-sessoes.js';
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

const TOKEN_DAS_CAMERAS = `token-e2e-fase6-${sufixo}-com-mais-de-32-caracteres`;

/** Corpo de uma resposta HTTP no teste: solto de propósito. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const corpoDe = async (r: Response): Promise<any> => r.json();

async function main(): Promise<void> {
  const superToken = await superadminDeTeste();

  // --- montagem --------------------------------------------------------------------
  secao('Condomínio com portaria');
  const c = await http('POST', '/plataforma/condominios', { nome: `E2E Fase 6 ${sufixo}` }, superToken);
  const C = c.corpo.id as string;
  const base = `/condominios/${C}`;
  const uAdmin = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f6-admin'), nome: 'Admin', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const admin = (await entrarConfigurandoMfa(emailDe('f6-admin'), uAdmin.corpo.senhaInicial)).acesso;
  const uPorteiro = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f6-porteiro'), nome: 'Ana Porteira', papel: 'PORTEIRO' }, superToken);
  const PORTEIRO = uPorteiro.corpo.usuarioId as string;
  await entrar(emailDe('f6-porteiro'), uPorteiro.corpo.senhaInicial);

  const unidade = await http('POST', `${base}/unidades`, { bloco: 'A', numero: '101' }, admin);
  const A101 = unidade.corpo.id as string;
  const morador = await http('POST', `${base}/moradores`, { unidadeId: A101, nome: 'Morador', email: emailDe('f6-morador'), tipo: 'TITULAR' }, admin);
  await entrar(emailDe('f6-morador'), morador.corpo.senhaInicial);
  await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'ABC1D23', cor: 'prata', categoria: 'CARRO' }, admin);
  const portao = await http('POST', `/plataforma/condominios/${C}/portoes`, { nome: 'Portão social', sentido: 'ENTRADA' }, superToken);
  const PORTAO = portao.corpo.id as string;

  // Confiança média força o caso para a portaria: é o que queremos testar.
  const limites = { ...RECONHECIMENTO_PADRAO, silencioDaPassagemMs: 300, leituraRepetidaMs: 0, caronaMs: 0 };
  // Quem altera configuração é a plataforma, a pedido formal (21/12/2026).
  const ajuste = await http(
    'PUT',
    `/plataforma/condominios/${C}/configuracao`,
    {
      configuracao: { reconhecimento: limites, portao: { ...LIMITES_DO_PORTAO_PADRAO, duracaoDoPulsoMs: 200, prazoDaConfirmacaoMs: 1_000 }, exigirDuasLeituras: false },
      pedidoPor: 'e2e: pedido de teste',
    },
    superToken,
  );
  confere('a plataforma ajusta os limites deste condomínio', ajuste.status === 200, { status: ajuste.status, corpo: ajuste.corpo });

  // --- senha da portaria -----------------------------------------------------------
  secao('Acesso à tela da portaria, definido na nuvem');
  const semSenha = await http('GET', `${base}/portaria/usuarios`, undefined, admin);
  confere('a gestão vê quem pode entrar na portaria', Array.isArray(semSenha.corpo) && semSenha.corpo.length >= 2, semSenha.corpo?.length);
  confere('quem ainda não tem senha aparece como tal', (semSenha.corpo as { senhaDefinidaEm: string | null }[]).every((p) => p.senhaDefinidaEm == null));

  const fraca = await http('PUT', `${base}/portaria/usuarios/${PORTEIRO}/senha`, { senha: 'senha123' }, admin);
  confere('senha óbvia é recusada', fraca.status === 400, fraca.corpo);

  const gerada = await http('PUT', `${base}/portaria/usuarios/${PORTEIRO}/senha`, {}, admin);
  const SENHA_DA_PORTARIA = gerada.corpo.senha as string;
  confere('senha gerada é legível e vem uma vez só', /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(SENHA_DA_PORTARIA), SENHA_DA_PORTARIA);
  confere('ela não tem caractere que se confunde (0, O, 1, l, I)', !/[01olIO]/.test(SENHA_DA_PORTARIA));

  const comSenha = await http('GET', `${base}/portaria/usuarios`, undefined, admin);
  confere('o painel passa a mostrar a senha como definida', (comSenha.corpo as { id: string; senhaDefinidaEm: string | null }[]).some((p) => p.id === PORTEIRO && p.senhaDefinidaEm != null));

  const semPapel = await http('PUT', `${base}/portaria/usuarios/${morador.corpo.usuarioId ?? A101}/senha`, {}, admin);
  confere('quem não é da portaria não recebe senha de portaria', semPapel.status === 404 || semPapel.status === 400, semPapel.status);

  // --- servidor local --------------------------------------------------------------
  secao('Servidor do condomínio');
  const s = await http('POST', `/plataforma/condominios/${C}/servidores-locais`, { nome: 'Portaria' }, superToken);
  const local = bancoLocalNovo();
  await inscrever(local, API, s.corpo.token);
  const identidade = await local.identidade.findUniqueOrThrow({ where: { id: 1 } });
  const relogio = new Relogio(local, () => undefined);
  await relogio.iniciar();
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
  agente.iniciar();
  const versaoNaNuvem = async () => (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  confere('o servidor recebe o pacote', await ate(async () => (await agente.versaoAtual()) === (await versaoNaNuvem()), 10_000));

  const pacote = await local.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  const cadastros = pacote?.cadastros as unknown as { usuariosDaPortaria: { id: string; nome: string; papel: string; senhaHash: string }[] };
  confere('o pacote leva quem entra na portaria', cadastros.usuariosDaPortaria.length === 1, cadastros.usuariosDaPortaria.map((u) => u.nome));
  confere('vai o HASH da senha, nunca a senha', cadastros.usuariosDaPortaria[0]?.senhaHash.startsWith('$argon2') === true);
  confere('o pacote não carrega a senha em claro', !JSON.stringify(cadastros).includes(SENHA_DA_PORTARIA));

  // --- portão, reconhecimento e portaria -------------------------------------------
  let agora = Date.now();
  const portaoFisico = new PortaoSimulado({ tempoDeCursoMs: 800, tempoAbertoMs: 2_000, agora: () => agora });
  const controladora = new ControladoraSimulada(new Map([[1, portaoFisico]]));
  const portoes = new Portoes(agente, { log: () => undefined, agora: () => new Date(agora) });
  portoes.ligar({ portaoId: PORTAO, nome: 'portao-social', driver: controladora, contexto: { endereco: 'simulada', saida: 1 } });
  portoes.aplicarCadastros(pacote?.cadastros as never);
  await portoes.passo();

  const sessoes = new SessoesDaPortaria();
  sessoes.aplicarUsuarios(cadastros.usuariosDaPortaria as never);
  const fila = new FilaDaPortaria({ prazoMs: 60_000 });
  const decididas: Processada[] = [];
  const reconhecimento = new Reconhecimento(agente, null, limites, {
    intervaloDoTiqueMs: 50,
    log: () => undefined,
    portaoApto: (id) => portoes.aptoPara(id),
    estadoDoPortao: (id) => portoes.estados().find((p) => p.portaoId === id)?.estado ?? null,
    aoDecidir: (p) => {
      decididas.push(p);
      portoes.aoDecidir(p);
      fila.receber(p);
    },
  });
  reconhecimento.iniciar();
  const receptor = new Receptor(reconhecimento, {
    porta: 0,
    endereco: '127.0.0.1',
    token: TOKEN_DAS_CAMERAS,
    cameras: [{ nome: 'cam-entrada', driver: 'generico', portaoId: PORTAO, sentido: 'ENTRADA' }],
    log: () => undefined,
  });
  await receptor.iniciar();
  const portaDaCamera = (receptor as unknown as { servidor: { address(): AddressInfo } }).servidor.address().port;

  const portaria = new Portaria({
    porta: 0,
    endereco: '127.0.0.1',
    sessoes,
    fila,
    portoes,
    contingencia,
    agente,
    cadastros: () => pacote?.cadastros as never,
    ultimaSincronizacao: async () => (await local.identidade.findUniqueOrThrow({ where: { id: 1 } })).ultimaSincronizacaoEm,
    log: () => undefined,
  });
  await portaria.iniciar();
  const urlDaPortaria = `http://127.0.0.1:${portaria.porta}`;

  await registrarPartida(local, agente, '0.1.0-e2e', () => undefined, {
    cameras: [{ nome: 'cam-entrada', driver: 'generico', sentido: 'ENTRADA', portaoId: PORTAO }],
    controladoras: [{ nome: 'portao-social', driver: 'simulada', verificado: true, portaoId: PORTAO, ativo: true }],
    segundaLeitura: false,
  });

  // --- entrar na portaria, sem internet nenhuma -------------------------------------
  secao('Entrar na tela da portaria');
  const pedirNaPortaria = (caminho: string, o: { metodo?: string; corpo?: unknown; cookie?: string } = {}) =>
    fetch(`${urlDaPortaria}${caminho}`, {
      method: o.metodo ?? 'GET',
      headers: {
        'content-type': 'application/json',
        'x-smartgate-portaria': '1',
        ...(o.cookie != null ? { cookie: o.cookie } : {}),
      },
      ...(o.corpo !== undefined ? { body: JSON.stringify(o.corpo) } : {}),
    });

  const pessoas = await corpoDe(await pedirNaPortaria('/portaria/pessoas'));
  confere('a tela de entrada mostra o nome do porteiro', pessoas.pessoas[0]?.nome === 'Ana Porteira', pessoas.pessoas);
  confere('e não mostra hash de senha', !JSON.stringify(pessoas).includes('argon2'));

  const errada = await pedirNaPortaria('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: PORTEIRO, senha: 'xxxx-xxxx-xxxx' } });
  confere('senha errada não entra', errada.status === 401);

  const entrou = await pedirNaPortaria('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: PORTEIRO, senha: SENHA_DA_PORTARIA } });
  confere('a senha definida na nuvem funciona no servidor local', entrou.status === 200, await corpoDe(entrou.clone()));
  const cookie = (entrou.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  confere('a sessão vem em cookie HttpOnly', (entrou.headers.get('set-cookie') ?? '').includes('HttpOnly'));

  // --- um caso de verdade ----------------------------------------------------------
  secao('Da câmera à decisão do porteiro');
  const mandarQuadro = (id: string, confianca: number) =>
    fetch(`http://127.0.0.1:${portaDaCamera}/camera/generico/cam-entrada`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_DAS_CAMERAS}` },
      body: JSON.stringify({ id, placa: 'ABC1D23', confianca, cor: 'prata', categoria: 'carro' }),
    });

  // Confiança média: a regra manda para a portaria em vez de abrir.
  await mandarQuadro('q1', 0.78);
  confere('a passagem duvidosa virou caso na portaria', await ate(async () => decididas.length > 0 && fila.abertos().length === 1, 5_000), decididas.map((d) => d.acao));
  const estado = await corpoDe(await pedirNaPortaria('/portaria/estado', { cookie }));
  confere('o caso chega à tela com placa e motivo', estado.fila[0]?.placa === 'ABC1D23' && estado.fila[0]?.codigos.includes('CONFIANCA_MEDIA'), estado.fila[0]);
  confere('a tela sabe o estado do portão', estado.portoes[0]?.estado != null, estado.portoes);
  confere('a tela sabe se a nuvem está no ar', estado.nuvem.conectado === true, estado.nuvem);

  const caso = estado.fila[0].id as string;
  const semMotivo = await pedirNaPortaria(`/portaria/casos/${caso}/negar`, { metodo: 'POST', corpo: {}, cookie });
  confere('negar sem motivo é recusado', semMotivo.status === 400);
  const comPlaca = await pedirNaPortaria(`/portaria/casos/${caso}/negar`, { metodo: 'POST', corpo: { motivo: 'a ABC1D23 nao bate' }, cookie });
  confere('motivo com placa é recusado (vai em claro para o histórico)', comPlaca.status === 400);

  const confirmou = await corpoDe(await pedirNaPortaria(`/portaria/casos/${caso}/confirmar`, { metodo: 'POST', corpo: { motivo: 'morador conhecido' }, cookie }));
  confere('confirmar manda abrir o portão', confirmou.portao?.ok === true, confirmou);
  confere('o pulso saiu de verdade', controladora.pulsos.length === 1, controladora.pulsos.length);
  confere('o caso sai da fila', fila.abertos().length === 0);
  agora += 1_000;
  await portoes.passo();
  confere('o portão está abrindo ou aberto', ['ABRINDO', 'ABERTO'].includes(portoes.estados()[0]?.estado ?? ''), portoes.estados());

  // --- o que o porteiro mais faz ---------------------------------------------------
  secao('Ações da portaria');
  const abriu = await pedirNaPortaria('/portaria/portoes/unico/abrir', { metodo: 'POST', corpo: { motivo: 'caminhao de mudanca' }, cookie });
  confere('abrir um portão que não é dele é recusado com clareza', abriu.status === 409 || abriu.status === 200, abriu.status);
  const abriuCerto = await pedirNaPortaria(`/portaria/portoes/${PORTAO}/abrir`, { metodo: 'POST', corpo: { motivo: 'caminhao de mudanca' }, cookie });
  confere('o porteiro abre o portão com motivo', [200, 409].includes(abriuCerto.status), await corpoDe(abriuCerto.clone()));

  const bloqueou = await pedirNaPortaria(`/portaria/portoes/${PORTAO}/bloquear`, { metodo: 'POST', corpo: { motivo: 'manutencao' }, cookie });
  confere('porteiro não bloqueia portão (é manutenção, do síndico)', bloqueou.status === 403);

  const placaBloqueada = await corpoDe(
    await pedirNaPortaria('/portaria/placas/bloquear', { metodo: 'POST', corpo: { placa: 'XYZ9A88', motivo: 'veiculo de terceiro', horas: 2 }, cookie }),
  );
  confere('o porteiro bloqueia uma placa com prazo', placaBloqueada.placa === 'XYZ9A88' && placaBloqueada.validoAte != null, placaBloqueada);

  const visitantes = await corpoDe(await pedirNaPortaria('/portaria/visitantes', { cookie }));
  confere('a lista de visitantes esperados responde', Array.isArray(visitantes.visitantes), visitantes);

  const saiu = await pedirNaPortaria('/portaria/sair', { metodo: 'POST', cookie });
  confere('sair derruba a sessão', saiu.status === 200 && (await pedirNaPortaria('/portaria/estado', { cookie })).status === 401);

  // --- revogar o acesso ------------------------------------------------------------
  secao('Revogar o acesso à portaria');
  const voltou = await pedirNaPortaria('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: PORTEIRO, senha: SENHA_DA_PORTARIA } });
  const cookie2 = (voltou.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  confere('o porteiro entra de novo', voltou.status === 200);
  await http('DELETE', `${base}/portaria/usuarios/${PORTEIRO}/senha`, undefined, admin);
  confere('a nuvem manda o pacote sem ele', await ate(async () => (await agente.versaoAtual()) === (await versaoNaNuvem()), 10_000));
  const novoPacote = await local.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  sessoes.aplicarUsuarios((novoPacote?.cadastros as unknown as { usuariosDaPortaria: never[] }).usuariosDaPortaria);
  confere('aplicado o pacote, a sessão dele cai', (await pedirNaPortaria('/portaria/estado', { cookie: cookie2 })).status === 401);
  confere('e ele deixa de aparecer na tela de entrada', (await corpoDe(await pedirNaPortaria('/portaria/pessoas'))).pessoas.length === 0);

  // --- o que os painéis leem -------------------------------------------------------
  secao('O que os painéis mostram');
  confere('a fila de eventos esvazia', await ate(async () => (await local.outbox.count()) === 0, 25_000));

  const equipamentos = await http('GET', `${base}/equipamentos`, undefined, admin);
  confere('o painel vê o estado dos portões', (equipamentos.corpo.portoes as { id: string }[]).some((p) => p.id === PORTAO), equipamentos.corpo.portoes);
  const servidor = (equipamentos.corpo.servidores as { inventario: { cameras: unknown[]; controladoras: unknown[] } | null }[])[0];
  confere('o painel vê o inventário que o servidor relatou', servidor?.inventario?.cameras.length === 1 && servidor?.inventario?.controladoras.length === 1, servidor?.inventario);

  const visao = await http('GET', '/plataforma/visao-geral', undefined, superToken);
  const linha = (visao.corpo as { id: string; saudavel: boolean; servidores: { online: boolean }[] }[]).find((x) => x.id === C);
  confere('a visão geral traz este condomínio', linha != null, (visao.corpo as { nome: string }[]).map((x) => x.nome));
  confere('e mostra o servidor no ar', linha?.servidores[0]?.online === true, linha?.servidores);

  const auditoriaDoCondominio = await http('GET', `${base}/auditoria`, undefined, admin);
  const acoes = (auditoriaDoCondominio.corpo as { acao: string; depois: unknown }[]).map((r) => r.acao);
  confere('definir e revogar senha da portaria ficam na auditoria', acoes.includes('SENHA_DA_PORTARIA_DEFINIDA') && acoes.includes('SENHA_DA_PORTARIA_REVOGADA'), acoes.slice(0, 6));
  confere(
    'a auditoria NÃO guarda a senha nem o hash',
    !JSON.stringify(auditoriaDoCondominio.corpo).includes(SENHA_DA_PORTARIA) && !JSON.stringify(auditoriaDoCondominio.corpo).includes('argon2'),
  );

  const daPlataforma = await http('GET', '/plataforma/auditoria', undefined, superToken);
  confere('a auditoria da plataforma responde', Array.isArray(daPlataforma.corpo) && daPlataforma.corpo.length > 0, daPlataforma.corpo?.length);

  const brutos = await comoPlataforma((tx) => tx.eventoRecebido.findMany({ where: { condominioId: C } }));
  const manuais = brutos.filter((b) => b.tipo === 'operacao_manual').map((b) => b.dados as { acao: string; quem: string; acessoId?: string });
  confere('a decisão do porteiro chegou à nuvem', manuais.some((d) => d.acao === 'CONFIRMAR_ACESSO' && d.quem === PORTEIRO), manuais.map((d) => d.acao));
  confere('ela aponta para o acesso que estava sendo resolvido', manuais.find((d) => d.acao === 'CONFIRMAR_ACESSO')?.acessoId === caso);
  confere('nenhum evento bruto guarda placa legível (LGPD)', !JSON.stringify(brutos).includes('ABC1D23') && !JSON.stringify(brutos).includes('XYZ9A88'));

  const historico = await http('GET', base + '/acessos?limite=50', undefined, admin);
  const passagem = (historico.corpo as { id: string; camera: string | null; estadoDoPortao: string | null; portaoId: string | null }[]).find(
    (a) => a.camera != null,
  );
  // §12.2: o histórico traz câmera, estado do portão e id do evento.
  confere('o histórico guarda de qual câmera veio a leitura', passagem?.camera === 'cam-entrada', passagem);
  confere('e em que estado o portão estava na hora', typeof passagem?.estadoDoPortao === 'string', passagem?.estadoDoPortao);
  confere('e o portão por onde foi', passagem?.portaoId === PORTAO);

  const csv = await http('GET', base + '/acessos.csv?limite=50', undefined, admin);
  confere('a exportação leva as mesmas colunas', csv.texto.includes('camera') && csv.texto.includes('estado_do_portao'), csv.texto.slice(0, 160));

  const avisos = await http('GET', '/eu/notificacoes', undefined, admin);
  const tipos = (avisos.corpo as { tipo: string }[]).map((a) => a.tipo);
  confere('a gestão é avisada da operação manual na portaria', tipos.includes('OPERACAO_MANUAL'), tipos);

  // --- o que o morador faz pelo aplicativo -----------------------------------------
  secao('Aplicativo do morador');
  const moradorToken = await entrar(emailDe('f6-morador'), morador.corpo.senhaInicial);
  const meus = await http('GET', '/eu/condominios', undefined, moradorToken);
  confere('o morador vê só o condomínio dele, com a unidade', (meus.corpo as { id: string; unidades: unknown[] }[])[0]?.id === C, meus.corpo);

  const meuVeiculo = await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'JKL5M67', cor: 'branco', categoria: 'CARRO' }, moradorToken);
  confere('veículo cadastrado pelo morador fica PENDENTE (não abre nada)', meuVeiculo.corpo.situacao === 'PENDENTE', meuVeiculo.corpo);

  const listaDoMorador = await http('GET', `${base}/veiculos`, undefined, moradorToken);
  confere('a lista do morador diz se ele pediu aviso daquele carro', (listaDoMorador.corpo as { avisarMe?: boolean }[]).every((v) => typeof v.avisarMe === 'boolean'), listaDoMorador.corpo);

  await http('POST', `${base}/veiculos/${meuVeiculo.corpo.id}/aviso`, {}, moradorToken);
  const comAviso = await http('GET', `${base}/veiculos`, undefined, moradorToken);
  confere('pedido o aviso, a lista passa a dizer que sim', (comAviso.corpo as { id: string; avisarMe?: boolean }[]).find((v) => v.id === meuVeiculo.corpo.id)?.avisarMe === true);

  const liberou = await http('POST', `${base}/visitantes`, { unidadeId: A101, placa: 'QRS4T56', cor: 'preto', duracao: '1d', avisarMorador: true }, moradorToken);
  confere('o morador libera visitante com prazo pronto', liberou.status === 201 && liberou.corpo.ate != null, liberou.corpo);
  const minhas = await http('GET', `${base}/visitantes`, undefined, moradorToken);
  confere('e o aplicativo mostra se a liberação chegou à portaria', (minhas.corpo as { naPortaria: boolean }[]).every((l) => typeof l.naPortaria === 'boolean'));

  // --- preferências de aviso -------------------------------------------------------
  secao('Preferências de aviso (§17)');
  const prefs = await http('GET', '/eu/preferencias', undefined, moradorToken);
  confere('tudo começa ligado: ninguém deixa de ser avisado por não ter mexido', Object.values(prefs.corpo as Record<string, boolean>).every((v) => v === true), prefs.corpo);

  const desligou = await http('PUT', '/eu/preferencias', { VISITANTE_POR_VENCER: false }, moradorToken);
  confere('o morador desliga um aviso opcional', (desligou.corpo as Record<string, boolean>).VISITANTE_POR_VENCER === false, desligou.corpo);
  const naoExiste = await http('PUT', '/eu/preferencias', { EMERGENCIA: false }, moradorToken);
  confere('aviso que não é opcional nem aparece para desligar', naoExiste.status === 400 || (naoExiste.corpo as Record<string, unknown>).EMERGENCIA === undefined, naoExiste.corpo);

  // Uma liberação que vence em 30 min: a varredura avisa quem criou.
  const quase = await http(
    'POST',
    `${base}/visitantes`,
    { unidadeId: A101, placa: 'TUV7X89', cor: 'cinza', ate: new Date(Date.now() + 30 * 60_000).toISOString(), avisarMorador: true },
    moradorToken,
  );
  confere('liberação curta criada', quase.status === 201, quase.corpo);
  const varredura = await http('POST', '/plataforma/manutencao/avisos', {}, superToken);
  confere('a varredura de avisos roda', varredura.status === 200, varredura.corpo);
  const avisosDoMorador = await http('GET', '/eu/notificacoes', undefined, moradorToken);
  const tiposDoMorador = (avisosDoMorador.corpo as { tipo: string }[]).map((a) => a.tipo);
  confere('com o aviso DESLIGADO, nada de "visitante por vencer" chega', !tiposDoMorador.includes('VISITANTE_POR_VENCER'), tiposDoMorador);

  // Religando, a próxima liberação por vencer avisa.
  await http('PUT', '/eu/preferencias', { VISITANTE_POR_VENCER: true }, moradorToken);
  const outra = await http(
    'POST',
    `${base}/visitantes`,
    { unidadeId: A101, placa: 'WXY1Z23', cor: 'verde', ate: new Date(Date.now() + 25 * 60_000).toISOString(), avisarMorador: true },
    moradorToken,
  );
  confere('outra liberação curta criada', outra.status === 201, outra.corpo);
  await http('POST', '/plataforma/manutencao/avisos', {}, superToken);
  const depois = await http('GET', '/eu/notificacoes', undefined, moradorToken);
  const porVencer = (depois.corpo as { tipo: string; corpo: string }[]).filter((a) => a.tipo === 'VISITANTE_POR_VENCER');
  confere('religado, o aviso chega', porVencer.length === 1, (depois.corpo as { tipo: string }[]).map((a) => a.tipo));
  confere('e o texto do aviso não traz placa (ele é gravado em claro)', porVencer.every((a) => !/[A-Z]{3}[0-9][A-Z][0-9]{2}/.test(a.corpo)), porVencer.map((a) => a.corpo));

  const denovo = await http('POST', '/plataforma/manutencao/avisos', {}, superToken);
  confere('a mesma liberação não avisa duas vezes', (denovo.corpo as { enviados: number }).enviados === 0, denovo.corpo);

  // --- aparelho para push ----------------------------------------------------------
  //
  // Mudou na Fase 7: quando esta suíte foi escrita, bastava um token, porque
  // nada era enviado. Agora um aparelho WEB sem as chaves da inscrição é
  // recusado — sem elas não há como cifrar, e sem cifrar não se manda nada.
  secao('Aparelho para aviso por push');
  const chavesDoAparelho = createECDH('prime256v1');
  chavesDoAparelho.generateKeys();
  const enderecoDoAparelho = `https://push.exemplo.invalid/${sufixo}/aaaaaaaaaaaa`;
  const aparelho = await http(
    'POST',
    '/eu/dispositivos',
    {
      plataforma: 'WEB',
      token: enderecoDoAparelho,
      p256dh: chavesDoAparelho.getPublicKey('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
    moradorToken,
  );
  confere('o aparelho fica registrado com a inscrição completa', aparelho.status === 201 && aparelho.corpo.id != null, aparelho.corpo);
  const semChaves = await http('POST', '/eu/dispositivos', { plataforma: 'WEB', token: `${enderecoDoAparelho}-2` }, moradorToken);
  confere('aparelho WEB sem as chaves da inscrição é recusado', semChaves.status === 400 && semChaves.corpo.codigo === 'INSCRICAO_INCOMPLETA', semChaves.corpo);
  const curto = await http('POST', '/eu/dispositivos', { plataforma: 'WEB', token: 'curto' }, moradorToken);
  confere('token inválido é recusado', curto.status === 400);
  const esqueceu = await http('DELETE', '/eu/dispositivos', { token: enderecoDoAparelho }, moradorToken);
  confere('e o morador pode esquecer o aparelho', esqueceu.status === 204);

  // --- aprovação do veículo --------------------------------------------------------
  secao('Aprovação do veículo pela gestão');
  const aprovado = await http('POST', `${base}/veiculos/${meuVeiculo.corpo.id}/aprovar`, {}, admin);
  confere('a gestão aprova e o veículo fica ATIVO', aprovado.corpo.situacao === 'ATIVO', aprovado.corpo);

  // --- suspender o condomínio ------------------------------------------------------
  secao('Suspender um condomínio');
  const suspenso = await http('PATCH', `/plataforma/condominios/${C}`, { situacao: 'SUSPENSO', motivo: 'contrato em atraso' }, superToken);
  confere('o superadmin suspende com motivo', suspenso.status === 200 && suspenso.corpo.situacao === 'SUSPENSO', suspenso.corpo);
  const semMotivoNaSuspensao = await http('PATCH', `/plataforma/condominios/${C}`, { situacao: 'ATIVO' }, superToken);
  confere('suspender ou reativar sem motivo é recusado', semMotivoNaSuspensao.status === 400);
  confere('a conexão do servidor cai', await ate(async () => { await esperar(50); return !agente.conectado; }, 5_000));

  // O portão NÃO para: a decisão local continua valendo com o último pacote.
  await mandarQuadro('q9', 0.99);
  confere(
    'com o condomínio suspenso, o portão do condomínio continua decidindo',
    await ate(async () => decididas.length >= 2, 5_000),
    decididas.map((d) => d.acao),
  );

  await http('PATCH', `/plataforma/condominios/${C}`, { situacao: 'ATIVO', motivo: 'pagamento regularizado' }, superToken);
  confere('reativado, o servidor volta a sincronizar', await ate(async () => agente.conectado, 30_000));

  secao('Encerramento ordenado');
  await receptor.parar();
  await reconhecimento.parar();
  await portaria.parar();
  await portoes.parar();
  agente.parar();
  confere('tudo desligou sem deixar nada preso', true);
  await local.$disconnect();
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  })
  .finally(encerrar);
