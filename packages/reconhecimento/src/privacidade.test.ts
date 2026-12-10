/**
 * Trava de privacidade: NENHUMA mensagem de observação ou descarte pode conter
 * uma placa.
 *
 * Por que isto é um teste e não um comentário: a mensagem é gravada em texto
 * claro (histórico na nuvem e evento bruto), enquanto a placa só pode existir
 * cifrada e como índice cego (docs/04 e §15 do prompt mestre). Uma frase
 * "melhorada" com a placa dentro furaria isso sem ninguém notar.
 */
import { describe, expect, it } from 'vitest';

import { consensoDeQuadros } from './consenso.js';
import { quadro } from './fabrica.js';
import { Vigia } from './fraude.js';
import type { Passagem } from './passagem.js';
import { MontadorDePassagens } from './passagem.js';
import { avaliarQuadro } from './qualidade.js';
import { RECONHECIMENTO_PADRAO as CFG } from './tipos.js';

/** Placa brasileira em qualquer dos dois formatos, dentro de um texto. */
const PLACA = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/;
const T0 = new Date('2026-12-10T12:00:00.000Z');
const mais = (ms: number) => new Date(T0.getTime() + ms);

function semPlaca(mensagens: readonly string[], onde: string): void {
  for (const m of mensagens) expect(m, `${onde}: "${m}"`).not.toMatch(PLACA);
}

describe('nenhuma mensagem carrega placa', () => {
  it('qualidade da captura', () => {
    const casos = [
      quadro({ placaBruta: 'ABC1D23', metricas: { larguraDaPlacaPx: 20, nitidez: 0.05 } }),
      quadro({ placaBruta: 'ABC1D2' }),
      quadro({ placaBruta: 'ABC1DZ3' }),
      quadro({ placaBruta: 'ABC1234' }),
      quadro({ placaBruta: null }),
      quadro({ confianca: null }),
      quadro({ caracteres: [{ caractere: 'D', confianca: 0.1 }] }),
    ];
    for (const q of casos) semPlaca(avaliarQuadro(q, CFG).observacoes.map((o) => o.mensagem), 'qualidade');
  });

  it('consenso entre quadros', () => {
    const avaliar = (...placas: string[]) => placas.map((p) => avaliarQuadro(quadro({ placaBruta: p }), CFG));
    semPlaca(consensoDeQuadros(avaliar('ABC1D23', 'XYZ9K88')).observacoes.map((o) => o.mensagem), 'divergência');
    semPlaca(consensoDeQuadros(avaliar('ABC1D23', 'ABC1D28')).observacoes.map((o) => o.mensagem), 'ambiguidade');
  });

  it('vigia de fraude', () => {
    const passagem = (placa: string | null, o: Partial<Passagem> = {}): Passagem => ({
      referencia: 'r',
      camera: 'cam-entrada',
      portaoId: 'p1',
      sentido: 'ENTRADA',
      inicioEm: T0,
      fimEm: T0,
      quadros: 2,
      consenso: { placa, texto: placa, confianca: 0.9, quadrosLegiveis: placa ? 2 : 0, candidatos: [], observacoes: [] },
      cor: null,
      corConfiavel: true,
      categoria: null,
      marcaModelo: null,
      viaturaDetectada: false,
      imagem: null,
      observacoes: [],
      porque: 'SILENCIO',
      ...o,
    });
    const v = new Vigia({ ...CFG, tentativasAntesDeAlertar: 1 });
    const mensagens: string[] = [];
    const p1 = passagem('ABC1D23', { fimEm: T0 });
    mensagens.push(...v.avaliar(p1, T0).map((o) => o.mensagem));
    v.registrarDesfecho(p1, 'NAO_ABRIU', T0);
    // Carona, dois portões e tentativas repetidas, de uma vez.
    mensagens.push(...v.avaliar(passagem('ABC1D23', { portaoId: 'p2', camera: 'cam-fundos', fimEm: mais(2_000) }), mais(2_000)).map((o) => o.mensagem));
    mensagens.push(...v.avaliar(passagem('XYZ9K88', { fimEm: mais(3_000) }), mais(3_000)).map((o) => o.mensagem));
    expect(mensagens.length).toBeGreaterThan(2);
    semPlaca(mensagens, 'vigia');
  });

  it('descartes de quadro: a placa vai em campo próprio, não na frase', () => {
    const m = new MontadorDePassagens({ ...CFG, leituraRepetidaMs: 60_000 });
    const q1 = quadro({ em: T0, placaBruta: 'ABC1D23' });
    m.receber(q1, T0);
    const duplicado = m.receber(q1, mais(100));
    m.fechar(mais(3_000));
    const repetida = m.receber(quadro({ em: mais(4_000), placaBruta: 'ABC1D23' }), mais(4_000));

    expect(duplicado.descarte?.codigo).toBe('EVENTO_DUPLICADO');
    expect(repetida.descarte?.codigo).toBe('LEITURA_REPETIDA');
    // A placa existe no descarte — mas num campo que a nuvem cifra.
    expect(repetida.descarte?.placa).toBe('ABC1D23');
    semPlaca([duplicado.descarte?.mensagem ?? '', repetida.descarte?.mensagem ?? ''], 'descartes');
  });
});
