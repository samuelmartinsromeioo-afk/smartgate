/**
 * As chamadas que este app faz. Uma função por rota da API, e nada além do que
 * as telas precisam.
 *
 * Nenhuma rota nova foi criada na API para este aplicativo: tudo abaixo já
 * existia para o painel e para o app web do morador (docs/29-api.md).
 */
import type {
  Aviso,
  CodigoDeEntrada,
  CondominioPeloCodigo,
  Emergencia,
  Eu,
  Login,
  Morador,
  MeuCondominio,
  Painel,
  Passagem,
  PedidoDeCadastro,
  Posso,
  Unidade,
  Veiculo,
  Visitante,
} from '../tipos/smartgate';
import type { Cliente } from './cliente';

export function rotas(c: Cliente) {
  const doCondominio = (id: string) => `/condominios/${id}`;

  return {
    // --- entrar ---------------------------------------------------------
    entrar: (email: string, senha: string) =>
      c.pedir<Login>('/auth/entrar', { metodo: 'POST', corpo: { email, senha }, publico: true }),

    confirmarCodigo: (desafio: string, codigo: string) =>
      c.pedir<Login>('/auth/mfa', { metodo: 'POST', corpo: { desafio, codigo }, publico: true }),

    /** Primeiro acesso: devolve o segredo e a URL otpauth:// do autenticador. */
    comecarSegundaEtapa: (desafio: string) =>
      c.pedir<{ segredo: string; url: string }>('/auth/mfa/configurar', { metodo: 'POST', corpo: { desafio }, publico: true }),

    /** Devolve os códigos de recuperação UMA VEZ. Não há segunda chance. */
    ligarSegundaEtapa: (desafio: string, codigo: string) =>
      c.pedir<{ etapa: 'PRONTO'; acesso: string; renovacao: string; codigosDeRecuperacao: string[] }>('/auth/mfa/ativar', {
        metodo: 'POST',
        corpo: { desafio, codigo },
        publico: true,
      }),

    sair: () => c.pedir<void>('/auth/sair', { metodo: 'POST' }),

    // --- criar conta (rotas públicas) -----------------------------------
    criarConta: (nome: string, email: string, senha: string) =>
      c.pedir<void>('/auth/criar-conta', { metodo: 'POST', corpo: { nome, email, senha, aceitouOsTermos: true }, publico: true }),

    confirmarEmail: (email: string, codigo: string) =>
      c.pedir<void>('/auth/confirmar-email', { metodo: 'POST', corpo: { email, codigo }, publico: true }),

    reenviarCodigo: (email: string) =>
      c.pedir<void>('/auth/reenviar-codigo', { metodo: 'POST', corpo: { email }, publico: true }),

    // --- entrar no condomínio -------------------------------------------
    /** POST, e não GET: o código é segredo e em GET iria para o log e o histórico. */
    condominioPeloCodigo: (codigo: string) =>
      c.pedir<CondominioPeloCodigo>('/condominios/por-codigo', { metodo: 'POST', corpo: { codigo } }),

    pedirParaEntrar: (condominioId: string, unidadeId: string, tipo: 'TITULAR' | 'DEPENDENTE') =>
      c.pedir<PedidoDeCadastro>(`/condominios/${condominioId}/pedidos`, { metodo: 'POST', corpo: { unidadeId, tipo } }),

    meusPedidos: () => c.pedir<PedidoDeCadastro[]>('/eu/pedidos'),

    // --- quem sou eu ----------------------------------------------------
    eu: () => c.pedir<Eu>('/auth/eu'),
    meusCondominios: () => c.pedir<MeuCondominio[]>('/eu/condominios'),

    // --- início ---------------------------------------------------------
    painel: (condominioId: string) => c.pedir<Painel>(`${doCondominio(condominioId)}/painel`),

    /**
     * As unidades, para traduzir `unidadeId` em "Bloco C, apartamento 101": o
     * veículo e a liberação de visitante só trazem o identificador.
     */
    unidades: (condominioId: string) => c.pedir<Unidade[]>(`${doCondominio(condominioId)}/unidades`),

    /** O que esta pessoa pode fazer: é o que evita oferecer botão que dá erro. */
    posso: (condominioId: string) => c.pedir<Posso>(`${doCondominio(condominioId)}/posso`),

    // --- pedidos de cadastro, lado do síndico ---------------------------
    pedidos: (condominioId: string, situacao: 'PENDENTE' | 'APROVADO' | 'RECUSADO' | 'TODOS' = 'PENDENTE') =>
      c.pedir<PedidoDeCadastro[]>(`${doCondominio(condominioId)}/pedidos?situacao=${situacao}`),

    aprovarPedido: (condominioId: string, pedidoId: string, unidadeId?: string) =>
      c.pedir<PedidoDeCadastro>(`${doCondominio(condominioId)}/pedidos/${pedidoId}/aprovar`, {
        metodo: 'POST',
        corpo: unidadeId != null ? { unidadeId } : {},
      }),

    recusarPedido: (condominioId: string, pedidoId: string, motivo: string) =>
      c.pedir<PedidoDeCadastro>(`${doCondominio(condominioId)}/pedidos/${pedidoId}/recusar`, { metodo: 'POST', corpo: { motivo } }),

    moradores: (condominioId: string) => c.pedir<Morador[]>(`${doCondominio(condominioId)}/moradores`),

    desligarMorador: (condominioId: string, moradorId: string) =>
      c.pedir<Morador>(`${doCondominio(condominioId)}/moradores/${moradorId}`, { metodo: 'PATCH', corpo: { situacao: 'INATIVO' } }),

    // --- o código do condomínio -----------------------------------------
    codigoDeEntrada: (condominioId: string) => c.pedir<CodigoDeEntrada>(`${doCondominio(condominioId)}/codigo-de-entrada`),

    girarCodigo: (condominioId: string) =>
      c.pedir<{ codigo: string }>(`${doCondominio(condominioId)}/codigo-de-entrada`, { metodo: 'POST', corpo: {} }),

    abrirPedidos: (condominioId: string, pedidosAbertos: boolean) =>
      c.pedir<{ pedidosAbertos: boolean }>(`${doCondominio(condominioId)}/codigo-de-entrada/abertura`, {
        metodo: 'POST',
        corpo: { pedidosAbertos },
      }),

    // --- carros e visitantes do morador ---------------------------------
    meusVeiculos: (condominioId: string, unidadeId: string) =>
      c.pedir<Veiculo[]>(`${doCondominio(condominioId)}/veiculos?unidadeId=${unidadeId}`),

    cadastrarVeiculo: (condominioId: string, unidadeId: string, placa: string, cor: string, modelo?: string) =>
      c.pedir<Veiculo>(`${doCondominio(condominioId)}/veiculos`, {
        metodo: 'POST',
        corpo: { unidadeId, placa, cor, ...(modelo != null && modelo !== '' ? { modelo } : {}) },
      }),

    liberarVisitante: (condominioId: string, unidadeId: string, placa: string, cor: string, duracao: string) =>
      c.pedir<Visitante>(`${doCondominio(condominioId)}/visitantes`, {
        metodo: 'POST',
        corpo: { unidadeId, placa, cor, duracao },
      }),

    // --- carros ---------------------------------------------------------
    carrosEsperando: (condominioId: string) =>
      c.pedir<Veiculo[]>(`${doCondominio(condominioId)}/veiculos?situacao=PENDENTE`),

    aprovarCarro: (condominioId: string, veiculoId: string) =>
      c.pedir<Veiculo>(`${doCondominio(condominioId)}/veiculos/${veiculoId}/aprovar`, { metodo: 'POST' }),

    /**
     * "Recusar" é REMOVER: o pedido sai da fila e a placa fica livre para ser
     * cadastrada de novo, por outra unidade inclusive. Desativar deixaria o
     * carro pendurado num estado que a pessoa não entenderia na lista.
     */
    recusarCarro: (condominioId: string, veiculoId: string) =>
      c.pedir<Veiculo>(`${doCondominio(condominioId)}/veiculos/${veiculoId}/remover`, { metodo: 'POST' }),

    // --- visitantes -----------------------------------------------------
    visitantesAgora: (condominioId: string) =>
      c.pedir<Visitante[]>(`${doCondominio(condominioId)}/visitantes?periodo=vigentes`),

    cancelarVisitante: (condominioId: string, liberacaoId: string) =>
      c.pedir<void>(`${doCondominio(condominioId)}/visitantes/${liberacaoId}/cancelar`, { metodo: 'POST' }),

    // --- histórico ------------------------------------------------------
    passagens: (condominioId: string, limite = 60) =>
      c.pedir<Passagem[]>(`${doCondominio(condominioId)}/acessos?limite=${limite}`),

    // --- emergência -----------------------------------------------------
    emergencias: (condominioId: string) => c.pedir<Emergencia[]>(`${doCondominio(condominioId)}/emergencias`),

    acionarEmergencia: (condominioId: string, tipo: Emergencia['tipo']) =>
      c.pedir<Emergencia>(`${doCondominio(condominioId)}/emergencias`, { metodo: 'POST', corpo: { tipo } }),

    encerrarEmergencia: (condominioId: string, id: string) =>
      c.pedir<void>(`${doCondominio(condominioId)}/emergencias/${id}/encerrar`, { metodo: 'POST' }),

    // --- avisos ---------------------------------------------------------
    avisos: () => c.pedir<Aviso[]>('/eu/notificacoes'),
    marcarAvisoLido: (id: string) => c.pedir<void>(`/eu/notificacoes/${id}/lida`, { metodo: 'POST' }),
  };
}

export type Rotas = ReturnType<typeof rotas>;
