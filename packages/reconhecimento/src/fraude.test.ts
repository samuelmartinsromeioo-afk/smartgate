import { describe, expect, it } from 'vitest';

import { Vigia } from './fraude.js';
import type { Passagem } from './passagem.js';
import { RECONHECIMENTO_PADRAO, type ConfiguracaoDoReconhecimento } from './tipos.js';

const T0 = new Date('2026-12-10T12:00:00.000Z');
const mais = (ms: number) => new Date(T0.getTime() + ms);
const cfg = (o: Partial<ConfiguracaoDoReconhecimento> = {}): ConfiguracaoDoReconhecimento => ({ ...RECONHECIMENTO_PADRAO, ...o });
const codigos = (o: readonly { codigo: string }[]) => o.map((x) => x.codigo);

function passagem(placa: string | null, o: Partial<Passagem> = {}): Passagem {
  return {
    referencia: `ref-${placa ?? 'nula'}-${o.fimEm?.getTime() ?? 0}`,
    camera: 'cam-entrada',
    portaoId: 'p1',
    sentido: 'ENTRADA',
    inicioEm: T0,
    fimEm: T0,
    quadros: 3,
    consenso: { placa, texto: placa, confianca: 0.95, quadrosLegiveis: placa ? 3 : 0, candidatos: [], observacoes: [] },
    cor: null,
    corConfiavel: true,
    categoria: 'CARRO',
    marcaModelo: null,
    viaturaDetectada: false,
    imagem: null,
    observacoes: [],
    porque: 'SILENCIO',
    ...o,
  };
}

describe('Vigia — carona', () => {
  it('outro veículo colado no primeiro, no mesmo portão, é possível carona', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { fimEm: T0 }), T0);
    const o = v.avaliar(passagem('XYZ9K88', { fimEm: mais(2_000) }), mais(2_000));
    expect(codigos(o)).toContain('POSSIVEL_CARONA');
  });

  it('com folga entre os dois, não é carona', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { fimEm: T0 }), T0);
    const o = v.avaliar(passagem('XYZ9K88', { fimEm: mais(10_000) }), mais(10_000));
    expect(codigos(o)).not.toContain('POSSIVEL_CARONA');
  });

  it('saída não gera alerta de carona', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { sentido: 'SAIDA', fimEm: T0 }), T0);
    const o = v.avaliar(passagem('XYZ9K88', { sentido: 'SAIDA', fimEm: mais(1_000) }), mais(1_000));
    expect(o).toEqual([]);
  });

  it('veículo sem placa entrando atrás de outro também é carona', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { fimEm: T0 }), T0);
    const o = v.avaliar(passagem(null, { fimEm: mais(1_500) }), mais(1_500));
    expect(codigos(o)).toContain('POSSIVEL_CARONA');
  });
});

describe('Vigia — mesma placa em dois portões', () => {
  it('a mesma placa em portões diferentes quase junto vira alerta', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { camera: 'cam-entrada', portaoId: 'p1', fimEm: T0 }), T0);
    const o = v.avaliar(passagem('ABC1D23', { camera: 'cam-fundos', portaoId: 'p2', fimEm: mais(20_000) }), mais(20_000));
    expect(codigos(o)).toContain('PLACA_EM_DOIS_PORTOES');
  });

  it('sair por um portão e entrar por outro é o carro circulando, não clone', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { portaoId: 'p1', sentido: 'SAIDA', fimEm: T0 }), T0);
    const o = v.avaliar(passagem('ABC1D23', { portaoId: 'p2', sentido: 'ENTRADA', fimEm: mais(20_000) }), mais(20_000));
    expect(codigos(o)).not.toContain('PLACA_EM_DOIS_PORTOES');
  });

  it('duas saídas por portões diferentes também é impossível', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { portaoId: 'p1', sentido: 'SAIDA', fimEm: T0 }), T0);
    const o = v.avaliar(passagem('ABC1D23', { portaoId: 'p2', sentido: 'SAIDA', fimEm: mais(10_000) }), mais(10_000));
    expect(codigos(o)).toContain('PLACA_EM_DOIS_PORTOES');
  });

  it('no mesmo portão, não há alerta de dois portões', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { fimEm: T0 }), T0);
    const o = v.avaliar(passagem('ABC1D23', { fimEm: mais(20_000) }), mais(20_000));
    expect(codigos(o)).not.toContain('PLACA_EM_DOIS_PORTOES');
  });

  it('passado o prazo, é só o carro circulando', () => {
    const v = new Vigia(cfg({ doisPortoesMs: 5_000 }));
    v.avaliar(passagem('ABC1D23', { portaoId: 'p1', fimEm: T0 }), T0);
    const o = v.avaliar(passagem('ABC1D23', { portaoId: 'p2', fimEm: mais(60_000) }), mais(60_000));
    expect(codigos(o)).not.toContain('PLACA_EM_DOIS_PORTOES');
  });
});

