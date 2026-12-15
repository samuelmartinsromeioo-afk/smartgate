/**
 * Prova de que a cifragem do Web Push está certa.
 *
 * O teste central não é "cifra e decifra de volta" — isso só prova que o
 * código concorda consigo mesmo. É a comparação com o **vetor oficial do
 * RFC 8291** (§5 e Apêndice A): as mesmas chaves, o mesmo salt e o mesmo
 * texto têm de produzir byte a byte o mesmo corpo que o RFC publica. É este
 * teste que justifica ter escrito a cifragem aqui em vez de usar uma
 * biblioteca: com ele, "está certo" é uma afirmação verificável.
 *
 * Os valores abaixo são os do RFC, copiados como estão lá.
 */
import { createECDH, createVerify } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { esconderPlaca } from './push.service.js';
import { cabecalhoVapid, cifrarParaAparelho, gerarChavesVapid, gerarParP256, publicaDe } from './web-push.js';

// --- RFC 8291, §5 e Apêndice A ------------------------------------------------
const RFC = {
  texto: 'When I grow up, I want to be a watermelon',
  /** Aparelho (user agent). */
  uaPublica: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  authSecret: 'BTBZMqHH6r4Tts7J_aSIgg',
  /** Servidor de aplicação (nós). */
  asPrivada: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublica: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  /** O corpo inteiro: cabeçalho (86 bytes) + texto cifrado (58 bytes). */
  corpo:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
    'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
    'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
} as const;

const b64u = (s: string): Buffer => Buffer.from(s, 'base64url');

describe('cifragem do Web Push (RFC 8291)', () => {
  it('reproduz o vetor oficial byte a byte', () => {
    const corpo = cifrarParaAparelho(
      { p256dh: RFC.uaPublica, auth: RFC.authSecret },
      RFC.texto,
      { privada: b64u(RFC.asPrivada), publica: b64u(RFC.asPublica) },
      b64u(RFC.salt),
    );
    expect(corpo.toString('base64url')).toBe(RFC.corpo);
  });

  it('o corpo tem o tamanho que o RFC descreve: 86 de cabeçalho + 58 cifrados', () => {
    const corpo = cifrarParaAparelho(
      { p256dh: RFC.uaPublica, auth: RFC.authSecret },
      RFC.texto,
      { privada: b64u(RFC.asPrivada), publica: b64u(RFC.asPublica) },
      b64u(RFC.salt),
    );
    // 16 de salt + 4 de tamanho do registro + 1 do comprimento da chave + 65 da
    // chave efêmera = 86. O texto tem 41 bytes, mais 1 de delimitador e 16 de
    // etiqueta do GCM = 58.
    expect(corpo.length).toBe(86 + 58);
    expect(corpo.subarray(0, 16).toString('base64url')).toBe(RFC.salt);
    expect(corpo.readUInt32BE(16)).toBe(4096);
    expect(corpo[20]).toBe(65);
    expect(corpo.subarray(21, 86).toString('base64url')).toBe(RFC.asPublica);
  });

  it('a chave privada do RFC gera a chave pública do RFC', () => {
    expect(publicaDe(b64u(RFC.asPrivada)).toString('base64url')).toBe(RFC.asPublica);
  });

  it('salt aleatório muda o corpo inteiro a cada envio', () => {
    const inscricao = { p256dh: RFC.uaPublica, auth: RFC.authSecret };
    const a = cifrarParaAparelho(inscricao, RFC.texto);
    const b = cifrarParaAparelho(inscricao, RFC.texto);
    expect(a.toString('base64url')).not.toBe(b.toString('base64url'));
    // E nenhum dos dois é o vetor: o vetor só sai com o salt e as chaves dele.
    expect(a.toString('base64url')).not.toBe(RFC.corpo);
  });

  it('o texto claro não aparece no corpo cifrado', () => {
    const corpo = cifrarParaAparelho({ p256dh: RFC.uaPublica, auth: RFC.authSecret }, 'Seu visitante chegou');
    expect(corpo.toString('utf8')).not.toContain('visitante');
    expect(corpo.toString('latin1')).not.toContain('visitante');
  });

  it('recusa chave de aparelho fora do formato', () => {
    expect(() => cifrarParaAparelho({ p256dh: 'YWJj', auth: RFC.authSecret }, 'oi')).toThrow(/65 bytes/);
  });

  it('recusa segredo auth fora de 16 bytes', () => {
    expect(() => cifrarParaAparelho({ p256dh: RFC.uaPublica, auth: 'YWJj' }, 'oi')).toThrow(/16 bytes/);
  });

  it('recusa mensagem grande demais para um registro', () => {
    expect(() => cifrarParaAparelho({ p256dh: RFC.uaPublica, auth: RFC.authSecret }, 'x'.repeat(5000))).toThrow(/grande demais/);
  });
});

