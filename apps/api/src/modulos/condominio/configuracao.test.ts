import { describe, expect, it } from 'vitest';

import { CONFIGURACAO_PADRAO, lerConfiguracao } from './configuracao.js';

describe('lerConfiguracao', () => {
  it('sem nada salvo, usa os padrões aprovados', () => {
    expect(lerConfiguracao({})).toEqual(CONFIGURACAO_PADRAO);
    expect(lerConfiguracao(null).minutosDoModoEmergencia).toBe(20);
  });

  it('sobrepõe só o que foi salvo', () => {
    expect(lerConfiguracao({ vagasDeVisitante: 10 }).vagasDeVisitante).toBe(10);
  });

  it('valor salvo inválido não chega ao portão: volta tudo ao padrão', () => {
    expect(lerConfiguracao({ limitesDeConfianca: { alta: 0.5, media: 0.9 } })).toEqual(CONFIGURACAO_PADRAO);
    expect(lerConfiguracao({ diasMaximosSemSincronizar: 999 })).toEqual(CONFIGURACAO_PADRAO);
  });
});
