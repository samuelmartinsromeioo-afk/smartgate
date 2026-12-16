import { describe, expect, it, vi } from 'vitest';

import { Cliente, SEM_ENDERECO } from './cliente';
import { ErroDaApi, SEM_INTERNET } from './erros';
import type { Guardados } from './sessao';

/** Cofre de mentira: o expo-secure-store não existe fora do aparelho. */
function cofreDeMentira(inicial: string | null = null): Guardados & { valor: string | null } {
  return {
    valor: inicial,
    async ler() {
      return this.valor;
    },
    async gravar(v: string) {
      this.valor = v;
    },
    async apagar() {
      this.valor = null;
    },
  };
}

const resposta = (status: number, corpo: unknown = null) =>
  ({ status, text: async () => (corpo == null ? '' : JSON.stringify(corpo)) }) as Response;

const ENDERECO = 'http://192.168.0.10:4000';

describe('endereço da API', () => {
  it('recusa antes de tentar, quando não foi informado', async () => {
    const buscar = vi.fn();
    const c = new Cliente('', buscar as never, cofreDeMentira());
    await expect(c.pedir('/auth/eu')).rejects.toThrow(SEM_ENDERECO);
    // Não adianta bater num endereço vazio: nem chega a tentar.
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('falha de rede', () => {
  it('vira "sem internet" com instrução, e não mensagem de biblioteca', async () => {
    const buscar = vi.fn().mockRejectedValue(new Error('Network request failed'));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await expect(c.pedir('/auth/eu')).rejects.toThrow(SEM_INTERNET);
  });

  it('não deixa vazar a URL do condomínio na mensagem', async () => {
    const buscar = vi.fn().mockRejectedValue(new Error(`falha ao conectar em ${ENDERECO}/auth/eu`));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await expect(c.pedir('/auth/eu')).rejects.toThrow(SEM_INTERNET);
    await c.pedir('/auth/eu').catch((e: ErroDaApi) => {
      expect(e.message).not.toContain('192.168');
    });
  });
});

describe('mensagem de erro', () => {
  it('usa a mensagem que a API escreveu para a pessoa', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(409, { codigo: 'PLACA_DUPLICADA', mensagem: 'Esta placa já está cadastrada.' }));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await expect(c.pedir('/x')).rejects.toThrow('Esta placa já está cadastrada.');
  });

  it('IGNORA a mensagem da API no erro 500, que é técnica', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(500, { codigo: 'ERRO', mensagem: 'PrismaClientKnownRequestError P2002' }));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await c.pedir('/x').catch((e: ErroDaApi) => {
      expect(e.message).toBe('O sistema está fora do ar neste momento. Tente de novo em alguns minutos.');
      expect(e.message).not.toContain('Prisma');
    });
  });

  it('nunca mostra código de erro na mensagem', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(429, null));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await c.pedir('/x').catch((e: ErroDaApi) => {
      expect(e.message).not.toMatch(/\b429\b/);
      expect(e.podeTentarDeNovo).toBe(true);
    });
  });

  it('aguenta corpo que não é JSON, como o HTML que um proxy devolve', async () => {
    const buscar = vi.fn().mockResolvedValue({ status: 502, text: async () => '<html>Bad Gateway</html>' } as Response);
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await expect(c.pedir('/x')).rejects.toThrow(/fora do ar/);
  });
});

