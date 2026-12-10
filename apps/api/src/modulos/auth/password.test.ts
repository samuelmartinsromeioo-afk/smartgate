import { describe, expect, it } from 'vitest';

import {
  checkPasswordPolicy,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from './password.js';

describe('hash de senha (Argon2id)', () => {
  it('produz hash Argon2id com os parâmetros esperados', async () => {
    const stored = await hashPassword('umaSenhaBoaDeVerdade');
    expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('nunca repete o hash da mesma senha — o sal é aleatório', async () => {
    const a = await hashPassword('mesmaSenhaExata');
    const b = await hashPassword('mesmaSenhaExata');
    expect(a).not.toBe(b);
    // E ambos conferem, porque o sal viaja dentro do próprio hash.
    expect(await verifyPassword(a, 'mesmaSenhaExata')).toBe(true);
    expect(await verifyPassword(b, 'mesmaSenhaExata')).toBe(true);
  });

  it('confere a senha correta e recusa a errada', async () => {
    const stored = await hashPassword('senhaCorreta123456');
    expect(await verifyPassword(stored, 'senhaCorreta123456')).toBe(true);
    expect(await verifyPassword(stored, 'senhaCorreta123457')).toBe(false);
    expect(await verifyPassword(stored, 'SENHACORRETA123456')).toBe(false);
    expect(await verifyPassword(stored, '')).toBe(false);
  });

  it('preserva acentos e emoji', async () => {
    const senha = 'não-é-só-ascii-🎉-mesmo';
    const stored = await hashPassword(senha);
    expect(await verifyPassword(stored, senha)).toBe(true);
    expect(await verifyPassword(stored, 'nao-e-so-ascii-🎉-mesmo')).toBe(false);
  });

  it('devolve false para hash corrompido em vez de lançar', async () => {
    // Registro defeituoso não pode virar 500 — isso informaria ao atacante que
    // aquela conta tem algo de diferente.
    expect(await verifyPassword('nao-e-um-hash', 'qualquer')).toBe(false);
    expect(await verifyPassword('', 'qualquer')).toBe(false);
    expect(await verifyPassword('$argon2id$lixo', 'qualquer')).toBe(false);
  });

  it('recusa senha absurdamente longa sem gastar CPU com ela', async () => {
    const stored = await hashPassword('senhaNormalDeTeste');
    expect(await verifyPassword(stored, 'a'.repeat(100_000))).toBe(false);
  });

  it('identifica hash que precisa de reforço', async () => {
    const atual = await hashPassword('senhaAtualForte123');
    expect(passwordNeedsRehash(atual)).toBe(false);

    // Hash bcrypt legado, ou formato desconhecido: tratar como necessitando
    // reforço é a escolha segura.
    expect(passwordNeedsRehash('$2b$10$abcdefghijklmnopqrstuv')).toBe(true);
    expect(passwordNeedsRehash('formato-invalido')).toBe(true);
  });
});

describe('política de senha', () => {
  const problemas = (senha: string, ctx = {}) => checkPasswordPolicy(senha, ctx).problems;

  it('aceita senha razoável', () => {
    expect(checkPasswordPolicy('cafeDaManhaComPaoNaChapa').valid).toBe(true);
    expect(checkPasswordPolicy('xK9#mPq2$vLz').valid).toBe(true);
  });

  it('exige comprimento mínimo de 10', () => {
    expect(problemas('curta123')).toContainEqual(expect.stringContaining('10 caracteres'));
    expect(checkPasswordPolicy('exatamente10').valid).toBe(true);
  });

  it('não exige composição — comprimento basta', () => {
    // O NIST desencoraja exigir símbolo/número/maiúscula, porque isso empurra
    // as pessoas para "Senha@123".
    expect(checkPasswordPolicy('todasminusculassemnumero').valid).toBe(true);
  });

  it('recusa senhas amplamente conhecidas', () => {
    for (const obvia of ['senha123456', '123456789012', 'password123', 'smartgate123']) {
      // Variações com pontuação e caixa também são pegas pela normalização.
      const resultado = checkPasswordPolicy(obvia);
      if (resultado.valid) {
        expect.unreachable(`"${obvia}" deveria ser recusada`);
      }
    }
  });

  it('normaliza antes de comparar, pegando disfarces simples', () => {
    expect(checkPasswordPolicy('S-e-n-h-a-1-2-3').valid).toBe(false);
    expect(checkPasswordPolicy('P@ssword123').valid).toBe(false);
  });

  it('recusa caractere único repetido', () => {
    expect(problemas('aaaaaaaaaaaa')).toContainEqual(
      expect.stringContaining('único caractere repetido'),
    );
  });

  it('recusa sequências', () => {
    expect(problemas('abcdefghijkl')).toContainEqual(expect.stringContaining('sequência'));
    expect(problemas('9876543210')).toContainEqual(expect.stringContaining('sequência'));
  });

  it('recusa senha derivada do e-mail', () => {
    expect(problemas('samuelromeiro2026', { email: 'samuelromeiro@exemplo.com' })).toContainEqual(
      expect.stringContaining('e-mail'),
    );
  });

  it('recusa senha derivada do nome', () => {
    expect(
      problemas('MartinsRomeiro99', { fullName: 'Samuel Martins Romeiro' }),
    ).toContainEqual(expect.stringContaining('nome'));
  });

  it('ignora partes curtas do nome, que gerariam falso positivo', () => {
    // "da" e "de" apareceriam em quase toda senha; só partes com 4+ letras
    // contam.
    expect(checkPasswordPolicy('cadeiraDeBalancoAzul', { fullName: 'Ana da Silva' }).valid).toBe(
      true,
    );
  });

  it('recusa senha só de espaços', () => {
    expect(problemas('            ')).toContainEqual(expect.stringContaining('espaços'));
  });

  it('recusa senha composta apenas de números', () => {
    expect(problemas('123456789012')).toContainEqual(
      expect.stringContaining('apenas de números'),
    );
    expect(problemas('19850312')).toContainEqual(expect.stringContaining('apenas de números'));
  });

  it('pega a família "obvia + dígitos", sem precisar enumerá-la', () => {
    // senha123456 não está na lista, mas é senha + sufixo numérico.
    for (const senha of ['senha123456', 'senha000', 'password2026', 'smartgate2026']) {
      expect(checkPasswordPolicy(senha).valid, senha).toBe(false);
    }
  });

  it('acumula todos os problemas, para a pessoa corrigir de uma vez', () => {
    const resultado = checkPasswordPolicy('souza', { fullName: 'Ana Souza' });
    expect(resultado.valid).toBe(false);
    // Curta E contendo o nome: dois problemas, relatados juntos.
    expect(resultado.problems.length).toBeGreaterThan(1);
  });
});
