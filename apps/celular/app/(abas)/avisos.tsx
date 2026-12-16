import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useApp } from '../../src/estado';
import { quando } from '../../src/formato/texto';
import { usarLista } from '../../src/usarLista';
import { Vazio } from '../../src/ui/Cartao';
import { Tela } from '../../src/ui/Tela';
import { CORES, ESPACO, TEXTO } from '../../src/ui/estilo';

/**
 * A caixa de avisos. Por enquanto é AQUI que o síndico fica sabendo das coisas:
 * a notificação que chega sozinha (push) não funciona no Expo Go do Android e
 * entra depois do APK.
 */
export default function Avisos() {
  const { api } = useApp();
  const buscar = useCallback(() => api.avisos(), [api]);
  const { dados, carregando, erro, atualizar } = usarLista(buscar);
  const [marcando, setMarcando] = useState<string | null>(null);

  async function marcar(id: string): Promise<void> {
    setMarcando(id);
    try {
      await api.marcarAvisoLido(id);
      await atualizar();
    } finally {
      setMarcando(null);
    }
  }

  // Não lidos primeiro: é o que a pessoa abriu o app para ver.
  const lista = [...(dados ?? [])].sort((a, b) => {
    if ((a.lidaEm == null) !== (b.lidaEm == null)) return a.lidaEm == null ? -1 : 1;
    return b.criadaEm.localeCompare(a.criadaEm);
  });

  return (
    <Tela
      titulo="Avisos"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro}
      rodape="Enquanto o aplicativo não envia notificação sozinho, confira esta tela de vez em quando."
    >
      {lista.length === 0 && !carregando ? <Vazio>Nenhum aviso por enquanto.</Vazio> : null}

      {lista.map((a) => {
        const naoLido = a.lidaEm == null;
        return (
          <Pressable
            key={a.id}
            accessibilityRole="button"
            accessibilityLabel={`${naoLido ? 'Não lido. ' : ''}${a.titulo}. ${a.corpo}. ${quando(a.criadaEm)}.${naoLido ? ' Toque para marcar como lido.' : ''}`}
            disabled={!naoLido || marcando === a.id}
            onPress={() => void marcar(a.id)}
            style={({ pressed }) => [
              estilos.aviso,
              naoLido ? estilos.naoLido : null,
              a.prioridade === 'ALTA' && naoLido ? estilos.importante : null,
              pressed ? estilos.tocado : null,
            ]}
          >
            <View>
              <Text style={estilos.titulo}>{a.titulo}</Text>
              <Text style={estilos.corpo}>{a.corpo}</Text>
              <Text style={estilos.data}>{quando(a.criadaEm)}</Text>
              {naoLido ? <Text style={estilos.toque}>Toque para marcar como lido</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  aviso: {
    backgroundColor: CORES.cartao,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: CORES.borda,
    padding: ESPACO + 2,
    marginBottom: 12,
  },
  naoLido: { borderLeftWidth: 6, borderLeftColor: CORES.principal },
  importante: { borderLeftColor: CORES.perigo, backgroundColor: '#fdeaea' },
  tocado: { opacity: 0.85 },
  titulo: { fontSize: TEXTO.destaque, fontWeight: '700', color: CORES.texto, lineHeight: 30 },
  corpo: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginTop: 6 },
  data: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 8 },
  toque: { fontSize: TEXTO.minimo, color: CORES.principal, fontWeight: '700', marginTop: 10 },
});
