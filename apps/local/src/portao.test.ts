/**
 * O runtime do portão: o que o pacote puro não cobre — pulso de verdade pelo
 * driver, saúde da controladora, filtro do que vai para a nuvem e a tradução
 * de uma decisão em comando.
 */
import { ControladoraSimulada, PortaoSimulado } from '@sg/drivers';
import { PORTAO_PADRAO } from '@sg/portao';
import type { Cadastros } from '@sg/protocolo';
import { beforeEach, describe, expect, it } from 'vitest';

import { Portoes, type RegistradorDeEventos, vaiParaANuvem } from './portao.js';
import type { Processada } from './reconhecimento.js';

const T0 = new Date('2026-12-10T12:00:00.000Z');

class Registrador implements RegistradorDeEventos {
  readonly eventos: { tipo: string; dados: Record<string, unknown> }[] = [];
  async registrarEvento(tipo: string, dados: Record<string, unknown>): Promise<string> {
    this.eventos.push({ tipo, dados });
    await Promise.resolve();
    return `evt-${this.eventos.length}`;
  }
}

function processada(acao: Processada['acao'], portaoId: string | null = null): Processada {
  return {
    passagem: {
      referencia: 'q1',
      camera: 'cam-entrada',
      portaoId,
      sentido: 'ENTRADA',
      inicioEm: T0,
      fimEm: T0,
      quadros: 3,
      consenso: { placa: 'ABC1D23', confianca: 0.96, quadrosLegiveis: 3, divergencias: [] },
      cor: 'prata',
      corConfiavel: true,
      categoria: 'CARRO',
      marcaModelo: null,
      viaturaDetectada: false,
      imagem: null,
      observacoes: [],
      porque: 'SILENCIO',
    } as unknown as Processada['passagem'],
    acao,
    tipo: 'MORADOR',
    placa: 'ABC1D23',
    motivos: [],
    codigos: [],
    eventoId: 'evt-1',
  };
}

function montar(opcoes: { agora?: () => Date; posicao?: boolean } = {}) {
  let t = T0.getTime();
  const simulado = new PortaoSimulado({ tempoDeCursoMs: 2_000, tempoAbertoMs: 5_000, agora: () => t, comSensorDePosicao: opcoes.posicao ?? true });
  const controladora = new ControladoraSimulada(new Map([[1, simulado]]));
  const registrador = new Registrador();
  const portoes = new Portoes(registrador, { log: () => undefined, agora: () => new Date(t), falhasAteMuda: 2 });
  portoes.ligar({
    portaoId: null,
    nome: 'portao-entrada',
    driver: controladora,
    contexto: { endereco: 'simulada', saida: 1 },
    configuracao: { ...PORTAO_PADRAO, prazoDaConfirmacaoMs: 1_000 },
  });
  return { portoes, simulado, controladora, registrador, avancar: (ms: number) => { t += ms; } };
}

describe('o que vai para a nuvem', () => {
  it('mudança de estado comum fica no log; o que importa vira evento', () => {
    const base = { portaoId: 'p', em: T0, estadoAnterior: 'FECHADO' as const };
    expect(vaiParaANuvem({ ...base, codigo: 'MUDOU_DE_ESTADO', mensagem: '', estado: 'VEICULO_DETECTADO', gravidade: 'INFO' })).toBe(false);
    expect(vaiParaANuvem({ ...base, codigo: 'MUDOU_DE_ESTADO', mensagem: '', estado: 'ABERTO', gravidade: 'INFO' })).toBe(true);
    expect(vaiParaANuvem({ ...base, codigo: 'MUDOU_DE_ESTADO', mensagem: '', estado: 'FALHA', gravidade: 'ALERTA' })).toBe(true);
    expect(vaiParaANuvem({ ...base, codigo: 'COMANDO_ACEITO', mensagem: '', estado: 'COMANDO_ENVIADO', gravidade: 'INFO' })).toBe(true);
    expect(vaiParaANuvem({ ...base, codigo: 'OBSTRUCAO_NO_PORTAO', mensagem: '', estado: 'FECHADO', gravidade: 'INFO' })).toBe(false);
    expect(vaiParaANuvem({ ...base, codigo: 'PULSO_ENVIADO', mensagem: '', estado: 'COMANDO_ENVIADO', gravidade: 'INFO' })).toBe(false);
  });
});

