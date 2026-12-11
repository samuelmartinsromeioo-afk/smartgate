/**
 * Quem está na tela da portaria.
 *
 * A portaria funciona SEM INTERNET (§12.3), então a conferência da senha é
 * feita aqui, com o hash que veio no pacote assinado pela nuvem. Três
 * cuidados que isso exige:
 *
 *  1. **A senha é a da portaria, não a da conta** (ver a tabela
 *     `gatehouse_passwords` na nuvem). O que vaza do computador da portaria
 *     não abre o painel onde se mexe em cadastro.
 *  2. **Sessão curta e em memória.** Reiniciar o servidor derruba todo mundo,
 *     e isso é de propósito: numa portaria o turno troca, e sessão que
 *     sobrevive a reinício é sessão esquecida aberta de madrugada.
 *  3. **Bloqueio progressivo por pessoa.** Cinco erros e aquela pessoa espera.
 *     Sem isso, um terminal na rede tentaria senha a noite inteira.
 *
 * Trocar a senha na nuvem derruba as sessões daquela pessoa no pacote
 * seguinte: o hash muda, e sessão com hash antigo não vale mais.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';

import type { UsuarioDaPortaria } from '@sg/protocolo';
import { verify } from 'argon2';

export interface PessoaDaPortaria {
  readonly id: string;
  readonly nome: string;
  readonly papel: UsuarioDaPortaria['papel'];
}

export type ResultadoDaEntrada =
  | { readonly ok: true; readonly token: string; readonly pessoa: PessoaDaPortaria; readonly expiraEm: Date }
  | { readonly ok: false; readonly codigo: 'CREDENCIAL_INVALIDA' | 'BLOQUEADO'; readonly mensagem: string };

export interface OpcoesDasSessoes {
  /** Tempo máximo de uma sessão, mesmo em uso. Um turno. */
  readonly duracaoMaximaMs?: number;
  /** Tempo sem uso antes de cair. */
  readonly ociosaMs?: number;
  readonly errosAntesDeBloquear?: number;
  readonly bloqueioMs?: number;
  readonly agora?: () => Date;
  /** Injetável para teste: por padrão, argon2. */
  readonly conferir?: (hash: string, senha: string) => Promise<boolean>;
}

interface Sessao {
  readonly usuarioId: string;
  /** Hash de quando a sessão nasceu: senha trocada invalida a sessão. */
  readonly hashNaEntrada: string;
  readonly criadaEm: number;
  usadaEm: number;
}

async function conferirComArgon2(hash: string, senha: string): Promise<boolean> {
  if (senha.length === 0 || Buffer.byteLength(senha, 'utf8') > 1024) return false;
  try {
    return await verify(hash, senha);
  } catch {
    // Hash corrompido no pacote não vira erro 500: vira credencial inválida.
    return false;
  }
}

export class SessoesDaPortaria {
  private usuarios = new Map<string, UsuarioDaPortaria>();
  private readonly sessoes = new Map<string, Sessao>();
  private readonly erros = new Map<string, { contagem: number; bloqueadoAte: number }>();

  constructor(private readonly o: OpcoesDasSessoes = {}) {}

  private get agora(): Date {
    return (this.o.agora ?? (() => new Date()))();
  }

  /**
   * Aplica a lista que veio no pacote. Quem saiu da lista, ou teve a senha
   * trocada, perde a sessão na hora.
   */
  aplicarUsuarios(usuarios: readonly UsuarioDaPortaria[]): void {
    this.usuarios = new Map(usuarios.map((u) => [u.id, u]));
    for (const [token, s] of this.sessoes) {
      const atual = this.usuarios.get(s.usuarioId);
      if (atual == null || atual.senhaHash !== s.hashNaEntrada) this.sessoes.delete(token);
    }
  }

