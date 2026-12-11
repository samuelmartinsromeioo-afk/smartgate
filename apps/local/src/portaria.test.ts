/* eslint-disable @typescript-eslint/no-explicit-any -- corpo de resposta HTTP em teste: ver o comentário de `corpoDe`. */
/**
 * A API da portaria por HTTP de verdade, em porta efêmera: é o que o
 * navegador da portaria vai falar, então o teste fala igual.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Cadastros, UsuarioDaPortaria } from '@sg/protocolo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Agente } from './agente.js';
import type { Contingencia } from './contingencia.js';
import type { Portoes } from './portao.js';
import { Portaria } from './portaria.js';
import { FilaDaPortaria } from './portaria-fila.js';
import { SessoesDaPortaria } from './portaria-sessoes.js';
import type { Processada } from './reconhecimento.js';

/**
 * Corpo de uma resposta, solto de propósito: o que o teste afirma está no
 * `expect`, e declarar um tipo por rota aqui só esconderia isso.
 */
const corpoDe = async (r: Response): Promise<any> => r.json();

const T0 = new Date('2026-12-10T12:00:00.000Z');
const HASH = (s: string) => `hash-de-${s}`;
const conferir = async (hash: string, senha: string) => {
  await Promise.resolve();
  return hash === HASH(senha);
};
const PORTEIRO: UsuarioDaPortaria = { id: 'u1', nome: 'Ana Porteira', papel: 'PORTEIRO', senhaHash: HASH('abcd-efgh-ijkl') };
const SINDICO: UsuarioDaPortaria = { id: 'u2', nome: 'Beto Síndico', papel: 'SINDICO', senhaHash: HASH('zzzz-yyyy-xxxx') };

function passagem(placa: string | null = 'ABC1D23'): Processada {
  return {
    passagem: {
      referencia: 'q1',
      camera: 'cam-entrada',
      portaoId: null,
      sentido: 'ENTRADA',
      inicioEm: T0,
      fimEm: T0,
      quadros: 4,
      consenso: { placa, confianca: 0.74, quadrosLegiveis: 3, divergencias: [] },
      cor: 'prata',
      corConfiavel: true,
      categoria: 'CARRO',
      marcaModelo: null,
      viaturaDetectada: false,
      imagem: null,
      observacoes: [],
      porque: 'SILENCIO',
    } as unknown as Processada['passagem'],
    acao: 'CONSULTAR_PORTARIA',
    tipo: 'MORADOR',
    placa,
    motivos: ['Leitura com confiança intermediária.'],
    codigos: ['CONFIANCA_MEDIA'],
    eventoId: 'evt-1',
  } as Processada;
}

class PortoesFalsos {
  aberturas: { portaoId: string | null; quem?: string; motivo?: string }[] = [];
  bloqueios: string[] = [];
  falhasLimpas: string[] = [];
  recusar: { codigo: string; mensagem: string } | null = null;

  estados() {
    return [{ nome: 'portao-social', estado: 'FECHADO' as const, muda: false }];
  }
  async abrir(portaoId: string | null, _origem: string, extras: { quem?: string; motivo?: string } = {}) {
    await Promise.resolve();
    this.aberturas.push({ portaoId, ...extras });
    if (this.recusar != null) return { aceito: false as const, ...this.recusar } as never;
    return { aceito: true as const, pulsoMs: 400, pedidoId: 'p1' } as never;
  }
  async bloquear(_id: string | null, quem: string) {
    await Promise.resolve();
    this.bloqueios.push(quem);
  }
  async liberar(_id: string | null, quem: string) {
    await Promise.resolve();
    this.bloqueios.push(`liberou:${quem}`);
  }
  async limparFalha(_id: string | null, quem: string) {
    await Promise.resolve();
    this.falhasLimpas.push(quem);
  }
  comoPortoes(): Portoes {
    return this as unknown as Portoes;
  }
}

class ContingenciaFalsa {
  ordens: { acao: string; placa: string; quem: string; motivo: string }[] = [];
  portoes: string[] = [];
  async ordenar(acao: string, e: { placa: string; quem: string; motivo: string }) {
    await Promise.resolve();
    this.ordens.push({ acao, ...e });
    return { placa: e.placa, validoAte: new Date(T0.getTime() + 3_600_000), eventoId: 'evt-ordem' };
  }
  async bloquearPortao(chave: string, quem: string, motivo: string) {
    await Promise.resolve();
    this.portoes.push(`bloquear:${chave}:${quem}:${motivo}`);
  }
  async liberarPortao(chave: string, quem: string) {
    await Promise.resolve();
    this.portoes.push(`liberar:${chave}:${quem}`);
  }
  comoContingencia(): Contingencia {
    return this as unknown as Contingencia;
  }
}

