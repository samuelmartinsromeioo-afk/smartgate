import type { QuadroDeCaptura } from '@sg/reconhecimento';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Reconhecimento } from './reconhecimento.js';
import { Receptor } from './receptor.js';

const TOKEN = 'token-de-teste-com-mais-de-32-caracteres';
const PORTAO = '11111111-1111-7111-8111-111111111111';

/** Reconhecimento de mentira: só guarda os quadros que chegaram. */
class ReconhecimentoFalso {
  readonly quadros: QuadroDeCaptura[] = [];
  erro: Error | null = null;

  async receber(q: QuadroDeCaptura) {
    if (this.erro) throw this.erro;
    this.quadros.push(q);
    return [];
  }

  como(): Reconhecimento {
    return this as unknown as Reconhecimento;
  }
}

describe('Receptor', () => {
  let falso: ReconhecimentoFalso;
  let receptor: Receptor;
  let base: string;

  beforeEach(async () => {
    falso = new ReconhecimentoFalso();
    receptor = new Receptor(falso.como(), {
      porta: 0,
      endereco: '127.0.0.1',
      token: TOKEN,
      cameras: [
        { nome: 'cam-entrada', driver: 'generico', portaoId: PORTAO, sentido: 'ENTRADA' },
        { nome: 'cam-saida', driver: 'hikvision', portaoId: null, sentido: 'SAIDA', infravermelhoSempre: true },
      ],
      log: () => undefined,
    });
    await receptor.iniciar();
    // Porta 0: o sistema escolhe; descobrimos qual pela própria instância.
    const endereco = (receptor as unknown as { servidor: { address(): { port: number } } }).servidor.address();
    base = `http://127.0.0.1:${endereco.port}`;
  });

  afterEach(async () => {
    await receptor.parar();
  });

  const postar = (caminho: string, corpo: unknown, token: string | null = TOKEN) =>
    fetch(`${base}${caminho}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    });

  it('aceita o evento da câmera configurada e devolve 202', async () => {
    const r = await postar('/camera/generico/cam-entrada', { id: 'evt-1', placa: 'ABC1D23', confianca: 0.95 });
    expect(r.status).toBe(202);
    expect(falso.quadros).toHaveLength(1);
    // O portão e o sentido vêm da NOSSA configuração, não do corpo recebido.
    expect(falso.quadros[0]?.portaoId).toBe(PORTAO);
    expect(falso.quadros[0]?.sentido).toBe('ENTRADA');
  });

  it('o corpo não escolhe por qual portão o carro entrou', async () => {
    await postar('/camera/generico/cam-entrada', { id: 'evt-2', placa: 'ABC1D23', portaoId: 'outro', sentido: 'SAIDA' });
    expect(falso.quadros[0]?.sentido).toBe('ENTRADA');
    expect(falso.quadros[0]?.portaoId).toBe(PORTAO);
  });

  it('sem segredo, ou com segredo errado, não entra nada', async () => {
    expect((await postar('/camera/generico/cam-entrada', { id: 'a' }, null)).status).toBe(401);
    expect((await postar('/camera/generico/cam-entrada', { id: 'b' }, 'quase-o-token-certo-mas-nao-e-ele!!')).status).toBe(401);
    expect(falso.quadros).toHaveLength(0);
  });

  it('câmera não configurada e driver desconhecido são recusados', async () => {
    expect((await postar('/camera/generico/cam-fantasma', { id: 'a' })).status).toBe(404);
    expect((await postar('/camera/marca-x/cam-entrada', { id: 'a' })).status).toBe(404);
  });

  it('câmera configurada com outro driver é recusada', async () => {
    expect((await postar('/camera/hikvision/cam-entrada', { ANPR: { licensePlate: 'ABC1D23' } })).status).toBe(409);
  });

  it('a câmera de saída usa o driver dela e a configuração de infravermelho', async () => {
    const r = await postar('/camera/hikvision/cam-saida', { eventType: 'ANPR', ANPR: { licensePlate: 'ABC1D23', confidenceLevel: 90, picName: 'p1.jpg' } });
    expect(r.status).toBe(202);
    expect(falso.quadros[0]?.sentido).toBe('SAIDA');
    expect(falso.quadros[0]?.infravermelho).toBe(true);
  });

  it('evento que a câmera manda mas não é de placa não é erro', async () => {
    const r = await postar('/camera/hikvision/cam-saida', { eventType: 'videoloss' });
    expect(r.status).toBe(200);
    expect(falso.quadros).toHaveLength(0);
  });

  it('corpo fora do contrato é 422, e nada chega ao reconhecimento', async () => {
    expect((await postar('/camera/generico/cam-entrada', { placa: 'ABC1D23' })).status).toBe(422);
    expect((await postar('/camera/generico/cam-entrada', 'isto não é json')).status).toBe(400);
    expect(falso.quadros).toHaveLength(0);
  });

  it('corpo grande demais é cortado', async () => {
    const grande = JSON.stringify({ id: 'evt-g', marcaModelo: 'x'.repeat(200_000) });
    const r = await postar('/camera/generico/cam-entrada', grande);
    expect([413, 400]).toContain(r.status);
    expect(falso.quadros).toHaveLength(0);
  });

  it('câmera com defeito não afoga o servidor', async () => {
    const limitado = new Receptor(falso.como(), {
      porta: 0,
      endereco: '127.0.0.1',
      token: TOKEN,
      cameras: [{ nome: 'cam-entrada', driver: 'generico', portaoId: null, sentido: 'ENTRADA' }],
      eventosPorMinutoPorCamera: 3,
      log: () => undefined,
    });
    await limitado.iniciar();
    const porta = (limitado as unknown as { servidor: { address(): { port: number } } }).servidor.address().port;
    const status: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = await fetch(`http://127.0.0.1:${porta}/camera/generico/cam-entrada`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ id: `evt-${i}`, placa: 'ABC1D23' }),
      });
      status.push(r.status);
    }
    expect(status.filter((s) => s === 202)).toHaveLength(3);
    expect(status.filter((s) => s === 429)).toHaveLength(2);
    await limitado.parar();
  });

  it('GET /saude responde, e outros métodos não', async () => {
    const saude = await fetch(`${base}/saude`);
    expect(saude.status).toBe(200);
    expect(((await saude.json()) as { cameras: string[] }).cameras).toContain('cam-entrada');
    expect((await fetch(`${base}/camera/generico/cam-entrada`)).status).toBe(405);
  });

  it('falha no reconhecimento não derruba o receptor', async () => {
    falso.erro = new Error('banco fora');
    expect((await postar('/camera/generico/cam-entrada', { id: 'evt-x', placa: 'ABC1D23' })).status).toBe(202);
    expect((await fetch(`${base}/saude`)).status).toBe(200);
  });

  it('token curto não deixa o receptor subir', () => {
    expect(
      () =>
        new Receptor(falso.como(), { porta: 0, token: 'curto', cameras: [], log: () => undefined }),
    ).toThrow(/32/);
  });
});