describe('Vigia — tentativas repetidas', () => {
  it('insistir depois de não abrir leva à verificação da portaria', () => {
    const v = new Vigia(cfg({ tentativasAntesDeAlertar: 3, caronaMs: 0 }));
    for (let i = 0; i < 3; i += 1) {
      const p = passagem('ABC1D23', { fimEm: mais(i * 1_000) });
      expect(codigos(v.avaliar(p, mais(i * 1_000)))).not.toContain('TENTATIVAS_REPETIDAS');
      v.registrarDesfecho(p, 'NAO_ABRIU', mais(i * 1_000));
    }
    const o = v.avaliar(passagem('ABC1D23', { fimEm: mais(4_000) }), mais(4_000));
    expect(codigos(o)).toContain('TENTATIVAS_REPETIDAS');
  });

  it('depois do alerta, a placa segue em verificação por um tempo', () => {
    const v = new Vigia(cfg({ tentativasAntesDeAlertar: 1, caronaMs: 0, verificacaoReforcadaMs: 600_000 }));
    const p1 = passagem('ABC1D23', { fimEm: T0 });
    v.avaliar(p1, T0);
    v.registrarDesfecho(p1, 'NAO_ABRIU', T0);
    const p2 = passagem('ABC1D23', { fimEm: mais(1_000) });
    expect(codigos(v.avaliar(p2, mais(1_000)))).toContain('TENTATIVAS_REPETIDAS');
    v.registrarDesfecho(p2, 'ABRIU', mais(1_000));
    // Abriu: a contagem zera e a placa volta ao normal.
    expect(v.avaliar(passagem('ABC1D23', { fimEm: mais(2_000) }), mais(2_000))).toEqual([]);
  });

  it('quem cobre a placa e insiste no mesmo portão também é contado', () => {
    const v = new Vigia(cfg({ tentativasAntesDeAlertar: 2, caronaMs: 0 }));
    for (let i = 0; i < 2; i += 1) {
      const p = passagem(null, { fimEm: mais(i * 1_000) });
      v.avaliar(p, mais(i * 1_000));
      v.registrarDesfecho(p, 'NAO_ABRIU', mais(i * 1_000));
    }
    expect(codigos(v.avaliar(passagem(null, { fimEm: mais(3_000) }), mais(3_000)))).toContain('TENTATIVAS_REPETIDAS');
  });

  it('tentativas antigas saem da conta', () => {
    const v = new Vigia(cfg({ tentativasAntesDeAlertar: 2, janelaDeTentativasMs: 10_000, caronaMs: 0, verificacaoReforcadaMs: 0 }));
    for (let i = 0; i < 2; i += 1) {
      const p = passagem('ABC1D23', { fimEm: mais(i * 1_000) });
      v.avaliar(p, mais(i * 1_000));
      v.registrarDesfecho(p, 'NAO_ABRIU', mais(i * 1_000));
    }
    expect(v.avaliar(passagem('ABC1D23', { fimEm: mais(60_000) }), mais(60_000))).toEqual([]);
  });

  it('nada disso nega acesso por si: são observações para uma pessoa decidir', () => {
    const v = new Vigia(cfg());
    v.avaliar(passagem('ABC1D23', { fimEm: T0 }), T0);
    const o = v.avaliar(passagem('XYZ9K88', { fimEm: mais(1_000) }), mais(1_000));
    expect(o.every((x) => typeof x.mensagem === 'string' && x.mensagem.length > 0)).toBe(true);
  });
});
