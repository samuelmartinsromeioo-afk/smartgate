import { describe, expect, it, vi } from 'vitest';

import { Cliente } from './cliente';
import { rotas } from './rotas';
import type { Guardados } from './sessao';

const cofre: Guardados = { ler: async () => null, gravar: async () => undefined, apagar: async () => undefined };
const ENDERECO = 'http://192.168.0.10:4000';

/** Guarda método e caminho de cada chamada, para conferir a rota exata. */
function espiao() {
  const feitas: { metodo: string; caminho: string; corpo: unknown }[] = [];
  const buscar = vi.fn(async (url: string, init?: RequestInit) => {
    feitas.push({
      metodo: String(init?.method ?? 'GET'),
      caminho: url.replace(ENDERECO, ''),
      corpo: init?.body != null ? JSON.parse(String(init.body)) : undefined,
    });
    return { status: 200, text: async () => '[]' } as Response;
  });
  const cliente = new Cliente(ENDERECO, buscar as never, cofre);
  return { api: rotas(cliente), cliente, feitas };
}

describe('as rotas que o app chama', () => {
  it('usa as rotas que a API já tem, sem inventar nenhuma', async () => {
    const { api, feitas } = espiao();

    await api.painel('c1');
    await api.carrosEsperando('c1');
    await api.aprovarCarro('c1', 'v1');
    await api.recusarCarro('c1', 'v1');
    await api.visitantesAgora('c1');
    await api.cancelarVisitante('c1', 'l1');
    await api.passagens('c1', 80);
    await api.emergencias('c1');
    await api.acionarEmergencia('c1', 'SAUDE');
    await api.encerrarEmergencia('c1', 'e1');
    await api.avisos();
    await api.marcarAvisoLido('a1');

    expect(feitas.map((f) => `${f.metodo} ${f.caminho}`)).toEqual([
      'GET /condominios/c1/painel',
      'GET /condominios/c1/veiculos?situacao=PENDENTE',
      'POST /condominios/c1/veiculos/v1/aprovar',
      'POST /condominios/c1/veiculos/v1/remover',
      'GET /condominios/c1/visitantes?periodo=vigentes',
      'POST /condominios/c1/visitantes/l1/cancelar',
      'GET /condominios/c1/acessos?limite=80',
      'GET /condominios/c1/emergencias',
      'POST /condominios/c1/emergencias',
      'POST /condominios/c1/emergencias/e1/encerrar',
      'GET /eu/notificacoes',
      'POST /eu/notificacoes/a1/lida',
    ]);
  });

  it('manda o tipo da emergência no corpo', async () => {
    const { api, feitas } = espiao();
    await api.acionarEmergencia('c1', 'INCENDIO');
    expect(feitas[0]?.corpo).toEqual({ tipo: 'INCENDIO' });
  });

  it('entrar é público: não leva token nem dispara renovação', async () => {
    const { api, cliente, feitas } = espiao();
    await cliente.sessao.entrou({ acesso: 'tok', renovacao: 'ren' });
    await api.entrar('a@b.c', 'senha');
    expect(feitas[0]).toMatchObject({ metodo: 'POST', caminho: '/auth/entrar' });
  });

  it('toda rota de condomínio leva o id do condomínio no caminho', async () => {
    const { api, feitas } = espiao();
    await api.painel('CONDOMINIO-X');
    expect(feitas[0]?.caminho.startsWith('/condominios/CONDOMINIO-X/')).toBe(true);
  });
});
