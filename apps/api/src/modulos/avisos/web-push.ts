/**
 * Web Push — cifragem da mensagem (RFC 8291) e identificação do remetente
 * (VAPID, RFC 8292), sobre `node:crypto`.
 *
 * Por que implementado aqui, e não com uma biblioteca: pelo mesmo critério que
 * o `totp.ts` usa. O algoritmo é inteiramente especificado, curto, e — o que
 * decide — **tem vetor de teste oficial** (RFC 8291 §5), então dá para
 * *provar* que esta implementação está certa. Ver `web-push.test.ts`. Uma
 * dependência opaca no caminho de uma mensagem cifrada fim a fim seria pior:
 * erro de cifragem não dá erro, dá aviso que nunca chega, e ninguém descobre
 * até alguém reclamar que não foi avisado.
 *
 * O que o navegador entrega ao registrar o aparelho é uma INSCRIÇÃO:
 *   { endpoint, keys: { p256dh, auth } }
 * `endpoint` é a URL do serviço de push do próprio navegador (Google, Mozilla,
 * Apple); `p256dh` é a chave pública do aparelho e `auth` um segredo de 16
 * bytes. O servidor de push repassa bytes que não consegue ler: a cifragem é
 * fim a fim entre a API e o aparelho.
 *
 * Nada de sensível entra na mensagem (§15): o push carrega título, texto curto
 * e o tipo do aviso. Placa nunca — nem no push, nem na caixa de avisos.
 */

import { createECDH, createHmac, createCipheriv, createPrivateKey, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';

/** Inscrição que o navegador devolve em `PushSubscription.toJSON()`. */
export interface Inscricao {
  readonly endpoint: string;
  /** Chave pública P-256 do aparelho, base64url, formato não comprimido (65 bytes). */
  readonly p256dh: string;
  /** Segredo de autenticação do aparelho, base64url (16 bytes). */
  readonly auth: string;
}

export interface ParDeChavesVapid {
  /** Chave pública P-256 não comprimida, base64url — vai para o navegador. */
  readonly publica: string;
  /** Chave privada, base64url (32 bytes do escalar). */
  readonly privada: string;
}

const b64u = (b: Buffer): string => b.toString('base64url');
const deB64u = (s: string): Buffer => Buffer.from(s, 'base64url');

// -----------------------------------------------------------------------------
// VAPID — quem está mandando
// -----------------------------------------------------------------------------

/**
 * Gera o par de chaves VAPID do servidor.
 *
 * É gerado UMA vez e guardado no ambiente: a chave pública fica dentro das
 * inscrições que os navegadores já criaram, então trocá-la invalida todas elas
 * e todo mundo precisa registrar o aparelho de novo.
 */
export function gerarChavesVapid(): ParDeChavesVapid {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publica: b64u(ecdh.getPublicKey()), privada: b64u(ecdh.getPrivateKey()) };
}

/** DER (o que o Node assina) → 64 bytes crus r||s (o que o JWS ES256 exige). */
function derParaCru(der: Buffer): Buffer {
  // SEQUENCE { INTEGER r, INTEGER s }
  let i = 2;
  if (der[1] === 0x81) i = 3;
  const lerInteiro = (): Buffer => {
    if (der[i] !== 0x02) throw new Error('assinatura DER fora do formato');
    const tamanho = der[i + 1] as number;
    let valor = der.subarray(i + 2, i + 2 + tamanho);
    i += 2 + tamanho;
    // Tira o zero à esquerda que o DER põe para o inteiro não virar negativo,
    // e completa com zeros à esquerda até 32 bytes.
    while (valor.length > 32 && valor[0] === 0) valor = valor.subarray(1);
    return Buffer.concat([Buffer.alloc(32 - valor.length), valor]);
  };
  const r = lerInteiro();
  const s = lerInteiro();
  return Buffer.concat([r, s]);
}

/** Chave privada P-256 crua (32 bytes) → objeto de chave do Node, via JWK. */
function chavePrivadaDe(privada: string, publica: string): ReturnType<typeof createPrivateKey> {
  const pub = deB64u(publica);
  if (pub.length !== 65 || pub[0] !== 0x04) throw new Error('a chave pública VAPID precisa ter 65 bytes não comprimidos');
  return createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: b64u(deB64u(privada)),
      x: b64u(pub.subarray(1, 33)),
      y: b64u(pub.subarray(33, 65)),
    },
    format: 'jwk',
  });
}

/**
 * Cabeçalho `Authorization` do VAPID: um JWT ES256 dizendo de quem é a
 * mensagem, para quem é o serviço de push (`aud`) e até quando vale.
 *
 * `sub` precisa ser `mailto:` ou `https:` — é o contato que o serviço de push
 * usa se o servidor começar a se comportar mal.
 */
