/**
 * O roteiro de bancada roda no CI contra o portão simulado. Se este teste
 * falhar, é a lógica do portão que mudou — e aí ou o roteiro está errado, ou
 * o portão está.
 */
import { describe, expect, it } from 'vitest';

import { ROTEIRO_PADRAO, imprimirBancada, rodarBancada } from './bancada.js';

describe('roteiro de bancada do portão', () => {
  it('passa inteiro, sem nenhuma falha', async () => {
    const r = await rodarBancada();
    const falhas = r.linhas.filter((l) => !l.ok);
    expect(falhas.map((l) => `${l.em}ms ${l.titulo}: ${l.estado} (esperava ${l.esperado ?? '-'})`)).toEqual([]);
    expect(r.falhas).toBe(0);
    expect(r.linhas).toHaveLength(ROTEIRO_PADRAO.passos.length);
  });

  it('a passagem normal dá exatamente um pulso', async () => {
    const r = await rodarBancada({ ...ROTEIRO_PADRAO, passos: ROTEIRO_PADRAO.passos.slice(0, 10) });
    expect(r.pulsos).toBe(1);
  });

  it('nenhum pedido recusado gera pulso', async () => {
    const r = await rodarBancada({
      ...ROTEIRO_PADRAO,
      passos: [
        { em: 0, titulo: 'fechado', acao: { tipo: 'esperar' }, espera: 'FECHADO' },
        { em: 100, titulo: 'vão ocupado', acao: { tipo: 'sinal', sinal: 'fotocelula', valor: true } },
        { em: 200, titulo: 'pedido recusado', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
        { em: 300, titulo: 'borda', acao: { tipo: 'sinal', sinal: 'borda', valor: true } },
        { em: 400, titulo: 'pedido recusado', acao: { tipo: 'pedir', origem: 'DECISAO' }, esperaOcorrencia: 'COMANDO_RECUSADO' },
      ],
    });
    expect(r.pulsos).toBe(0);
    expect(r.falhas).toBe(0);
  });

  it('o relatório sai legível, com segundos e estados', async () => {
    const texto = imprimirBancada(await rodarBancada());
    expect(texto).toContain('Bancada: bancada-padrao');
    expect(texto).toContain('FECHADO');
    expect(texto).toContain('falha(s)');
    expect(texto).not.toMatch(/[A-Z]{3}[0-9][A-Z][0-9]{2}/);
  });
});
