import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * Cifra de campos sensíveis em repouso (AES-256-GCM).
 *
 * Usada no segredo do 2FA e no CPF e telefone: quem obtiver uma cópia do banco
 * (backup extraviado, réplica mal configurada, injeção de SQL) lê só texto
 * cifrado. A chave fica fora do banco, em CHAVE_DE_CIFRA.
 *
 * Formato: `v1:<iv>:<tag>:<conteúdo>`, tudo em base64url. GCM autentica o
 * conteúdo: um valor adulterado no banco não decifra (erro), em vez de virar
 * lixo silencioso. O IV é aleatório a cada cifragem — o mesmo CPF cifrado duas
 * vezes dá textos diferentes; para busca e unicidade existe o índice cego.
 *
 * Valor sem o prefixo é texto puro de antes da cifra e é devolvido como está,
 * para a migração poder ser feita aos poucos (`npm run seguranca:cifrar`).
 */

const PREFIXO = 'v1:';
const ALGORITMO = 'aes-256-gcm';

export class Cifra {
  private readonly chaveDoIndice: Buffer;

  constructor(private readonly chave: Buffer) {
    if (chave.length !== 32) throw new RangeError('A chave da cifra precisa de 32 bytes.');
    // Chave própria para o índice cego, derivada da principal: o índice não
    // pode servir de atalho para a cifra, nem a cifra para o índice.
    this.chaveDoIndice = createHmac('sha256', chave).update('smartgate:indice-cego:v1').digest();
  }

  /** Lê CHAVE_DE_CIFRA (32 bytes em base64 ou base64url). */
  static daChave(base64: string): Cifra {
    return new Cifra(Buffer.from(base64.trim(), 'base64'));
  }

  cifrar(texto: string): string {
    const iv = randomBytes(12);
    const cifrador = createCipheriv(ALGORITMO, this.chave, iv);
    const conteudo = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
    const tag = cifrador.getAuthTag();
    return `${PREFIXO}${iv.toString('base64url')}:${tag.toString('base64url')}:${conteudo.toString('base64url')}`;
  }

  decifrar(valor: string): string {
    if (!Cifra.estaCifrado(valor)) return valor;
    const [iv, tag, conteudo] = valor.slice(PREFIXO.length).split(':');
    if (iv == null || tag == null || conteudo == null) throw new Error('Valor cifrado malformado.');
    const decifrador = createDecipheriv(ALGORITMO, this.chave, Buffer.from(iv, 'base64url'));
    decifrador.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decifrador.update(Buffer.from(conteudo, 'base64url')), decifrador.final()]).toString('utf8');
  }

  /** Nulo continua nulo; o resto, cifrado (sem cifrar duas vezes). */
  cifrarOpcional(texto: string | null | undefined): string | null {
    if (texto == null) return null;
    return Cifra.estaCifrado(texto) ? texto : this.cifrar(texto);
  }

  decifrarOpcional(valor: string | null | undefined): string | null {
    return valor == null ? null : this.decifrar(valor);
  }

  /**
   * Índice cego: HMAC determinístico do valor. Permite buscar e exigir
   * unicidade ("este CPF já tem conta?") sem guardar o valor legível — e,
   * sem a chave, não dá para testar CPFs contra o índice.
   */
  indiceCego(valor: string): string {
    return createHmac('sha256', this.chaveDoIndice).update(valor).digest('base64url');
  }

  static estaCifrado(valor: string): boolean {
    return valor.startsWith(PREFIXO);
  }
}