export function cabecalhoVapid(
  chaves: ParDeChavesVapid,
  endpoint: string,
  contato: string,
  agoraMs: number = Date.now(),
): string {
  const aud = new URL(endpoint).origin;
  const cabecalho = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  // 12 horas: o RFC 8292 limita a 24; metade disso dá folga de relógio sem
  // deixar um token válido por muito tempo caso ele vaze de um log.
  const carga = b64u(
    Buffer.from(JSON.stringify({ aud, exp: Math.floor(agoraMs / 1000) + 12 * 3600, sub: contato })),
  );
  const assinado = `${cabecalho}.${carga}`;
  const assinatura = sign('sha256', Buffer.from(assinado), chavePrivadaDe(chaves.privada, chaves.publica));
  return `vapid t=${assinado}.${b64u(derParaCru(assinatura))}, k=${chaves.publica}`;
}

// -----------------------------------------------------------------------------
// RFC 8291 — cifragem da mensagem (aes128gcm)
// -----------------------------------------------------------------------------

const TAMANHO_DO_REGISTRO = 4096;

/**
 * Cifra o corpo da mensagem para UM aparelho.
 *
 * O caminho é o do RFC 8291 §3.4, nesta ordem:
 *  1. ECDH entre uma chave efêmera do servidor e a chave pública do aparelho;
 *  2. HKDF com o segredo `auth` do aparelho e o rótulo `WebPush: info` para
 *     chegar ao IKM (é o passo que amarra a chave ao par de chaves, e é o que
 *     a versão antiga do protocolo não tinha);
 *  3. HKDF de novo, com o salt, para a chave AES-128 e o nonce;
 *  4. AES-128-GCM sobre o texto com um byte 0x02 de preenchimento no fim.
 *
 * O cabeçalho (salt + tamanho do registro + chave efêmera) vai no começo do
 * próprio corpo; por isso o pedido não leva `Crypto-Key` nem `Encryption`.
 *
 * `efemeras` e `salt` são parâmetros só para o teste poder reproduzir o vetor
 * oficial; em produção ninguém os passa.
 */
export function cifrarParaAparelho(
  inscricao: Pick<Inscricao, 'p256dh' | 'auth'>,
  texto: string,
  efemeras?: { readonly privada: Buffer; readonly publica: Buffer },
  salt: Buffer = randomBytes(16),
): Buffer {
  const chaveDoAparelho = deB64u(inscricao.p256dh);
  const auth = deB64u(inscricao.auth);
  if (chaveDoAparelho.length !== 65 || chaveDoAparelho[0] !== 0x04) {
    throw new Error('a chave p256dh do aparelho precisa ter 65 bytes não comprimidos');
  }
  if (auth.length !== 16) throw new Error('o segredo auth do aparelho precisa ter 16 bytes');

  const ecdh = createECDH('prime256v1');
  if (efemeras) ecdh.setPrivateKey(efemeras.privada);
  else ecdh.generateKeys();
  const publicaDoServidor = efemeras?.publica ?? ecdh.getPublicKey();
  const segredoCompartilhado = ecdh.computeSecret(chaveDoAparelho);

  // Passo 2: IKM amarrado às duas chaves públicas.
  const info = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    chaveDoAparelho,
    publicaDoServidor,
  ]);
  const ikm = Buffer.from(hkdfSync('sha256', segredoCompartilhado, auth, info, 32));

  // Passo 3: chave e nonce do registro.
  const chave = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  // Passo 4: AES-128-GCM. O 0x02 marca o último (e único) registro.
  const corpo = Buffer.concat([Buffer.from(texto, 'utf8'), Buffer.from([0x02])]);
  if (corpo.length + 16 > TAMANHO_DO_REGISTRO - 86) {
    throw new Error('a mensagem de push é grande demais para um único registro');
  }
  const cifrador = createCipheriv('aes-128-gcm', chave, nonce);
  const cifrado = Buffer.concat([cifrador.update(corpo), cifrador.final(), cifrador.getAuthTag()]);

  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(TAMANHO_DO_REGISTRO);
  return Buffer.concat([salt, tamanho, Buffer.from([publicaDoServidor.length]), publicaDoServidor, cifrado]);
}

/** Só para o teste: HMAC-SHA256, usado na checagem dos vetores. */
export function hmacSha256(chave: Buffer, dados: Buffer): Buffer {
  return createHmac('sha256', chave).update(dados).digest();
}

/** Só para o teste: a chave pública correspondente a uma privada P-256 crua. */
export function publicaDe(privada: Buffer): Buffer {
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privada);
  return ecdh.getPublicKey();
}

/** Para a geração de chaves pela linha de comando. */
export function chavePublicaDeJwk(privada: string, publica: string): string {
  return b64u(Buffer.from(createPublicKey(chavePrivadaDe(privada, publica)).export({ format: 'der', type: 'spki' })));
}

/** Gera um par P-256 cru, para testes e para `gerarChavesVapid`. */
export function gerarParP256(): { privada: Buffer; publica: Buffer } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const privada = Buffer.from(jwk.d as string, 'base64url');
  return { privada, publica: publicaDe(privada) };
}