describe('a decisão chegando ao portão', () => {
  let m: ReturnType<typeof montar>;
  beforeEach(() => {
    m = montar();
  });

  it('ABRIR dá um pulso e o portão abre de verdade', async () => {
    await m.portoes.passo();
    m.portoes.aoDecidir(processada('ABRIR'));
    await m.portoes.tique();
    await new Promise((r) => setImmediate(r));
    expect(m.controladora.pulsos).toHaveLength(1);
    m.avancar(2_500);
    await m.portoes.passo();
    expect(m.portoes.estados()[0]?.estado).toBe('ABERTO');
  });

  it('CONSULTAR_PORTARIA não pulsa: põe o portão esperando o porteiro', async () => {
    await m.portoes.passo();
    m.portoes.aoDecidir(processada('CONSULTAR_PORTARIA'));
    await new Promise((r) => setImmediate(r));
    expect(m.controladora.pulsos).toHaveLength(0);
    expect(m.portoes.estados()[0]?.estado).toBe('AGUARDANDO_PORTARIA');
  });

  it('NEGAR encerra a passagem sem comando', async () => {
    await m.portoes.passo();
    m.portoes.informarCaptura(null);
    expect(m.portoes.estados()[0]?.estado).toBe('VEICULO_DETECTADO');
    m.portoes.aoDecidir(processada('NEGAR'));
    await new Promise((r) => setImmediate(r));
    expect(m.controladora.pulsos).toHaveLength(0);
    expect(m.portoes.estados()[0]?.estado).toBe('FECHADO');
  });

  it('decisão de um portão que não é nosso não faz nada', async () => {
    await m.portoes.passo();
    m.portoes.aoDecidir(processada('ABRIR', '8f14e45f-ceea-467a-9c3d-4b7b7e7b7e7b'));
    await new Promise((r) => setImmediate(r));
    expect(m.controladora.pulsos).toHaveLength(0);
  });

  it('captura repetida não volta a fase para trás', async () => {
    await m.portoes.passo();
    m.portoes.informarCaptura(null);
    m.portoes.informarCaptura(null);
    m.portoes.informarCaptura(null);
    expect(m.portoes.estados()[0]?.estado).toBe('PLACA_EM_PROCESSAMENTO');
  });
});

describe('saúde da controladora', () => {
  it('controladora muda deixa o portão não apto e gera evento', async () => {
    const m = montar();
    await m.portoes.passo();
    expect(m.portoes.aptoPara(null)).toBe(true);
    m.simulado.mudo = true;
    await m.portoes.passo();
    await m.portoes.passo();
    expect(m.portoes.aptoPara(null)).toBe(false);
    const evento = m.registrador.eventos.find((e) => e.tipo === 'estado_do_equipamento');
    expect(evento?.dados.situacao).toBe('SEM_RESPOSTA');
    expect(evento?.dados.equipamento).toBe('CONTROLADORA');
  });

  it('quando a controladora volta, o portão volta a ser apto', async () => {
    const m = montar();
    m.simulado.mudo = true;
    await m.portoes.passo();
    await m.portoes.passo();
    m.simulado.mudo = false;
    await m.portoes.passo();
    expect(m.portoes.aptoPara(null)).toBe(true);
    expect(m.registrador.eventos.filter((e) => e.tipo === 'estado_do_equipamento' && e.dados.situacao === 'NORMAL')).toHaveLength(1);
  });

  it('portão em falha não é apto', async () => {
    const m = montar();
    m.simulado.falha = true;
    await m.portoes.passo();
    expect(m.portoes.aptoPara(null)).toBe(false);
  });

  it('portão sem controladora nossa não atrapalha a decisão', () => {
    const m = montar();
    expect(m.portoes.aptoPara('8f14e45f-ceea-467a-9c3d-4b7b7e7b7e7b')).toBe(true);
  });
});

describe('bloqueio e cadastros', () => {
  it('bloqueio guardado no banco volta depois do reinício', async () => {
    const m = montar();
    m.portoes.aplicarBloqueios(new Map([['unico', { motivo: 'obra', quem: 'sindico-1' }]]));
    await new Promise((r) => setImmediate(r));
    expect(m.portoes.estados()[0]?.estado).toBe('BLOQUEADO');
    expect(m.portoes.aptoPara(null)).toBe(false);
    await m.portoes.liberar(null, 'sindico-1');
    await m.portoes.passo();
    expect(m.portoes.estados()[0]?.estado).toBe('FECHADO');
  });

  it('portão que abre pelo laço não recebe comando automático', async () => {
    const m = montar();
    const cadastros = {
      configuracao: { portao: { ...PORTAO_PADRAO } },
      portoes: [{ id: null, nome: 'saida', sentido: 'SAIDA', abrePeloLaco: true }],
    } as unknown as Cadastros;
    m.portoes.aplicarCadastros(cadastros);
    await m.portoes.passo();
    const v = await m.portoes.abrir(null, 'DECISAO');
    expect(v.aceito).toBe(false);
    expect(m.controladora.pulsos).toHaveLength(0);
    // Mas o porteiro ainda consegue abrir pelo sistema.
    expect((await m.portoes.abrir(null, 'PORTARIA', { quem: 'porteiro-1' })).aceito).toBe(true);
  });
});