/**
 * §14: "nunca senha de fábrica, nem senha compartilhada entre equipamentos ou
 * condomínios". Com um segredo só para todas as câmeras, arrancar uma do poste
 * e ler a configuração dela daria o direito de mandar leitura em nome de
 * qualquer outra — inclusive a do portão social.
 */
describe('Receptor com segredo por câmera (§14)', () => {
  const SEGREDO_DA_ENTRADA = 'segredo-so-da-camera-da-entrada-1234';
  const SEGREDO_DA_SAIDA = 'segredo-so-da-camera-da-saida-12345678';
  let falso: ReconhecimentoFalso;
  let receptor: Receptor;
  let base: string;

  beforeEach(async () => {
    falso = new ReconhecimentoFalso();
    receptor = new Receptor(falso.como(), {
      porta: 0,
      endereco: '127.0.0.1',
      token: TOKEN,
      cameras: [
        { nome: 'cam-entrada', driver: 'generico', portaoId: PORTAO, sentido: 'ENTRADA', segredo: SEGREDO_DA_ENTRADA },
        { nome: 'cam-saida', driver: 'generico', portaoId: null, sentido: 'SAIDA', segredo: SEGREDO_DA_SAIDA },
        // Esta ficou sem o seu: cai no comum, como numa instalação antiga.
        { nome: 'cam-servico', driver: 'generico', portaoId: null, sentido: 'ENTRADA' },
      ],
      log: () => undefined,
    });
    await receptor.iniciar();
    const endereco = (receptor as unknown as { servidor: { address(): { port: number } } }).servidor.address();
    base = `http://127.0.0.1:${endereco.port}`;
  });

  afterEach(async () => {
    await receptor.parar();
  });

  const mandar = (caminho: string, segredo: string) =>
    fetch(`${base}${caminho}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${segredo}` },
      body: JSON.stringify({ id: `evt-${Math.random()}`, placa: 'ABC1D23', confianca: 0.9 }),
    });

  it('cada câmera entra com o próprio segredo', async () => {
    expect((await mandar('/camera/generico/cam-entrada', SEGREDO_DA_ENTRADA)).status).toBe(202);
    expect((await mandar('/camera/generico/cam-saida', SEGREDO_DA_SAIDA)).status).toBe(202);
  });

  it('o segredo de UMA câmera não vale para OUTRA', async () => {
    expect((await mandar('/camera/generico/cam-saida', SEGREDO_DA_ENTRADA)).status).toBe(401);
    expect((await mandar('/camera/generico/cam-entrada', SEGREDO_DA_SAIDA)).status).toBe(401);
  });

  it('o segredo comum não abre a câmera que tem o seu', async () => {
    expect((await mandar('/camera/generico/cam-entrada', TOKEN)).status).toBe(401);
  });

  it('a câmera sem segredo próprio ainda usa o comum (instalação antiga)', async () => {
    expect((await mandar('/camera/generico/cam-servico', TOKEN)).status).toBe(202);
    expect((await mandar('/camera/generico/cam-servico', SEGREDO_DA_ENTRADA)).status).toBe(401);
  });

  it('câmera que não existe responde 401, não 404: a rota não lista as câmeras instaladas', async () => {
    // Se respondesse 404 aqui e 401 ali, bastaria variar o nome para descobrir
    // quais câmeras existem no condomínio.
    expect((await mandar('/camera/generico/cam-que-nao-existe', SEGREDO_DA_ENTRADA)).status).toBe(401);
  });
});
