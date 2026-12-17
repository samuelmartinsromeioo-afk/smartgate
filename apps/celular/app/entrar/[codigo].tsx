/**
 * O que acontece quando a pessoa toca no link do síndico.
 *
 * `smartgate://entrar/ABCD2345` — a página web do convite abre isto, e o código
 * chega pronto. A tela não pergunta o código de novo: ela já confirma o nome do
 * condomínio, que é o passo que importa (ver entrar-no-condominio.tsx).
 *
 * Se a pessoa ainda não entrou na conta, o código é guardado e ela é levada
 * para o login — senão o convite se perderia no meio do caminho e ela teria de
 * procurar o link de novo no grupo.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';

import { guardarConvite } from '../../src/convite';
import { useApp } from '../../src/estado';

export default function PeloLink() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const { pronto, entrou } = useApp();

  if (typeof codigo === 'string' && codigo !== '') guardarConvite(codigo);
  if (!pronto) return null;
  return <Redirect href={entrou ? '/entrar-no-condominio' : '/entrar'} />;
}
