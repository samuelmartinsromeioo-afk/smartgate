import { describe, expect, it } from 'vitest';

import { controladoraControlId } from './controlid.js';
import { controladoraReleHttp } from './rele-http.js';
import { ControladoraSimulada, PortaoSimulado } from './simulada.js';
import { FalhaDaControladora } from './tipos.js';

const ctx = (extra: Record<string, unknown> = {}) => ({ endereco: 'http://127.0.0.1:9', saida: 1, ...extra });

describe('portão simulado', () => {
  it('pulso no fechado começa a abrir e chega ao aberto no tempo do curso', () => {
    let t = 0;
    const p = new PortaoSimulado({ tempoDeCursoMs: 1_000, tempoAbertoMs: 0, agora: () => t });
    expect(p.entradas().posicao).toBe('FECHADO');
    p.pulso();
    t = 400;
    expect(p.entradas().posicao).toBe('INTERMEDIARIO');
    t = 1_100;
    expect(p.entradas().posicao).toBe('ABERTO');
  });

  it('a central fecha sozinha depois do tempo aberto', () => {
    let t = 0;
    const p = new PortaoSimulado({ tempoDeCursoMs: 1_000, tempoAbertoMs: 2_000, agora: () => t });
    p.pulso();
    t = 1_000;
    expect(p.entradas().posicao).toBe('ABERTO');
    t = 3_100;
    expect(p.entradas().posicao).toBe('INTERMEDIARIO');
    t = 4_200;
    expect(p.entradas().posicao).toBe('FECHADO');
  });

  it('fotocélula interrompida fechando faz o portão reverter, nunca prender', () => {
    let t = 0;
    const p = new PortaoSimulado({ tempoDeCursoMs: 1_000, tempoAbertoMs: 1_000, agora: () => t });
    p.pulso();
    t = 1_000;
    p.entradas();
    t = 2_100;
    expect(p.entradas().posicao).toBe('INTERMEDIARIO');
    const antes = p.abertura;
    p.fotocelulaInterrompida = true;
    t = 2_150;
    p.entradas();
    p.fotocelulaInterrompida = false;
    t = 2_200;
    // Reverteu: está abrindo de novo, não fechando em cima do obstáculo.
    expect(p.abertura).toBeGreaterThan(antes);
  });

  it('pulso no meio da abertura para o portão', () => {
    let t = 0;
    const p = new PortaoSimulado({ tempoDeCursoMs: 1_000, tempoAbertoMs: 0, agora: () => t });
    p.pulso();
    t = 500;
    p.pulso();
    t = 5_000;
    expect(p.entradas().posicao).toBe('INTERMEDIARIO');
  });

  it('sem sensor de posição, a posição é null e não "fechado"', () => {
    const p = new PortaoSimulado({ comSensorDePosicao: false });
    expect(p.entradas().posicao).toBeNull();
  });

  it('sem fotocélula, o campo é null e não "livre"', () => {
    expect(new PortaoSimulado({ comFotocelula: false }).entradas().fotocelula).toBeNull();
  });
});

describe('controladora simulada', () => {
  it('conta os pulsos por saída e recusa saída que não existe', async () => {
    const a = new PortaoSimulado();
    const c = new ControladoraSimulada(new Map([[1, a]]));
    await c.pulsar(ctx(), 400);
    expect(c.pulsos).toEqual([1]);
    await expect(c.pulsar(ctx({ saida: 7 }), 400)).rejects.toThrow(FalhaDaControladora);
  });

  it('controladora muda falha em vez de fingir que pulsou', async () => {
    const p = new PortaoSimulado();
    p.mudo = true;
    const c = new ControladoraSimulada(new Map([[1, p]]));
    await expect(c.pulsar(ctx(), 400)).rejects.toThrow(/não respondeu/);
    expect(c.pulsos).toEqual([]);
  });
});

describe('contrato HTTP do relé (driver nosso)', () => {
  it('manda saída e duração, com o segredo no cabeçalho', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const buscar = (async (url: URL | string, init: RequestInit) => {
      chamadas.push({ url: String(url), init });
      return new Response('{"ok":true}', { status: 200 });
    }) as unknown as typeof fetch;
    await controladoraReleHttp.pulsar(ctx({ buscar, segredo: 'abracadabra' }), 400);
    expect(chamadas[0]?.url).toBe('http://127.0.0.1:9/pulso');
    expect(chamadas[0]?.init.body).toBe('{"saida":1,"duracaoMs":400}');
    expect((chamadas[0]?.init.headers as Record<string, string>).authorization).toBe('Bearer abracadabra');
  });

  it('sem segredo configurado, não manda cabeçalho de autorização', async () => {
    let cabecalhos: Record<string, string> = {};
    const buscar = (async (_u: URL, init: RequestInit) => {
      cabecalhos = init.headers as Record<string, string>;
      return new Response('{"ok":true}', { status: 200 });
    }) as unknown as typeof fetch;
    await controladoraReleHttp.pulsar(ctx({ buscar }), 400);
    expect(cabecalhos.authorization).toBeUndefined();
  });

  it('resposta de erro é falha, não silêncio', async () => {
    const buscar = (async () => new Response('não', { status: 503 })) as unknown as typeof fetch;
    await expect(controladoraReleHttp.pulsar(ctx({ buscar }), 400)).rejects.toThrow(/503/);
  });

  it('entradas ausentes voltam null, não false', async () => {
    const buscar = (async () => new Response('{"posicao":"FECHADO","laco":true}', { status: 200 })) as unknown as typeof fetch;
    const e = await controladoraReleHttp.ler(ctx({ buscar }));
    expect(e).toEqual({ posicao: 'FECHADO', laco: true, fotocelula: null, borda: null, falha: null, emergencia: null, manual: null });
  });

  it('resposta fora do contrato é falha', async () => {
    const buscar = (async () => new Response('{"posicao":"MEIO_ABERTO"}', { status: 200 })) as unknown as typeof fetch;
    await expect(controladoraReleHttp.ler(ctx({ buscar }))).rejects.toThrow(/fora do contrato/);
  });
});

describe('driver Control iD', () => {
  it('é marcado como não verificado até a bancada', () => {
    expect(controladoraControlId().verificado).toBe(false);
  });

  it('faz login e manda a ação do relé com a sessão', async () => {
    const urls: string[] = [];
    const buscar = (async (url: URL) => {
      urls.push(String(url));
      if (String(url).includes('login')) return new Response('{"session":"s1"}', { status: 200 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    await controladoraControlId().pulsar(ctx({ buscar, segredo: 'admin:1234', endereco: 'http://10.0.0.5' }), 400);
    expect(urls[0]).toContain('/login.fcgi');
    expect(urls[1]).toContain('session=s1');
  });

  it('sem segredo configurado, não tenta nem logar', async () => {
    const buscar = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    await expect(controladoraControlId().pulsar(ctx({ buscar, endereco: 'http://10.0.0.6' }), 400)).rejects.toThrow(/segredo/);
  });

  it('os dois sensores de posição acionados juntos não afirmam posição', async () => {
    const buscar = (async (url: URL) => {
      if (String(url).includes('login')) return new Response('{"session":"s2"}', { status: 200 });
      return new Response('{"inputs":[{"id":1,"value":1},{"id":2,"value":1}]}', { status: 200 });
    }) as unknown as typeof fetch;
    const d = controladoraControlId({ posicaoAberto: 1, posicaoFechado: 2 });
    const e = await d.ler(ctx({ buscar, segredo: 'x', endereco: 'http://10.0.0.7' }));
    expect(e.posicao).toBeNull();
  });
});
