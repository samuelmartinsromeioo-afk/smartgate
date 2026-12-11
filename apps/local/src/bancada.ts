/**
 * Teste de bancada do portão, sem bancada.
 *
 * O prompt mestre exige validar a automação na bancada antes de ir para o
 * local (§20, Fase 5). A parte física disso ninguém faz por software — mas o
 * ROTEIRO dá: aqui está a sequência de casos que o portão tem que passar,
 * rodada contra um portão simulado com relógio simulado, de ponta a ponta
 * (máquina de estados, driver, verificações locais, eventos).
 *
 * O mesmo roteiro serve nos dois mundos:
 *   - no CI, contra o `PortaoSimulado`, e é isto que prova a lógica;
 *   - na bancada de verdade, apontando para a controladora comprada
 *     (`simular-portao --real`), e aí o que se compara é o relatório: o
 *     equipamento tem que produzir os mesmos estados nas mesmas horas.
 *
 * Relógio simulado de propósito: um teste que espera 2 minutos para conferir
 * "portão aberto demais" ninguém roda.
 */

import { ControladoraSimulada, type DriverDeControladora, PortaoSimulado } from '@sg/drivers';
import { type EstadoDoPortao, PORTAO_PADRAO } from '@sg/portao';

import { Portoes, type RegistradorDeEventos } from './portao.js';

export type AcaoDaBancada =
  | { readonly tipo: 'pedir'; readonly origem: 'DECISAO' | 'PORTARIA' | 'MANUAL' | 'EMERGENCIA'; readonly quem?: string }
  | { readonly tipo: 'sinal'; readonly sinal: 'laco' | 'fotocelula' | 'borda' | 'falha' | 'emergencia' | 'manual' | 'mudo'; readonly valor: boolean }
  | { readonly tipo: 'capturar' }
  | { readonly tipo: 'bloquear'; readonly quem: string; readonly motivo: string }
  | { readonly tipo: 'liberar'; readonly quem: string }
  | { readonly tipo: 'limpar-falha'; readonly quem: string; readonly motivo: string }
  | { readonly tipo: 'esperar' };

export interface PassoDaBancada {
  /** Milissegundos desde o início do roteiro. */
  readonly em: number;
  readonly titulo: string;
  readonly acao: AcaoDaBancada;
  /** Estado esperado depois do passo. Vazio = não se afirma nada. */
  readonly espera?: EstadoDoPortao;
  /** Código de ocorrência que este passo tem que produzir. */
  readonly esperaOcorrencia?: string;
}

export interface RoteiroDaBancada {
  readonly nome: string;
  readonly descricao: string;
  readonly tempoDeCursoMs: number;
  readonly tempoAbertoMs: number;
  readonly comSensorDePosicao: boolean;
  readonly passos: readonly PassoDaBancada[];
}

export interface LinhaDoRelatorio {
  readonly em: number;
  readonly titulo: string;
  readonly estado: EstadoDoPortao;
  readonly esperado: EstadoDoPortao | null;
  readonly ocorrencias: readonly string[];
  readonly ok: boolean;
  readonly observacao: string | null;
}

export interface RelatorioDaBancada {
  readonly roteiro: string;
  readonly linhas: readonly LinhaDoRelatorio[];
  readonly pulsos: number;
  readonly eventos: readonly { tipo: string; codigo: string }[];
  readonly falhas: number;
}

/**
 * O roteiro padrão. Cada passo é um caso de campo, e a ordem importa: o
 * portão tem que atravessar a sequência inteira sem travar e sem abrir quando
 * não devia.
 */
