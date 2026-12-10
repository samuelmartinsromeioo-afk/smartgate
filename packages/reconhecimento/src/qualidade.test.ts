import { describe, expect, it } from 'vitest';

import { quadro } from './fabrica.js';
import { avaliarQuadro } from './qualidade.js';
import { RECONHECIMENTO_PADRAO as CFG } from './tipos.js';

const codigos = (o: readonly { codigo: string }[]) => o.map((x) => x.codigo);

describe('avaliarQuadro', () => {
  it('dia claro, placa grande: legível, com a confiança da câmera', () => {
    const a = avaliarQuadro(quadro({ placaBruta: 'ABC1D23', confianca: 0.96 }), CFG);
    expect(a.legivel).toBe(true);
    expect(a.placa).toBe('ABC1D23');
    expect(a.confianca).toBe(0.96);
    expect(a.observacoes).toEqual([]);
  });

  it('placa antiga vira a canônica Mercosul, sem trocar caractere', () => {
    const a = avaliarQuadro(quadro({ placaBruta: 'abc-1234' }), CFG);
    expect(a.legivel).toBe(true);
    expect(a.texto).toBe('ABC1234');
    expect(a.placa).toBe('ABC1C34');
  });

  it('veículo sem placa legível não é jogado fora: vira SEM_PLACA', () => {
    const a = avaliarQuadro(quadro({ placaBruta: null }), CFG);
    expect(a.legivel).toBe(false);
    expect(a.placa).toBeNull();
    expect(codigos(a.observacoes)).toContain('SEM_PLACA');
  });

  it('placa encoberta (faltando caractere) é PLACA_INCOMPLETA, não erro de formato', () => {
    const a = avaliarQuadro(quadro({ placaBruta: 'ABC1D2' }), CFG);
    expect(a.legivel).toBe(false);
    expect(codigos(a.observacoes)).toEqual(['PLACA_INCOMPLETA']);
  });

  it('letra onde deveria haver número não é corrigida: formato inválido', () => {
    const a = avaliarQuadro(quadro({ placaBruta: 'ABC1DZ3' }), CFG);
    expect(a.legivel).toBe(false);
    expect(codigos(a.observacoes)).toEqual(['FORMATO_INVALIDO']);
    expect(a.placa).toBeNull();
  });

  it('placa pequena na imagem e imagem sem nitidez viram observação', () => {
    const a = avaliarQuadro(quadro({ metricas: { larguraDaPlacaPx: 40, nitidez: 0.1 } }), CFG);
    expect(codigos(a.observacoes)).toEqual(['PLACA_PEQUENA', 'IMAGEM_SEM_NITIDEZ']);
    // Continua legível: quem decide o que fazer com a dúvida é a regra de acesso.
    expect(a.legivel).toBe(true);
  });

  it('sem confiança informada, a confiança é zero (nunca um palpite)', () => {
    const a = avaliarQuadro(quadro({ confianca: null }), CFG);
    expect(a.confianca).toBe(0);
    expect(codigos(a.observacoes)).toContain('CONFIANCA_AUSENTE');
  });

  it('a placa vale o seu pior caractere', () => {
    const a = avaliarQuadro(
      quadro({
        confianca: 0.98,
        caracteres: [
          { caractere: 'A', confianca: 0.99 },
          { caractere: 'B', confianca: 0.99 },
          { caractere: 'C', confianca: 0.99 },
          { caractere: '1', confianca: 0.99 },
          { caractere: 'D', confianca: 0.3 },
          { caractere: '2', confianca: 0.99 },
          { caractere: '3', confianca: 0.99 },
        ],
      }),
      CFG,
    );
    expect(a.confianca).toBe(0.3);
    expect(codigos(a.observacoes)).toContain('CARACTERE_DUVIDOSO');
  });

  it('o que a câmera não informa não vira motivo', () => {
    const a = avaliarQuadro(quadro({ metricas: { larguraDaPlacaPx: null, nitidez: null } }), CFG);
    expect(a.observacoes).toEqual([]);
  });

  it('confiança fora de 0..1 é aparada', () => {
    expect(avaliarQuadro(quadro({ confianca: 7 }), CFG).confianca).toBe(1);
    expect(avaliarQuadro(quadro({ confianca: -2 }), CFG).confianca).toBe(0);
  });
});
