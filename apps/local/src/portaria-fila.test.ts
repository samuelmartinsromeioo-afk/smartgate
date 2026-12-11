import { describe, expect, it } from 'vitest';

import { FilaDaPortaria } from './portaria-fila.js';
import type { Processada } from './reconhecimento.js';

const T0 = new Date('2026-12-10T12:00:00.000Z');
const em = (ms: number) => new Date(T0.getTime() + ms);

function processada(o: Partial<Processada> & { placa?: string | null; portaoId?: string | null } = {}): Processada {
  return {
    passagem: {
      referencia: 'q1',
      camera: 'cam-entrada',
      portaoId: o.portaoId ?? null,
      sentido: 'ENTRADA',
      inicioEm: T0,
      fimEm: T0,
      quadros: 4,
      consenso: { placa: o.placa ?? 'ABC1D23', confianca: 0.74, quadrosLegiveis: 3, divergencias: [] },
      cor: 'prata',
      corConfiavel: true,
      categoria: 'CARRO',
      marcaModelo: null,
      viaturaDetectada: false,
      imagem: 'http://camera/1.jpg',
      observacoes: [],
      porque: 'SILENCIO',
    } as unknown as Processada['passagem'],
    acao: 'CONSULTAR_PORTARIA',
    tipo: 'MORADOR',
    placa: o.placa === undefined ? 'ABC1D23' : o.placa,
    motivos: ['Leitura com confiança intermediária.'],
    codigos: ['CONFIANCA_MEDIA'],
    eventoId: `evt-${Math.random().toString(36).slice(2)}`,
    ...o,
  } as Processada;
}

describe('fila da portaria', () => {
  it('só entra na fila o que a regra mandou para uma pessoa', () => {
    const f = new FilaDaPortaria();
    expect(f.receber(processada({ acao: 'ABRIR' }), T0)).toBeNull();
    expect(f.receber(processada({ acao: 'NEGAR' }), T0)).toBeNull();
    expect(f.receber(processada({ acao: 'REGISTRAR' }), T0)).toBeNull();
    expect(f.receber(processada(), T0)).not.toBeNull();
    expect(f.abertos(T0)).toHaveLength(1);
  });

  it('o caso carrega o que a tela precisa, e a placa em campo próprio', () => {
    const f = new FilaDaPortaria();
    const c = f.receber(processada(), T0);
    expect(c?.placa).toBe('ABC1D23');
    expect(c?.motivos).toEqual(['Leitura com confiança intermediária.']);
    for (const m of c?.motivos ?? []) expect(m).not.toMatch(/ABC1D23/);
  });

  it('o mesmo veículo insistindo substitui o caso anterior', () => {
    const f = new FilaDaPortaria();
    f.receber(processada(), T0);
    f.receber(processada(), em(2_000));
    expect(f.abertos(em(2_000))).toHaveLength(1);
    expect(f.ultimosResolvidos()[0]?.desfecho).toBe('SUBSTITUIDO');
  });

  it('placas diferentes ficam as duas na fila', () => {
    const f = new FilaDaPortaria();
    f.receber(processada(), T0);
    f.receber(processada({ placa: 'XYZ9A88' }), em(1_000));
    expect(f.abertos(em(1_000))).toHaveLength(2);
  });

  it('a mesma placa em portões diferentes são dois casos', () => {
    const f = new FilaDaPortaria();
    f.receber(processada({ portaoId: 'p1' }), T0);
    f.receber(processada({ portaoId: 'p2' }), em(500));
    expect(f.abertos(em(500))).toHaveLength(2);
  });

  it('caso sem ninguém atender vence e sai da fila', () => {
    const f = new FilaDaPortaria({ prazoMs: 10_000 });
    f.receber(processada(), T0);
    expect(f.abertos(em(9_000))).toHaveLength(1);
    expect(f.abertos(em(11_000))).toHaveLength(0);
    expect(f.ultimosResolvidos()[0]?.desfecho).toBe('VENCIDO');
  });

  it('resolver guarda quem foi e o motivo', () => {
    const f = new FilaDaPortaria();
    const c = f.receber(processada(), T0);
    const r = f.resolver(c?.id ?? '', 'NEGADO', 'porteiro-1', 'placa não bate com o carro', em(1_000));
    expect(r?.quem).toBe('porteiro-1');
    expect(r?.desfecho).toBe('NEGADO');
    expect(f.abertos(em(1_000))).toHaveLength(0);
  });

  it('resolver duas vezes o mesmo caso não vale duas', () => {
    const f = new FilaDaPortaria();
    const c = f.receber(processada(), T0);
    expect(f.resolver(c?.id ?? '', 'CONFIRMADO', 'porteiro-1', null, em(500))).not.toBeNull();
    expect(f.resolver(c?.id ?? '', 'CONFIRMADO', 'porteiro-2', null, em(600))).toBeNull();
  });

  it('a fila tem teto: o mais velho sai primeiro', () => {
    const f = new FilaDaPortaria({ maximo: 3 });
    for (let i = 0; i < 5; i += 1) f.receber(processada({ placa: null, eventoId: `e${i}` }), em(i * 100));
    expect(f.abertos(em(500))).toHaveLength(3);
  });

  it('avisa a tela quando algo muda', () => {
    const avisos: string[] = [];
    const f = new FilaDaPortaria({ prazoMs: 1_000, aoMudar: (m) => avisos.push(m) });
    const c = f.receber(processada(), T0);
    f.resolver(c?.id ?? '', 'CONFIRMADO', 'porteiro-1', null, em(100));
    f.receber(processada({ placa: 'XYZ9A88' }), em(200));
    f.vencer(em(5_000));
    expect(avisos).toEqual(['NOVO', 'RESOLVIDO', 'NOVO', 'RESOLVIDO']);
  });
});
