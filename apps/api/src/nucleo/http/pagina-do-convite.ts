/**
 * A página que o link de convite abre.
 *
 * O síndico manda `https://<painel>/entrar/ABCD2345` no grupo do condomínio.
 * Quem clica pode estar em qualquer lugar: celular com o app instalado, celular
 * sem o app, ou computador. Esta página resolve os três — por isso o link aponta
 * para cá, e não direto para `smartgate://`, que em celular sem o app não faz
 * nada e parece link quebrado.
 *
 * Ela é HTML puro, servido pela própria API, por dois motivos: não depende de o
 * painel estar compilado, e não carrega JavaScript de lugar nenhum — é a página
 * que mais gente de fora vai abrir, e é a que menos precisa de código.
 *
 * **A página não consulta nada.** Ela não diz se o código existe, de quem é, nem
 * se ainda vale: só repassa o código para o aplicativo. Confirmar o código é
 * papel de `POST /condominios/por-codigo`, que exige conta e tem limite por
 * minuto. Se esta página respondesse "condomínio não encontrado", ela viraria o
 * verificador público de códigos que o resto do sistema evita.
 */

const ESCAPAR: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => ESCAPAR[c] ?? c);

/** Só letras e números: o código vem da URL, que é de quem clicou. */
export function codigoLimpo(bruto: string): string {
  return bruto.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function paginaDoConvite(codigo: string): string {
  const seguro = escapar(codigoLimpo(codigo));
  const comHifen = seguro.length === 8 ? `${seguro.slice(0, 4)}-${seguro.slice(4)}` : seguro;

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>SmartGate — entrar no meu condomínio</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 20px 48px;
    font: 19px/1.6 "Segoe UI", system-ui, -apple-system, Arial, sans-serif;
    color: #14181f; background: #f4f6f9;
  }
  main { max-width: 520px; margin: 0 auto; }
  h1 { font-size: 30px; line-height: 1.2; margin: 24px 0 8px; color: #10243e; }
  p { margin: 0 0 16px; }
  .codigo {
    display: block; background: #fff; border: 3px solid #10243e; border-radius: 12px;
    font: 700 40px/1.2 "Cascadia Mono", Consolas, monospace; letter-spacing: 6px;
    text-align: center; padding: 20px 10px; margin: 20px 0; color: #10243e;
    user-select: all;
  }
  a.botao, button.botao {
    display: block; width: 100%; min-height: 56px; border: 0; border-radius: 10px;
    background: #12603a; color: #fff; font-size: 21px; font-weight: 700;
    text-align: center; text-decoration: none; padding: 15px 16px; margin-bottom: 12px;
    cursor: pointer;
  }
  a.secundario { background: #fff; color: #14181f; border: 2px solid #ccd3dd; }
  .passos { background: #fff; border: 1px solid #ccd3dd; border-radius: 12px; padding: 20px; }
  .passos ol { margin: 0; padding-left: 24px; }
  .passos li { margin-bottom: 10px; }
  .fraco { color: #4c5564; font-size: 17px; }
</style>
</head>
<body>
<main>
  <h1>Entrar no meu condomínio</h1>
  <p>Este é o convite do seu condomínio para usar o SmartGate — o sistema que abre o portão pela placa do carro.</p>

  <p class="fraco">O seu código é:</p>
  <code class="codigo">${comHifen}</code>

  <a class="botao" href="smartgate://entrar/${seguro}">Abrir no aplicativo</a>

  <div class="passos">
    <p><strong>Ainda não tem o aplicativo?</strong></p>
    <ol>
      <li>Baixe o <strong>SmartGate</strong> na loja do seu celular.</li>
      <li>Toque em <strong>“Ainda não tenho conta”</strong> e crie a sua.</li>
      <li>Confirme o seu e-mail com o código de 6 números que chegar.</li>
      <li>Digite o código acima e escolha o seu apartamento.</li>
    </ol>
  </div>

  <p class="fraco" style="margin-top:24px">
    Não repasse este link para fora do condomínio: quem tem o código consegue se cadastrar como morador.
  </p>
</main>
</body>
</html>`;
}