class AgenteFalso {
  eventos: { tipo: string; dados: Record<string, unknown> }[] = [];
  conectado = true;
  async registrarEvento(tipo: string, dados: Record<string, unknown>) {
    await Promise.resolve();
    this.eventos.push({ tipo, dados });
    return `evt-${this.eventos.length}`;
  }
  async versaoAtual() {
    await Promise.resolve();
    return 7;
  }
  comoAgente(): Agente {
    return this as unknown as Agente;
  }
}

const CADASTROS = {
  condominio: { id: 'c1', nome: 'Residencial Teste', fuso: 'America/Sao_Paulo' },
  liberacoesDeVisitante: [
    { id: 'l1', unidadeId: 'un1', placa: 'XYZ9A88', de: new Date(Date.now() - 3_600_000).toISOString(), ate: new Date(Date.now() + 3_600_000).toISOString(), canceladaEm: null, unidadeAtiva: true, cor: 'preto', categoria: 'CARRO' },
    { id: 'l2', unidadeId: 'un1', placa: 'QRS4T56', de: new Date(Date.now() - 7_200_000).toISOString(), ate: new Date(Date.now() - 3_600_000).toISOString(), canceladaEm: null, unidadeAtiva: true, cor: null, categoria: null },
  ],
} as unknown as Cadastros;

