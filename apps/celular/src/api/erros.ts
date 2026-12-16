/**
 * Erro vira frase que diz O QUE FAZER. Nunca código, nunca "HTTP 503".
 *
 * A API devolve `{codigo, mensagem}`: o `codigo` é para o programa e a
 * `mensagem` é escrita para a pessoa (ver docs/29-api.md). Então, quando ela
 * vem, é ela que aparece. O que este arquivo resolve são os casos em que não
 * vem mensagem nenhuma: rede caída, servidor fora do ar, sessão vencida.
 */

export class ErroDaApi extends Error {
  constructor(
    /** Frase pronta para a tela. */
    message: string,
    readonly status: number | null,
    readonly codigo: string | null,
    /** Se adianta oferecer "Tentar de novo". */
    readonly podeTentarDeNovo: boolean,
  ) {
    super(message);
    this.name = 'ErroDaApi';
  }
}

export const SEM_INTERNET = 'Sem internet. Confira o Wi-Fi e toque em Tentar de novo.';
export const SESSAO_VENCIDA = 'Sua sessão terminou por segurança. Entre de novo.';

export function erroDeRede(): ErroDaApi {
  return new ErroDaApi(SEM_INTERNET, null, null, true);
}

/** Traduz a resposta em frase. `mensagem` da API, quando existe, ganha. */
export function erroDaResposta(status: number, corpo: unknown): ErroDaApi {
  const c = typeof corpo === 'object' && corpo != null ? (corpo as Record<string, unknown>) : {};
  const codigo = typeof c.codigo === 'string' ? c.codigo : null;
  const daApi = typeof c.mensagem === 'string' && c.mensagem.trim() !== '' ? c.mensagem.trim() : null;

  if (status === 401) return new ErroDaApi(daApi ?? SESSAO_VENCIDA, status, codigo, false);
  if (status === 403) {
    return new ErroDaApi(daApi ?? 'Você não tem permissão para isso. Fale com quem administra o sistema.', status, codigo, false);
  }
  if (status === 404) return new ErroDaApi(daApi ?? 'Isto não existe mais. Toque em Atualizar.', status, codigo, true);
  if (status === 429) {
    return new ErroDaApi('Muitas tentativas seguidas. Espere um minuto e tente de novo.', status, codigo, true);
  }
  if (status >= 500) {
    // Aqui a mensagem da API não serve: 500 é falha nossa, e o texto dela é técnico.
    return new ErroDaApi('O sistema está fora do ar neste momento. Tente de novo em alguns minutos.', status, codigo, true);
  }
  return new ErroDaApi(daApi ?? 'Não foi possível concluir. Tente de novo.', status, codigo, true);
}
