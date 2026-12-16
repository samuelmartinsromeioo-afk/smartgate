/**
 * Buscar uma lista, com carregando/erro/atualizar. Toda tela de lista usa isto,
 * e é o que garante que todas tratem falha do mesmo jeito.
 */
import { useCallback, useEffect, useState } from 'react';

import { ErroDaApi } from './api/erros';

export function usarLista<T>(buscar: () => Promise<T>) {
  const [dados, setDados] = useState<T | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const atualizar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await buscar());
    } catch (e: unknown) {
      setErro(e instanceof ErroDaApi ? e.message : 'Não foi possível carregar. Toque em Atualizar.');
    } finally {
      setCarregando(false);
    }
  }, [buscar]);

  useEffect(() => {
    void atualizar();
  }, [atualizar]);

  return { dados, carregando, erro, atualizar };
}