export const ROTEIRO_PADRAO: RoteiroDaBancada = {
  nome: 'bancada-padrao',
  descricao: 'Passagem normal, obstrução, insistência, falha da central, operação manual, emergência e bloqueio.',
  tempoDeCursoMs: 4_000,
  tempoAbertoMs: 10_000,
  comSensorDePosicao: true,
  passos: [
    // Passagem normal. Curso de 4 s, 10 s aberto: o portão abre em 5,2 s,
    // começa a fechar em 15,2 s e está fechado em 19,2 s.
    { em: 0, titulo: 'portão parado e fechado', acao: { tipo: 'esperar' }, espera: 'FECHADO' },
    { em: 500, titulo: 'veículo chega ao laço', acao: { tipo: 'sinal', sinal: 'laco', valor: true } },
    { em: 600, titulo: 'primeiro quadro da câmera', acao: { tipo: 'capturar' }, espera: 'VEICULO_DETECTADO' },
    { em: 800, titulo: 'mais quadros: lendo a placa', acao: { tipo: 'capturar' }, espera: 'PLACA_EM_PROCESSAMENTO' },
    { em: 1_200, titulo: 'morador autorizado: pedido de abertura', acao: { tipo: 'pedir', origem: 'DECISAO' }, espera: 'COMANDO_ENVIADO', esperaOcorrencia: 'COMANDO_ACEITO' },
    { em: 1_800, titulo: 'a central começou a abrir', acao: { tipo: 'esperar' }, espera: 'ABRINDO' },
    { em: 6_000, titulo: 'portão aberto', acao: { tipo: 'esperar' }, espera: 'ABERTO' },
    { em: 7_000, titulo: 'veículo passou e saiu do laço', acao: { tipo: 'sinal', sinal: 'laco', valor: false }, espera: 'ABERTO' },
    { em: 16_000, titulo: 'a central fecha sozinha', acao: { tipo: 'esperar' }, espera: 'FECHANDO' },
    { em: 20_000, titulo: 'portão fechado de novo', acao: { tipo: 'esperar' }, espera: 'FECHADO' },

    // Condição física impeditiva: fotocélula e borda.
    { em: 21_000, titulo: 'alguém no vão do portão', acao: { tipo: 'sinal', sinal: 'fotocelula', valor: true }, esperaOcorrencia: 'OBSTRUCAO_NO_PORTAO' },
    { em: 21_500, titulo: 'pedido com o vão ocupado é recusado', acao: { tipo: 'pedir', origem: 'DECISAO' }, espera: 'FECHADO', esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 22_000, titulo: 'vão liberado', acao: { tipo: 'sinal', sinal: 'fotocelula', valor: false }, espera: 'FECHADO' },
    { em: 23_000, titulo: 'borda de segurança acionada', acao: { tipo: 'sinal', sinal: 'borda', valor: true }, esperaOcorrencia: 'BORDA_ACIONADA' },
    { em: 23_500, titulo: 'com a borda acionada, não comanda', acao: { tipo: 'pedir', origem: 'PORTARIA', quem: 'porteiro-1' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 24_000, titulo: 'borda normalizada', acao: { tipo: 'sinal', sinal: 'borda', valor: false }, espera: 'FECHADO' },

    // Abertura pela portaria e proteção contra insistência.
    { em: 25_000, titulo: 'abertura pela portaria', acao: { tipo: 'pedir', origem: 'PORTARIA', quem: 'porteiro-1' }, esperaOcorrencia: 'COMANDO_ACEITO' },
    { em: 25_200, titulo: 'segundo pedido logo depois é recusado', acao: { tipo: 'pedir', origem: 'PORTARIA', quem: 'porteiro-1' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 29_500, titulo: 'aberto pela portaria', acao: { tipo: 'esperar' }, espera: 'ABERTO' },
    { em: 40_000, titulo: 'fechou sozinho', acao: { tipo: 'esperar' }, espera: 'FECHANDO' },
    { em: 44_000, titulo: 'fechado', acao: { tipo: 'esperar' }, espera: 'FECHADO' },

    // Falha da central.
    { em: 45_000, titulo: 'central sinaliza falha', acao: { tipo: 'sinal', sinal: 'falha', valor: true }, espera: 'FALHA', esperaOcorrencia: 'CENTRAL_EM_FALHA' },
    { em: 45_500, titulo: 'em falha, nada é comandado', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 46_000, titulo: 'central normalizou', acao: { tipo: 'sinal', sinal: 'falha', valor: false }, espera: 'FECHADO', esperaOcorrencia: 'CENTRAL_NORMALIZOU' },

    // Operação manual: o software sai da frente.
    { em: 47_000, titulo: 'portão operado à mão', acao: { tipo: 'sinal', sinal: 'manual', valor: true }, espera: 'MANUAL', esperaOcorrencia: 'OPERACAO_MANUAL' },
    { em: 47_500, titulo: 'durante a operação manual, o software não entra', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 48_000, titulo: 'fim da operação manual', acao: { tipo: 'sinal', sinal: 'manual', valor: false }, espera: 'FECHADO' },

    // Bloqueio de portão, e emergência passando por cima dele.
    { em: 49_000, titulo: 'síndico bloqueia o portão', acao: { tipo: 'bloquear', quem: 'sindico-1', motivo: 'pintura do trilho' }, espera: 'BLOQUEADO', esperaOcorrencia: 'PORTAO_BLOQUEADO' },
    { em: 49_500, titulo: 'bloqueado, a decisão não abre', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 50_000, titulo: 'emergência passa mesmo bloqueado', acao: { tipo: 'pedir', origem: 'EMERGENCIA', quem: 'porteiro-1' }, esperaOcorrencia: 'COMANDO_ACEITO' },
    { em: 51_000, titulo: 'síndico libera o portão', acao: { tipo: 'liberar', quem: 'sindico-1' }, esperaOcorrencia: 'PORTAO_LIBERADO' },
    { em: 55_000, titulo: 'aberto pela emergência', acao: { tipo: 'esperar' }, espera: 'ABERTO' },
    { em: 65_000, titulo: 'fechando', acao: { tipo: 'esperar' }, espera: 'FECHANDO' },
    { em: 69_000, titulo: 'fechado', acao: { tipo: 'esperar' }, espera: 'FECHADO' },

    // Dispositivo de emergência do portão: quem manda é ele.
    { em: 70_000, titulo: 'dispositivo de emergência acionado', acao: { tipo: 'sinal', sinal: 'emergencia', valor: true }, espera: 'EMERGENCIA', esperaOcorrencia: 'EMERGENCIA_ACIONADA' },
    { em: 70_500, titulo: 'em emergência, o software não comanda', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
    { em: 71_000, titulo: 'emergência encerrada', acao: { tipo: 'sinal', sinal: 'emergencia', valor: false }, espera: 'FECHADO', esperaOcorrencia: 'EMERGENCIA_ENCERRADA' },

    // Controladora que para de responder.
    { em: 72_000, titulo: 'controladora muda', acao: { tipo: 'sinal', sinal: 'mudo', valor: true } },
    { em: 73_000, titulo: 'o pulso não sai e fica registrado', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'PULSO_FALHOU' },
    { em: 74_000, titulo: 'controladora voltou', acao: { tipo: 'sinal', sinal: 'mudo', valor: false } },
    { em: 75_000, titulo: 'portão operando de novo', acao: { tipo: 'esperar' }, espera: 'FECHADO' },
  ],
};

/** Guarda os eventos em memória, em vez de gravar no banco. */
class RegistradorDeMentira implements RegistradorDeEventos {
  readonly eventos: { tipo: string; codigo: string; dados: Record<string, unknown> }[] = [];
  private n = 0;

  async registrarEvento(tipo: string, dados: Record<string, unknown>): Promise<string> {
    this.eventos.push({ tipo, codigo: String(dados.codigo ?? dados.situacao ?? dados.acao ?? ''), dados });
    this.n += 1;
    await Promise.resolve();
    return `evento-${this.n}`;
  }
}

/**
 * Roda o roteiro. `driver` é opcional: sem ele, usa o portão simulado; com
 * ele, é a bancada de verdade (e aí os sinais só podem ser observados, não
 * forçados — o relatório mostra o que o equipamento fez).
 */
export async function rodarBancada(
  roteiro: RoteiroDaBancada = ROTEIRO_PADRAO,
  driverReal?: { driver: DriverDeControladora; endereco: string; saida: number; segredo?: string | null },
): Promise<RelatorioDaBancada> {
  let agora = 0;
  const inicio = Date.now();
  const simulado = new PortaoSimulado({
    tempoDeCursoMs: roteiro.tempoDeCursoMs,
    tempoAbertoMs: roteiro.tempoAbertoMs,
    comSensorDePosicao: roteiro.comSensorDePosicao,
    agora: () => inicio + agora,
  });
  const simulada = new ControladoraSimulada(new Map([[1, simulado]]));
  const registrador = new RegistradorDeMentira();
  // Todas as ocorrências, inclusive as que não viram evento na nuvem.
  const ocorridas: string[] = [];
  const portoes = new Portoes(registrador, {
    log: () => undefined,
    agora: () => new Date(inicio + agora),
    aoOcorrer: (oc) => ocorridas.push(oc.codigo),
  });
  portoes.ligar({
    portaoId: null,
    nome: roteiro.nome,
    driver: driverReal?.driver ?? simulada,
    contexto: driverReal
      ? { endereco: driverReal.endereco, saida: driverReal.saida, segredo: driverReal.segredo ?? null }
      : { endereco: 'simulada', saida: 1 },
    configuracao: { ...PORTAO_PADRAO, prazoDaConfirmacaoMs: 2_000, tempoMaximoDeTransitoMs: 15_000, tempoMaximoAbertoMs: 60_000 },
  });

  const linhas: LinhaDoRelatorio[] = [];
  for (const passo of roteiro.passos) {
    agora = passo.em;
    const antes = ocorridas.length;
    let observacao: string | null = null;

    switch (passo.acao.tipo) {
      case 'sinal': {
        const { sinal, valor } = passo.acao;
        if (driverReal != null) {
          observacao = 'na bancada de verdade este sinal é provocado à mão no equipamento';
        } else if (sinal === 'fotocelula') simulado.fotocelulaInterrompida = valor;
        else simulado[sinal] = valor;
        break;
      }
      case 'capturar':
        portoes.informarCaptura(null);
        break;
      case 'pedir': {
        const extras = passo.acao.quem != null ? { quem: passo.acao.quem } : {};
        const v = await portoes.abrir(null, passo.acao.origem, extras);
        if (!v.aceito) observacao = v.codigo;
        break;
      }
      case 'bloquear':
        await portoes.bloquear(null, passo.acao.quem, passo.acao.motivo);
        break;
      case 'liberar':
        await portoes.liberar(null, passo.acao.quem);
        break;
      case 'limpar-falha':
        await portoes.limparFalha(null, passo.acao.quem, passo.acao.motivo);
        break;
      case 'esperar':
        break;
    }
    // Uma volta do laço de produção: lê as entradas e corre os prazos.
    await portoes.passo();

    const estado = portoes.estados()[0]?.estado ?? 'DESCONHECIDO';
    const ocorrencias = ocorridas.slice(antes);
    const estadoOk = passo.espera == null || passo.espera === estado;
    const ocorrenciaOk = passo.esperaOcorrencia == null || ocorrencias.includes(passo.esperaOcorrencia);
    linhas.push({
      em: passo.em,
      titulo: passo.titulo,
      estado,
      esperado: passo.espera ?? null,
      ocorrencias,
      ok: estadoOk && ocorrenciaOk,
      observacao:
        observacao ??
        (ocorrenciaOk ? null : `esperava a ocorrência ${passo.esperaOcorrencia ?? ''} e ela não veio`),
    });
  }
  await portoes.parar();
  return {
    roteiro: roteiro.nome,
    linhas,
    pulsos: driverReal ? -1 : simulada.pulsos.length,
    eventos: registrador.eventos.map((e) => ({ tipo: e.tipo, codigo: e.codigo })),
    falhas: linhas.filter((l) => !l.ok).length,
  };
}

/** Relatório em texto, do jeito que vai para o instalador. */
export function imprimirBancada(r: RelatorioDaBancada): string {
  const linhas = [`Bancada: ${r.roteiro}`, ''];
  for (const l of r.linhas) {
    const marca = l.ok ? 'ok  ' : 'FALHA';
    const segundos = (l.em / 1000).toFixed(1).padStart(6);
    const esperado = l.esperado != null && l.esperado !== l.estado ? ` (esperava ${l.esperado})` : '';
    linhas.push(`${marca} ${segundos}s  ${l.estado.padEnd(23)} ${l.titulo}${esperado}`);
    if (l.ocorrencias.length > 0) linhas.push(`${' '.repeat(13)}→ ${l.ocorrencias.join(', ')}`);
    if (l.observacao != null) linhas.push(`${' '.repeat(13)}· ${l.observacao}`);
  }
  linhas.push('', `${r.linhas.length} passo(s), ${r.falhas} falha(s), ${r.pulsos < 0 ? 'pulsos no equipamento real' : `${r.pulsos} pulso(s)`}, ${r.eventos.length} evento(s).`);
  return linhas.join('\n');
}
