/**
 * Dublê do expo-secure-store para os testes de lógica.
 *
 * O módulo de verdade carrega o runtime do Expo (`__DEV__`, ponte nativa) e não
 * sobe no Node. Trocar só ESTE módulo deixa o resto do código sob teste — o
 * `Sessao` continua sendo o de produção, com o cofre injetado, que é justamente
 * o que os testes de renovação precisam exercitar.
 */
const guardado = new Map<string, string>();

export async function getItemAsync(chave: string): Promise<string | null> {
  return guardado.get(chave) ?? null;
}
export async function setItemAsync(chave: string, valor: string): Promise<void> {
  guardado.set(chave, valor);
}
export async function deleteItemAsync(chave: string): Promise<void> {
  guardado.delete(chave);
}
