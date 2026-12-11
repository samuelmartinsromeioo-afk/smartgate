/**
 * O arquivo de fiação dos portões e as duas travas de montagem: driver não
 * verificado em bancada não sobe, e segredo exigido e ausente é erro na hora
 * de subir — não na hora do pulso.
 */
import { describe, expect, it } from 'vitest';

import { type PortaoDoArquivo, montarPortoes, portoesSchema } from './portoes.js';

const rele = (o: Partial<PortaoDoArquivo> = {}): PortaoDoArquivo => ({
  nome: 'portao-entrada',
  portaoId: null,
  driver: 'rele-http',
  endereco: 'http://192.168.1.60',
  saida: 1,
  ...o,
});

describe('arquivo portoes.json', () => {
  it('aceita a configuração mínima', () => {
    const r = portoesSchema.safeParse([{ nome: 'portao-entrada', driver: 'rele-http', endereco: 'http://192.168.1.60', saida: 1 }]);
    expect(r.success && r.data[0]?.portaoId).toBeNull();
  });

  it('recusa dois portões com o mesmo nome', () => {
    const r = portoesSchema.safeParse([
      { nome: 'igual', driver: 'rele-http', endereco: 'http://a', saida: 1 },
      { nome: 'igual', driver: 'rele-http', endereco: 'http://b', saida: 2 },
    ]);
    expect(r.success).toBe(false);
  });

  it('recusa dois portões apontando para o mesmo cadastro', () => {
    const r = portoesSchema.safeParse([
      { nome: 'um', driver: 'rele-http', endereco: 'http://a', saida: 1 },
      { nome: 'dois', driver: 'rele-http', endereco: 'http://b', saida: 2 },
    ]);
    // Os dois com portaoId nulo = os dois são "o portão único".
    expect(r.success).toBe(false);
  });

  it('recusa driver desconhecido', () => {
    expect(portoesSchema.safeParse([{ nome: 'x', driver: 'inventado', endereco: 'http://a', saida: 1 }]).success).toBe(false);
  });

  it('o segredo vai pelo NOME da variável de ambiente, não pelo valor', () => {
    expect(portoesSchema.safeParse([{ ...rele(), segredoEm: 'PORTAO_SEGREDO' }]).success).toBe(true);
    expect(portoesSchema.safeParse([{ ...rele(), segredoEm: 'senha-de-verdade' }]).success).toBe(false);
  });
});

describe('montagem dos portões', () => {
  it('monta o driver com contrato nosso', () => {
    const { montados, recusados } = montarPortoes([rele()], {});
    expect(recusados).toEqual([]);
    expect(montados[0]?.driver.nome).toBe('rele-http');
    expect(montados[0]?.contexto.segredo).toBeNull();
  });

  it('driver não verificado em bancada NÃO sobe', () => {
    const { montados, recusados } = montarPortoes([rele({ driver: 'controlid', segredoEm: 'S' })], { S: 'admin:1234' });
    expect(montados).toEqual([]);
    expect(recusados[0]?.motivo).toMatch(/não foi verificado em bancada/);
  });

  it('...e sobe quando quem instala assume o risco explicitamente', () => {
    const { montados, recusados } = montarPortoes([rele({ driver: 'controlid', segredoEm: 'S' })], {
      S: 'admin:1234',
      PERMITIR_CONTROLADORA_NAO_VERIFICADA: '1',
    });
    expect(recusados).toEqual([]);
    expect(montados[0]?.driver.nome).toBe('controlid');
    expect(montados[0]?.driver.verificado).toBe(false);
  });

  it('segredo exigido e ausente impede o portão de subir', () => {
    const { montados, recusados } = montarPortoes([rele({ segredoEm: 'FALTANDO' })], {});
    expect(montados).toEqual([]);
    expect(recusados[0]?.motivo).toMatch(/FALTANDO/);
  });

  it('um portão recusado não derruba os outros', () => {
    const { montados, recusados } = montarPortoes(
      [rele(), rele({ nome: 'portao-servico', portaoId: '8f14e45f-ceea-467a-9c3d-4b7b7e7b7e7b', segredoEm: 'FALTANDO' })],
      {},
    );
    expect(montados).toHaveLength(1);
    expect(recusados).toHaveLength(1);
  });

  it('o segredo sai da variável de ambiente, nunca do arquivo', () => {
    const { montados } = montarPortoes([rele({ segredoEm: 'PORTAO_SEGREDO' })], { PORTAO_SEGREDO: 'abracadabra' });
    expect(montados[0]?.contexto.segredo).toBe('abracadabra');
  });
});
