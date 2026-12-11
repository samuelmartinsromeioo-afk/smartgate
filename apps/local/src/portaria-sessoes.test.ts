import type { UsuarioDaPortaria } from '@sg/protocolo';
import { describe, expect, it } from 'vitest';

import { SessoesDaPortaria } from './portaria-sessoes.js';

const HASH = (s: string) => `hash-de-${s}`;
/** Confere sem argon2, para o teste não custar 19 MiB por tentativa. */
const conferir = async (hash: string, senha: string) => {
  await Promise.resolve();
  return hash === HASH(senha);
};

const PORTEIRO: UsuarioDaPortaria = { id: 'u1', nome: 'Ana Porteira', papel: 'PORTEIRO', senhaHash: HASH('abcd-efgh-ijkl') };
const SINDICO: UsuarioDaPortaria = { id: 'u2', nome: 'Beto Síndico', papel: 'SINDICO', senhaHash: HASH('zzzz-yyyy-xxxx') };

function montar(o: { agora?: () => Date } = {}) {
  const s = new SessoesDaPortaria({ conferir, errosAntesDeBloquear: 3, bloqueioMs: 60_000, ...o });
  s.aplicarUsuarios([PORTEIRO, SINDICO]);
  return s;
}

describe('entrar na portaria', () => {
  it('nome e senha certos abrem sessão', async () => {
    const r = await montar().entrar('u1', 'abcd-efgh-ijkl');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.pessoa).toEqual({ id: 'u1', nome: 'Ana Porteira', papel: 'PORTEIRO' });
  });

  it('senha errada não diz se a pessoa existe', async () => {
    const s = montar();
    const a = await s.entrar('u1', 'errada');
    const b = await s.entrar('nao-existe', 'errada');
    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
    if (!a.ok && !b.ok) expect(a.mensagem).toBe(b.mensagem);
  });

  it('a lista para a tela traz só nome e papel', () => {
    const pessoas = montar().pessoas();
    expect(pessoas).toEqual([
      { id: 'u1', nome: 'Ana Porteira', papel: 'PORTEIRO' },
      { id: 'u2', nome: 'Beto Síndico', papel: 'SINDICO' },
    ]);
    expect(JSON.stringify(pessoas)).not.toContain('hash');
  });

  it('três erros bloqueiam aquela pessoa, e só ela', async () => {
    const s = montar();
    for (let i = 0; i < 3; i += 1) await s.entrar('u1', 'errada');
    const bloqueado = await s.entrar('u1', 'abcd-efgh-ijkl');
    expect(bloqueado.ok).toBe(false);
    if (!bloqueado.ok) expect(bloqueado.codigo).toBe('BLOQUEADO');
    expect((await s.entrar('u2', 'zzzz-yyyy-xxxx')).ok).toBe(true);
  });

  it('acertar antes do limite zera a contagem', async () => {
    const s = montar();
    await s.entrar('u1', 'errada');
    await s.entrar('u1', 'errada');
    expect((await s.entrar('u1', 'abcd-efgh-ijkl')).ok).toBe(true);
    await s.entrar('u1', 'errada');
    expect((await s.entrar('u1', 'abcd-efgh-ijkl')).ok).toBe(true);
  });
});

describe('vida da sessão', () => {
  it('o token identifica a pessoa', async () => {
    const s = montar();
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    if (!r.ok) throw new Error('devia ter entrado');
    expect(s.pessoaDaSessao(r.token)?.nome).toBe('Ana Porteira');
    expect(s.pessoaDaSessao('inventado')).toBeNull();
    expect(s.pessoaDaSessao(null)).toBeNull();
  });

  it('sair derruba só a própria sessão', async () => {
    const s = montar();
    const a = await s.entrar('u1', 'abcd-efgh-ijkl');
    const b = await s.entrar('u2', 'zzzz-yyyy-xxxx');
    if (!a.ok || !b.ok) throw new Error('devia ter entrado');
    s.sair(a.token);
    expect(s.pessoaDaSessao(a.token)).toBeNull();
    expect(s.pessoaDaSessao(b.token)?.nome).toBe('Beto Síndico');
  });

  it('sessão parada demais cai', async () => {
    let t = 1_000_000;
    const s = montar({ agora: () => new Date(t) });
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    if (!r.ok) throw new Error('devia ter entrado');
    t += 29 * 60_000;
    expect(s.pessoaDaSessao(r.token)).not.toBeNull();
    t += 31 * 60_000;
    expect(s.pessoaDaSessao(r.token)).toBeNull();
  });

  it('sessão velha cai mesmo em uso (fim do turno)', async () => {
    let t = 1_000_000;
    const s = montar({ agora: () => new Date(t) });
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    if (!r.ok) throw new Error('devia ter entrado');
    for (let i = 0; i < 40; i += 1) {
      t += 20 * 60_000;
      s.pessoaDaSessao(r.token);
    }
    expect(s.pessoaDaSessao(r.token)).toBeNull();
  });

  it('senha trocada na nuvem derruba a sessão no pacote seguinte', async () => {
    const s = montar();
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    if (!r.ok) throw new Error('devia ter entrado');
    s.aplicarUsuarios([{ ...PORTEIRO, senhaHash: HASH('nova-senha-aqui') }, SINDICO]);
    expect(s.pessoaDaSessao(r.token)).toBeNull();
    expect(s.sessoesAbertas).toBe(0);
  });

  it('acesso revogado na nuvem derruba a sessão e tira da lista', async () => {
    const s = montar();
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    if (!r.ok) throw new Error('devia ter entrado');
    s.aplicarUsuarios([SINDICO]);
    expect(s.pessoaDaSessao(r.token)).toBeNull();
    expect(s.pessoas().map((p) => p.id)).toEqual(['u2']);
  });

  it('hash corrompido no pacote vira credencial inválida, não erro', async () => {
    const s = new SessoesDaPortaria();
    s.aplicarUsuarios([{ ...PORTEIRO, senhaHash: 'isto-nao-e-um-hash-argon2-valido' }]);
    const r = await s.entrar('u1', 'abcd-efgh-ijkl');
    expect(r.ok).toBe(false);
  });
});