describe('renovação automática', () => {
  it('um 401 renova e repete o pedido uma vez', async () => {
    const cofre = cofreDeMentira('renovacao-antiga');
    const chamadas: string[] = [];
    const buscar = vi.fn(async (url: string, init?: RequestInit) => {
      chamadas.push(`${String(init?.method ?? 'GET')} ${url.replace(ENDERECO, '')}`);
      if (url.endsWith('/auth/renovar')) {
        return resposta(200, { etapa: 'PRONTO', acesso: 'acesso-novo', renovacao: 'renovacao-nova' });
      }
      return chamadas.filter((c) => c.endsWith('/auth/eu')).length === 1
        ? resposta(401, { codigo: 'NAO_AUTENTICADO' })
        : resposta(200, { id: 'u1', nome: 'Marta' });
    });

    const c = new Cliente(ENDERECO, buscar as never, cofre);
    const eu = await c.pedir<{ nome: string }>('/auth/eu');

    expect(eu.nome).toBe('Marta');
    expect(chamadas).toEqual(['GET /auth/eu', 'POST /auth/renovar', 'GET /auth/eu']);
    // A renovação GIRA: a nova tem de estar guardada, senão o próximo uso
    // manda a antiga e a API derruba a família inteira de tokens.
    expect(cofre.valor).toBe('renovacao-nova');
  });

  it('renovação recusada apaga o cofre e pede para entrar de novo', async () => {
    const cofre = cofreDeMentira('renovacao-velha');
    const buscar = vi.fn(async (url: string) =>
      url.endsWith('/auth/renovar') ? resposta(401, { codigo: 'SEM_RENOVACAO' }) : resposta(401, { codigo: 'NAO_AUTENTICADO' }),
    );

    const c = new Cliente(ENDERECO, buscar as never, cofre);
    await c.pedir('/auth/eu').catch((e: ErroDaApi) => {
      expect(e.message).toMatch(/Entre de novo|sessão/i);
      expect(e.podeTentarDeNovo).toBe(false);
    });
    expect(cofre.valor).toBeNull();
  });

  it('não renova duas vezes em paralelo: duas seriam reuso', async () => {
    const cofre = cofreDeMentira('r0');
    let renovacoes = 0;
    const buscar = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/renovar')) {
        renovacoes += 1;
        await new Promise((p) => setTimeout(p, 10));
        return resposta(200, { etapa: 'PRONTO', acesso: 'a1', renovacao: `r${renovacoes}` });
      }
      return c.sessao.tokenDeAcesso() == null ? resposta(401) : resposta(200, { ok: true });
    });

    const c = new Cliente(ENDERECO, buscar as never, cofre);
    await Promise.all([c.pedir('/a'), c.pedir('/b'), c.pedir('/c')]);
    expect(renovacoes).toBe(1);
  });

  it('rota pública não tenta renovar: senha errada é senha errada', async () => {
    const cofre = cofreDeMentira('r0');
    const buscar = vi.fn().mockResolvedValue(resposta(401, { codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'E-mail ou senha incorretos.' }));
    const c = new Cliente(ENDERECO, buscar as never, cofre);

    await expect(c.pedir('/auth/entrar', { metodo: 'POST', corpo: {}, publico: true })).rejects.toThrow('E-mail ou senha incorretos.');
    expect(buscar).toHaveBeenCalledTimes(1);
    // E a sessão guardada continua de pé: ninguém foi deslogado por errar a senha.
    expect(cofre.valor).toBe('r0');
  });
});

describe('o que vai no pedido', () => {
  it('manda o token no cabeçalho e JSON no corpo', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(200, { ok: true }));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await c.sessao.entrou({ acesso: 'tok', renovacao: 'ren' });
    await c.pedir('/condominios/c1/veiculos/v1/aprovar', { metodo: 'POST' });

    const [url, init] = buscar.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ENDERECO}/condominios/c1/veiculos/v1/aprovar`);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('não manda token em rota pública', async () => {
    const buscar = vi.fn().mockResolvedValue(resposta(200, { etapa: 'MFA', desafio: 'd' }));
    const c = new Cliente(ENDERECO, buscar as never, cofreDeMentira());
    await c.sessao.entrou({ acesso: 'tok', renovacao: 'ren' });
    await c.pedir('/auth/entrar', { metodo: 'POST', corpo: { email: 'a@b.c', senha: 'x' }, publico: true });

    const [, init] = buscar.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
  });
});