describe('API da portaria', () => {
  let portaria: Portaria;
  let fila: FilaDaPortaria;
  let sessoes: SessoesDaPortaria;
  let portoes: PortoesFalsos;
  let contingencia: ContingenciaFalsa;
  let agente: AgenteFalso;
  let base: string;
  let site: string;

  beforeEach(async () => {
    sessoes = new SessoesDaPortaria({ conferir });
    sessoes.aplicarUsuarios([PORTEIRO, SINDICO]);
    fila = new FilaDaPortaria({ prazoMs: 60_000 });
    portoes = new PortoesFalsos();
    contingencia = new ContingenciaFalsa();
    agente = new AgenteFalso();
    site = mkdtempSync(join(tmpdir(), 'sg-site-'));
    writeFileSync(join(site, 'index.html'), '<!doctype html><title>portaria</title>');
    portaria = new Portaria({
      porta: 0,
      endereco: '127.0.0.1',
      sessoes,
      fila,
      portoes: portoes.comoPortoes(),
      contingencia: contingencia.comoContingencia(),
      agente: agente.comoAgente(),
      cadastros: () => CADASTROS,
      ultimaSincronizacao: async () => {
        await Promise.resolve();
        return T0;
      },
      site,
      log: () => undefined,
    });
    await portaria.iniciar();
    base = `http://127.0.0.1:${portaria.porta}`;
  });

  afterEach(async () => {
    await portaria.parar();
  });

  const pedir = (caminho: string, o: { metodo?: string; corpo?: unknown; cookie?: string | null; cabecalho?: boolean } = {}) =>
    fetch(`${base}${caminho}`, {
      method: o.metodo ?? 'GET',
      headers: {
        'content-type': 'application/json',
        ...(o.cabecalho === false ? {} : { 'x-smartgate-portaria': '1' }),
        ...(o.cookie != null ? { cookie: o.cookie } : {}),
      },
      ...(o.corpo !== undefined ? { body: JSON.stringify(o.corpo) } : {}),
    });

  async function entrar(id = 'u1', senha = 'abcd-efgh-ijkl'): Promise<string> {
    const r = await pedir('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: id, senha } });
    const cookie = r.headers.get('set-cookie') ?? '';
    return cookie.split(';')[0] ?? '';
  }

  it('saúde responde sem sessão', async () => {
    const r = await pedir('/saude');
    expect(r.status).toBe(200);
    expect((await corpoDe(r)).pessoas).toBe(2);
  });

  it('a tela de entrada vê os nomes, e nada além', async () => {
    const r = await pedir('/portaria/pessoas');
    const corpo = await corpoDe(r);
    expect(corpo.pessoas).toHaveLength(2);
    expect(JSON.stringify(corpo)).not.toContain('hash');
  });

  it('pedido que muda algo sem o cabeçalho próprio é recusado (anti-CSRF)', async () => {
    const r = await pedir('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: 'u1', senha: 'abcd-efgh-ijkl' }, cabecalho: false });
    expect(r.status).toBe(403);
    expect((await corpoDe(r)).codigo).toBe('SEM_CABECALHO');
  });

  it('senha errada é 401; senha certa devolve cookie HttpOnly', async () => {
    expect((await pedir('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: 'u1', senha: 'nao' } })).status).toBe(401);
    const r = await pedir('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: 'u1', senha: 'abcd-efgh-ijkl' } });
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
  });

  it('sem sessão, o estado não sai', async () => {
    const r = await pedir('/portaria/estado');
    expect(r.status).toBe(401);
    expect((await corpoDe(r)).codigo).toBe('SEM_SESSAO');
  });

  it('o estado traz portão, nuvem e fila', async () => {
    const cookie = await entrar();
    fila.receber(passagem());
    const r = await pedir('/portaria/estado', { cookie });
    const corpo = await corpoDe(r);
    expect(corpo.pessoa.nome).toBe('Ana Porteira');
    expect(corpo.condominio).toBe('Residencial Teste');
    expect(corpo.nuvem).toMatchObject({ conectado: true, versaoDoPacote: 7 });
    expect(corpo.portoes[0]).toMatchObject({ nome: 'portao-social', estado: 'FECHADO' });
    expect(corpo.fila[0]).toMatchObject({ placa: 'ABC1D23', tipo: 'MORADOR' });
  });

  it('confirmar um caso abre o portão e registra quem foi', async () => {
    const cookie = await entrar();
    fila.receber(passagem());
    const r = await pedir('/portaria/casos/evt-1/confirmar', { metodo: 'POST', corpo: { motivo: 'morador conhecido' }, cookie });
    expect(r.status).toBe(200);
    expect(portoes.aberturas).toEqual([{ portaoId: null, quem: 'u1', motivo: 'morador conhecido' }]);
    const evento = agente.eventos.find((e) => e.tipo === 'operacao_manual');
    expect(evento?.dados).toMatchObject({ acao: 'CONFIRMAR_ACESSO', quem: 'u1', placa: 'ABC1D23', acessoId: 'evt-1', atendido: true });
    expect(fila.abertos()).toHaveLength(0);
  });

  it('se o portão recusar, a tela fica sabendo (não diz que abriu)', async () => {
    const cookie = await entrar();
    fila.receber(passagem());
    portoes.recusar = { codigo: 'OBSTRUCAO_NO_PORTAO', mensagem: 'Há alguém no vão do portão.' };
    const r = await pedir('/portaria/casos/evt-1/confirmar', { metodo: 'POST', corpo: { motivo: 'morador conhecido' }, cookie });
    const corpo = await corpoDe(r);
    expect(corpo.portao).toMatchObject({ ok: false, codigo: 'OBSTRUCAO_NO_PORTAO' });
    expect(agente.eventos.find((e) => e.tipo === 'operacao_manual')?.dados.atendido).toBe(false);
  });

  it('negar exige motivo', async () => {
    const cookie = await entrar();
    fila.receber(passagem());
    expect((await pedir('/portaria/casos/evt-1/negar', { metodo: 'POST', corpo: {}, cookie })).status).toBe(400);
    const r = await pedir('/portaria/casos/evt-1/negar', { metodo: 'POST', corpo: { motivo: 'carro nao bate com o cadastro' }, cookie });
    expect(r.status).toBe(200);
    expect(portoes.aberturas).toEqual([]);
    expect(agente.eventos.find((e) => e.tipo === 'operacao_manual')?.dados.acao).toBe('NEGAR_ACESSO');
  });

  it('motivo com placa é recusado (ele vai em claro para o histórico)', async () => {
    const cookie = await entrar();
    fila.receber(passagem());
    const r = await pedir('/portaria/casos/evt-1/negar', { metodo: 'POST', corpo: { motivo: 'a placa ABC1D23 nao bate' }, cookie });
    expect(r.status).toBe(400);
    expect((await corpoDe(r)).erro).toMatch(/não pode conter placa/);
  });

  it('caso que já saiu da fila devolve 404', async () => {
    const cookie = await entrar();
    expect((await pedir('/portaria/casos/evt-sumido/confirmar', { metodo: 'POST', corpo: {}, cookie })).status).toBe(404);
  });

  it('porteiro abre o portão com motivo', async () => {
    const cookie = await entrar();
    const r = await pedir('/portaria/portoes/unico/abrir', { metodo: 'POST', corpo: { motivo: 'caminhao de mudanca' }, cookie });
    expect(r.status).toBe(200);
    expect(portoes.aberturas[0]?.motivo).toBe('caminhao de mudanca');
    expect(agente.eventos.some((e) => e.dados.acao === 'ABRIR_PORTAO')).toBe(true);
  });

  it('abrir sem motivo é recusado', async () => {
    const cookie = await entrar();
    expect((await pedir('/portaria/portoes/unico/abrir', { metodo: 'POST', corpo: { motivo: '' }, cookie })).status).toBe(400);
  });

  it('bloquear portão é manutenção: porteiro não, síndico sim', async () => {
    const doPorteiro = await entrar('u1', 'abcd-efgh-ijkl');
    const r1 = await pedir('/portaria/portoes/unico/bloquear', { metodo: 'POST', corpo: { motivo: 'pintura do trilho' }, cookie: doPorteiro });
    expect(r1.status).toBe(403);
    const doSindico = await entrar('u2', 'zzzz-yyyy-xxxx');
    const r2 = await pedir('/portaria/portoes/unico/bloquear', { metodo: 'POST', corpo: { motivo: 'pintura do trilho' }, cookie: doSindico });
    expect(r2.status).toBe(200);
    expect(contingencia.portoes[0]).toContain('bloquear:unico:u2');
  });

  it('o porteiro bloqueia e libera placa', async () => {
    const cookie = await entrar();
    const r = await pedir('/portaria/placas/bloquear', { metodo: 'POST', corpo: { placa: 'ABC1D23', motivo: 'veiculo de terceiro', horas: 2 }, cookie });
    expect(r.status).toBe(200);
    expect(contingencia.ordens[0]).toMatchObject({ acao: 'BLOQUEAR', placa: 'ABC1D23', quem: 'u1' });
  });

  it('a lista de visitantes mostra os vigentes, não os vencidos', async () => {
    const cookie = await entrar();
    const corpo = await corpoDe(await pedir('/portaria/visitantes', { cookie }));
    expect(corpo.visitantes.map((v: { placa: string }) => v.placa)).toEqual(['XYZ9A88']);
    expect(corpo.visitantes[0].valeAgora).toBe(true);
  });

  it('sair derruba a sessão', async () => {
    const cookie = await entrar();
    expect((await pedir('/portaria/sair', { metodo: 'POST', cookie })).status).toBe(200);
    expect((await pedir('/portaria/estado', { cookie })).status).toBe(401);
  });

  it('tentativas demais de entrada no mesmo minuto são barradas', async () => {
    let ultimo = 0;
    for (let i = 0; i < 12; i += 1) {
      ultimo = (await pedir('/portaria/entrar', { metodo: 'POST', corpo: { usuarioId: 'u1', senha: 'nao' } })).status;
    }
    expect(ultimo).toBe(429);
  });

  it('corpo grande demais é cortado', async () => {
    const cookie = await entrar();
    const r = await pedir('/portaria/portoes/unico/abrir', { metodo: 'POST', corpo: { motivo: 'x'.repeat(20_000) }, cookie });
    expect(r.status).toBe(413);
  });

  it('o site é servido, e caminho que sai da pasta é recusado', async () => {
    const pagina = await fetch(`${base}/`);
    expect(pagina.status).toBe(200);
    expect(await pagina.text()).toContain('portaria');
    // Rota do app (sem arquivo) também cai no index: a navegação é no cliente.
    expect((await fetch(`${base}/fila`)).status).toBe(200);
    const fora = await fetch(`${base}/..%2f..%2fetc%2fpasswd`);
    expect([200, 403, 404]).toContain(fora.status);
    if (fora.status === 200) expect(await fora.text()).toContain('portaria');
  });

  it('a tela recebe aviso ao vivo quando a fila muda', async () => {
    const cookie = await entrar();
    const r = await fetch(`${base}/portaria/eventos`, { headers: { cookie } });
    expect(r.headers.get('content-type')).toContain('text/event-stream');
    const leitor = r.body!.getReader();
    const primeiro = new TextDecoder().decode((await leitor.read()).value);
    expect(primeiro).toContain('event: pronto');
    portaria.avisar('fila', { motivo: 'NOVO' });
    const segundo = new TextDecoder().decode((await leitor.read()).value);
    expect(segundo).toContain('event: fila');
    await leitor.cancel();
  });
});