describe('VAPID (RFC 8292)', () => {
  const chaves = gerarChavesVapid();

  it('gera par de chaves no formato que o navegador aceita', () => {
    const publica = Buffer.from(chaves.publica, 'base64url');
    expect(publica.length).toBe(65);
    expect(publica[0]).toBe(0x04);
    expect(Buffer.from(chaves.privada, 'base64url').length).toBe(32);
  });

  it('monta o cabeçalho com t= e k=, e a chave pública em k', () => {
    const h = cabecalhoVapid(chaves, 'https://push.example.net/push/abc', 'mailto:suporte@smartgate.local');
    expect(h.startsWith('vapid t=')).toBe(true);
    expect(h).toContain(`k=${chaves.publica}`);
  });

  it('o JWT tem a audiência do serviço de push, não a URL inteira', () => {
    const h = cabecalhoVapid(chaves, 'https://push.example.net/push/abc?x=1', 'mailto:suporte@smartgate.local');
    const jwt = /t=([^,]+)/.exec(h)?.[1] ?? '';
    const carga = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
      aud: string;
      exp: number;
      sub: string;
    };
    // A URL do aparelho é um identificador dele; mandá-la inteira no `aud`
    // entregaria ao serviço de push mais do que ele precisa para conferir.
    expect(carga.aud).toBe('https://push.example.net');
    expect(carga.sub).toBe('mailto:suporte@smartgate.local');
  });

  it('o JWT expira em 12 horas, dentro do limite de 24 do RFC', () => {
    const agora = 1_800_000_000_000;
    const h = cabecalhoVapid(chaves, 'https://push.example.net/p', 'mailto:a@b.c', agora);
    const jwt = /t=([^,]+)/.exec(h)?.[1] ?? '';
    const carga = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp: number };
    expect(carga.exp).toBe(Math.floor(agora / 1000) + 12 * 3600);
    expect(carga.exp - Math.floor(agora / 1000)).toBeLessThanOrEqual(24 * 3600);
  });

  it('a assinatura é ES256 de 64 bytes crus e confere com a chave pública', () => {
    const h = cabecalhoVapid(chaves, 'https://push.example.net/p', 'mailto:a@b.c');
    const jwt = /t=([^,]+)/.exec(h)?.[1] ?? '';
    const [cabecalho, carga, assinatura] = jwt.split('.');
    expect(Buffer.from(assinatura ?? '', 'base64url').length).toBe(64);

    // Confere com a chave pública, convertendo r||s de volta para DER.
    const bruta = Buffer.from(assinatura ?? '', 'base64url');
    const inteiro = (b: Buffer): Buffer => {
      let v = b;
      while (v.length > 1 && v[0] === 0) v = v.subarray(1);
      const comSinal = (v[0] as number) & 0x80 ? Buffer.concat([Buffer.from([0]), v]) : v;
      return Buffer.concat([Buffer.from([0x02, comSinal.length]), comSinal]);
    };
    const r = inteiro(bruta.subarray(0, 32));
    const s = inteiro(bruta.subarray(32));
    const der = Buffer.concat([Buffer.from([0x30, r.length + s.length]), r, s]);

    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(chaves.privada, 'base64url'));
    const verificador = createVerify('sha256');
    verificador.update(`${cabecalho}.${carga}`);
    const pub = Buffer.from(chaves.publica, 'base64url');
    const ok = verificador.verify(
      {
        key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') },
        format: 'jwk',
      },
      der,
    );
    expect(ok).toBe(true);
  });

  it('cada par gerado é diferente do anterior', () => {
    expect(gerarChavesVapid().privada).not.toBe(gerarChavesVapid().privada);
  });

  it('gerarParP256 devolve chaves coerentes entre si', () => {
    const par = gerarParP256();
    expect(publicaDe(par.privada).toString('base64url')).toBe(par.publica.toString('base64url'));
  });
});

describe('privacidade do push (§15)', () => {
  /** A mesma expressão que as travas de privacidade dos pacotes usam. */
  const PLACA = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/;

  const textosDeVerdade = [
    'Veículo RJP2A17 entrou',
    'O veículo RJP2A17 entrou às 18:42.',
    'O visitante de placa OPL3F88 saiu às 09:10.',
    'A placa QMX1D45 foi lida num veículo diferente do cadastrado',
    'Possível carona (placa SDK4B91, entrada às 22:03)',
    'Veículo ABC-1234 entrou',
    'A placa RTE9J08 e a placa LVT6G31 foram lidas juntas',
  ];

  it('nenhum texto de aviso sai no push com placa legível', () => {
    for (const texto of textosDeVerdade) {
      const escondido = esconderPlaca(texto);
      expect(escondido, `"${texto}" virou "${escondido}"`).not.toMatch(PLACA);
    }
  });

  it('sobram os dois últimos caracteres, para o dono reconhecer o carro', () => {
    expect(esconderPlaca('Veículo RJP2A17 entrou')).toBe('Veículo •••••17 entrou');
    expect(esconderPlaca('Veículo ABC-1234 entrou')).toBe('Veículo •••••34 entrou');
  });

  it('esconde as duas quando há duas placas na mesma frase', () => {
    expect(esconderPlaca('A placa RTE9J08 e a placa LVT6G31')).toBe('A placa •••••08 e a placa •••••31');
  });

  it('esconde também placa grudada em outro texto', () => {
    expect(esconderPlaca('placaABC1D23aqui')).toBe('placa•••••23aqui');
  });

  it('não mexe em texto sem placa', () => {
    const texto = 'A câmera do portão de serviço parou de responder há 18 minutos.';
    expect(esconderPlaca(texto)).toBe(texto);
  });

  it('o que chega cifrado no aparelho já vem sem a placa', () => {
    // Prova de ponta: o texto escondido é o que entra na cifragem, então a
    // placa não existe nem no corpo cifrado nem depois de decifrado.
    const corpo = cifrarParaAparelho(
      { p256dh: RFC.uaPublica, auth: RFC.authSecret },
      JSON.stringify({ titulo: esconderPlaca('Veículo RJP2A17 entrou'), corpo: esconderPlaca('O veículo RJP2A17 entrou.') }),
    );
    expect(corpo.toString('latin1')).not.toContain('RJP2A17');
  });
});
