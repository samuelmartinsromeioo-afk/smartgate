/**
 * O QR code do convite, gerado **aqui dentro**.
 *
 * Antes o painel montava uma `<img>` apontando para `api.qrserver.com`, com o
 * código do condomínio na URL. Isso mandava para um servidor de terceiro um
 * código que é **segredo de acesso** — basta ele para alguém se cadastrar como
 * morador — e deixava esse código no log de acesso daquele serviço, de todo
 * condomínio que o sistema atendesse, para sempre.
 *
 * Tentei escrever o codificador à mão para não ter dependência nenhuma. Não
 * funcionou: os QR gerados não eram legíveis por leitor nenhum, e QR tem
 * armadilha demais (informação de formato, máscara, ordem de colocação dos
 * dados, Reed-Solomon) para valer a pena insistir num caminho em que um erro
 * silencioso vira um mural impresso que ninguém consegue ler.
 *
 * Então: biblioteca local e testada. O problema que importava era a rede, e
 * esse está resolvido — nada sai daqui.
 *
 * SVG, e não PNG, porque QR de mural é impresso grande e SVG não borra.
 */
import { toString as qrParaTexto } from 'qrcode';

/**
 * Nível de correção de erro **M** (~15%): o meio-termo da especificação, e o
 * certo para papel colado em mural, que amassa e suja. Nível alto incharia o
 * desenho sem necessidade para 8 caracteres.
 */
const CORRECAO = 'M' as const;

export async function qrSvg(texto: string): Promise<string> {
  return qrParaTexto(texto, {
    type: 'svg',
    errorCorrectionLevel: CORRECAO,
    // Borda de 4 módulos é o mínimo da especificação; sem ela, leitor nenhum
    // encontra o código.
    margin: 4,
    color: { dark: '#000000ff', light: '#ffffffff' },
  });
}
