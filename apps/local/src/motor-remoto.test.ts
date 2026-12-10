import { describe, expect, it } from 'vitest';

import { MotorRemoto } from './motor-remoto.js';

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

function motor(buscar: () => Promise<Response>, o: { falhasAntesDePausar?: number; pausaMs?: number } = {}) {
  let agora = 0;
  const m = new MotorRemoto({
    url: 'http://127.0.0.1:9/',
    buscar: buscar as unknown as typeof fetch,
    agora: () => agora,
    log: () => undefined,
    ...o,
  });
  return { m, avancar: (ms: number) => (agora += ms) };
}

describe('MotorRemoto', () => {
  it('traduz a resposta do serviço em leitura independente', async () => {
    const { m } = motor(async () => resposta({ placa: 'ABC1D23', confianca: 0.93, cor: 'prata', motor: 'fast-alpr' }));
    const r = await m.ler('quadro.jpg', 'ABC1D23');
    expect(r.leitura).toEqual({ placa: 'ABC1D23', confianca: 0.93 });
    expect(r.cor).toBe('prata');
    expect(r.indisponivel).toBeNull();
  });

  it('serviço que não achou placa não vira leitura', async () => {
    const { m } = motor(async () => resposta({ placa: null, confianca: 0 }));
    const r = await m.ler('quadro.jpg', null);
    expect(r.leitura).toBeNull();
    expect(r.indisponivel).toContain('não achou placa');
  });

  it('sem imagem, não há o que ler', async () => {
    const { m } = motor(async () => {
      throw new Error('não deveria chamar');
    });
    expect((await m.ler(null, 'ABC1D23')).leitura).toBeNull();
  });

  it('resposta fora do contrato é descartada', async () => {
    const { m } = motor(async () => resposta({ placa: 'ABC1D23', confianca: 93 }));
    expect((await m.ler('q.jpg', null)).indisponivel).toContain('fora do contrato');
  });

  it('erro HTTP não derruba a decisão', async () => {
    const { m } = motor(async () => resposta({ erro: 'x' }, 500));
    expect((await m.ler('q.jpg', null)).indisponivel).toContain('500');
  });

  it('depois de falhas seguidas, para de tentar por um tempo', async () => {
    let chamadas = 0;
    const { m, avancar } = motor(
      async () => {
        chamadas += 1;
        throw new Error('rede fora');
      },
      { falhasAntesDePausar: 2, pausaMs: 10_000 },
    );
    await m.ler('q.jpg', null);
    await m.ler('q.jpg', null);
    expect(m.pausado).toBe(true);
    await m.ler('q.jpg', null);
    expect(chamadas).toBe(2);
    avancar(10_001);
    expect(m.pausado).toBe(false);
    await m.ler('q.jpg', null);
    expect(chamadas).toBe(3);
  });

  it('uma resposta boa zera a contagem de falhas', async () => {
    let falhar = true;
    const { m } = motor(
      async () => {
        if (falhar) throw new Error('rede fora');
        return resposta({ placa: 'ABC1D23', confianca: 0.9 });
      },
      { falhasAntesDePausar: 2 },
    );
    await m.ler('q.jpg', null);
    falhar = false;
    await m.ler('q.jpg', null);
    falhar = true;
    await m.ler('q.jpg', null);
    expect(m.pausado).toBe(false);
  });
});
