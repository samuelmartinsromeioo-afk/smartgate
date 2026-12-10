import { describe, expect, it } from 'vitest';

import { assinar, chavePublicaValida, gerarParDeChaves, jsonCanonico, verificar } from './assinatura.js';
import { eventosSchema, lerMensagem, respostaSchema } from './mensagens.js';

describe('jsonCanonico', () => {
  it('ordena as chaves e ignora undefined', () => {
    expect(jsonCanonico({ b: 1, a: { d: [1, 'x'], c: null }, z: undefined })).toBe('{"a":{"c":null,"d":[1,"x"]},"b":1}');
  });

  it('é igual para objetos iguais em ordem diferente', () => {
    expect(jsonCanonico({ x: 1, y: 2 })).toBe(jsonCanonico({ y: 2, x: 1 }));
  });

  it('recusa número não finito e bigint', () => {
    expect(() => jsonCanonico({ n: Number.NaN })).toThrow();
    expect(() => jsonCanonico({ n: 1n })).toThrow();
  });
});

describe('assinar e verificar', () => {
  const par = gerarParDeChaves();
  const conteudo = { servidorLocalId: 'abc', versao: 3, lista: [1, 2] };

  it('aceita a assinatura certa', () => {
    const a = assinar(par.privada, 'sg/pacote/v1', conteudo);
    expect(verificar(par.publica, 'sg/pacote/v1', conteudo, a)).toBe(true);
  });

  it('recusa conteúdo alterado', () => {
    const a = assinar(par.privada, 'sg/pacote/v1', conteudo);
    expect(verificar(par.publica, 'sg/pacote/v1', { ...conteudo, versao: 4 }, a)).toBe(false);
  });

  it('recusa assinatura reaproveitada de outro domínio', () => {
    const a = assinar(par.privada, 'sg/desafio/v1', conteudo);
    expect(verificar(par.publica, 'sg/pacote/v1', conteudo, a)).toBe(false);
  });

  it('recusa outra chave', () => {
    const outro = gerarParDeChaves();
    const a = assinar(outro.privada, 'sg/pacote/v1', conteudo);
    expect(verificar(par.publica, 'sg/pacote/v1', conteudo, a)).toBe(false);
  });

  it('devolve false, sem lançar, para lixo', () => {
    expect(verificar('lixo', 'sg/pacote/v1', conteudo, 'lixo')).toBe(false);
    expect(verificar(par.publica, 'sg/pacote/v1', conteudo, 'AAAA')).toBe(false);
  });

  it('valida a chave pública Ed25519', () => {
    expect(chavePublicaValida(par.publica)).toBe(true);
    expect(chavePublicaValida('nada')).toBe(false);
  });
});

describe('lerMensagem', () => {
  it('recusa JSON inválido e mensagem fora do esquema', () => {
    expect(lerMensagem(respostaSchema, '{oi')).toBeNull();
    expect(lerMensagem(respostaSchema, JSON.stringify({ tipo: 'resposta' }))).toBeNull();
  });

  it('recusa lote de eventos vazio ou com id que não é UUID', () => {
    expect(lerMensagem(eventosSchema, JSON.stringify({ tipo: 'eventos', eventos: [] }))).toBeNull();
    const ruim = { tipo: 'eventos', eventos: [{ id: '1', tipo: 'acesso', ocorridoEm: new Date().toISOString(), dados: {} }] };
    expect(lerMensagem(eventosSchema, JSON.stringify(ruim))).toBeNull();
  });
});