  /**
   * Nomes para a tela de entrada: na portaria se escolhe o nome na lista e se
   * digita a senha — é mais rápido e erra menos que digitar e-mail. Só nome e
   * papel saem daqui: nem e-mail, nem se a pessoa tem senha definida.
   */
  pessoas(): readonly PessoaDaPortaria[] {
    return [...this.usuarios.values()]
      .map((u) => ({ id: u.id, nome: u.nome, papel: u.papel }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  get quantidade(): number {
    return this.usuarios.size;
  }

  async entrar(usuarioId: string, senha: string): Promise<ResultadoDaEntrada> {
    const t = this.agora.getTime();
    const invalida = {
      ok: false,
      codigo: 'CREDENCIAL_INVALIDA',
      mensagem: 'Nome ou senha da portaria não conferem.',
    } as const;

    const estado = this.erros.get(usuarioId);
    if (estado != null && estado.bloqueadoAte > t) {
      const faltam = Math.ceil((estado.bloqueadoAte - t) / 1000);
      return { ok: false, codigo: 'BLOQUEADO', mensagem: `Senha errada muitas vezes. Espere ${faltam} s e tente de novo.` };
    }

    const u = this.usuarios.get(usuarioId);
    const conferir = this.o.conferir ?? conferirComArgon2;
    // Mesmo sem a pessoa existir, o trabalho é feito: o tempo de resposta não
    // pode dizer quem tem acesso à portaria e quem não tem.
    const hash = u?.senhaHash ?? '$argon2id$v=19$m=19456,t=2,p=1$aaaaaaaaaaaaaaaaaaaaaa$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const confere = await conferir(hash, senha);
    if (u == null || !confere) {
      const contagem = (estado?.contagem ?? 0) + 1;
      const limite = this.o.errosAntesDeBloquear ?? 5;
      this.erros.set(usuarioId, {
        contagem,
        bloqueadoAte: contagem >= limite ? t + (this.o.bloqueioMs ?? 300_000) : 0,
      });
      return invalida;
    }

    this.erros.delete(usuarioId);
    const token = randomBytes(32).toString('base64url');
    this.sessoes.set(token, { usuarioId: u.id, hashNaEntrada: u.senhaHash, criadaEm: t, usadaEm: t });
    this.limpar(t);
    return {
      ok: true,
      token,
      pessoa: { id: u.id, nome: u.nome, papel: u.papel },
      expiraEm: new Date(t + (this.o.duracaoMaximaMs ?? 12 * 3_600_000)),
    };
  }

  /** Quem é o dono deste token agora, ou `null`. Renova o tempo de ociosidade. */
  pessoaDaSessao(token: string | null): PessoaDaPortaria | null {
    if (token == null || token.length === 0) return null;
    const t = this.agora.getTime();
    this.limpar(t);
    // Busca em tempo constante no conteúdo do token: a comparação de strings
    // do Map já é por igualdade exata, então o que se protege aqui é só o
    // vazamento por token parcialmente certo em comparação manual.
    const achado = [...this.sessoes.entries()].find(([k]) => iguais(k, token));
    if (achado == null) return null;
    const [, s] = achado;
    const u = this.usuarios.get(s.usuarioId);
    if (u == null || u.senhaHash !== s.hashNaEntrada) return null;
    s.usadaEm = t;
    return { id: u.id, nome: u.nome, papel: u.papel };
  }

  sair(token: string | null): void {
    if (token == null) return;
    for (const [k] of this.sessoes) if (iguais(k, token)) this.sessoes.delete(k);
  }

  get sessoesAbertas(): number {
    this.limpar(this.agora.getTime());
    return this.sessoes.size;
  }

  private limpar(t: number): void {
    const maxima = this.o.duracaoMaximaMs ?? 12 * 3_600_000;
    const ociosa = this.o.ociosaMs ?? 30 * 60_000;
    for (const [token, s] of this.sessoes) {
      if (t - s.criadaEm > maxima || t - s.usadaEm > ociosa) this.sessoes.delete(token);
    }
  }
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  if (x.length !== y.length) return false;
  return timingSafeEqual(x, y);
}
