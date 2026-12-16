import { useCallback } from 'react';

import { useApp } from '../src/estado';
import { oQueAconteceu, placa as formatarPlaca, quando } from '../src/formato/texto';
import { mapearUnidades, rotuloDaUnidade } from '../src/unidades';
import { usarLista } from '../src/usarLista';
import { Cartao, Linha, Vazio } from '../src/ui/Cartao';
import { Tela } from '../src/ui/Tela';

/** Quem passou, hoje e ontem. Lista simples, uma passagem por linha. */
export default function Historico() {
  const { api, condominio } = useApp();
  const id = condominio?.id ?? '';

  const buscar = useCallback(async () => {
    if (id === '') return { passagens: [], unidades: mapearUnidades([]) };
    const [passagens, unidades] = await Promise.all([api.passagens(id, 80), api.unidades(id).catch(() => [])]);
    return { passagens, unidades: mapearUnidades(unidades) };
  }, [api, id]);
  const { dados, carregando, erro, atualizar } = usarLista(buscar);

  const agora = new Date();
  const ontemCedo = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1).getTime();
  const passagens = (dados?.passagens ?? []).filter((p) => new Date(p.ocorridoEm).getTime() >= ontemCedo);

  const deHoje = passagens.filter((p) => quando(p.ocorridoEm, agora).startsWith('hoje'));
  const deOntem = passagens.filter((p) => quando(p.ocorridoEm, agora).startsWith('ontem'));

  const linha = (p: (typeof passagens)[number]) => (
    <Linha
      key={p.id}
      principal={`${p.placa != null ? formatarPlaca(p.placa) : 'sem placa lida'} — ${oQueAconteceu(p.acao, p.sentido)}`}
      secundario={`${quando(p.ocorridoEm, agora)}${p.unidadeId != null ? ` · ${rotuloDaUnidade(dados?.unidades ?? mapearUnidades([]), p.unidadeId)}` : ''}`}
    />
  );

  return (
    <Tela
      titulo="Quem passou"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro}
      rodape="Aqui aparecem as passagens de hoje e de ontem. O histórico completo, com busca e planilha, fica no painel do computador."
    >
      {passagens.length === 0 && !carregando ? <Vazio>Nenhuma passagem registrada hoje nem ontem.</Vazio> : null}

      {deHoje.length > 0 ? <Cartao titulo={`Hoje (${deHoje.length})`}>{deHoje.map(linha)}</Cartao> : null}
      {deOntem.length > 0 ? <Cartao titulo={`Ontem (${deOntem.length})`}>{deOntem.map(linha)}</Cartao> : null}
    </Tela>
  );
}
