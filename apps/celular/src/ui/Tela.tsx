import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Aviso } from './Cartao';
import { Botao } from './Botao';
import { CORES, ESPACO, TEXTO } from './estilo';

/**
 * A moldura de toda tela de lista.
 *
 * Tem "puxar para atualizar" E um botão "Atualizar": o gesto é invisível para
 * quem não sabe que ele existe, e esse é justamente o público deste app. Nada
 * aqui depende de arrastar para o lado nem de segurar o dedo.
 */
export function Tela({
  titulo,
  children,
  aoAtualizar,
  carregando = false,
  erro = null,
  rodape,
}: {
  titulo: string;
  children: React.ReactNode;
  aoAtualizar?: () => void;
  carregando?: boolean;
  erro?: string | null;
  rodape?: string;
}) {
  return (
    <ScrollView
      style={estilos.fundo}
      contentContainerStyle={estilos.conteudo}
      refreshControl={
        aoAtualizar != null ? <RefreshControl refreshing={carregando} onRefresh={aoAtualizar} /> : undefined
      }
    >
      <Text style={estilos.titulo} accessibilityRole="header">
        {titulo}
      </Text>

      {erro != null ? <Aviso texto={erro} tipo="erro" /> : null}
      {children}

      {aoAtualizar != null ? (
        <Botao tipo="secundario" aoTocar={aoAtualizar} carregando={carregando} rotulo="Atualizar esta tela">
          Atualizar
        </Botao>
      ) : null}

      {rodape != null ? (
        <View style={estilos.rodape}>
          <Text style={estilos.textoDoRodape}>{rodape}</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: CORES.fundo },
  conteudo: { padding: ESPACO, paddingBottom: 48 },
  titulo: { fontSize: TEXTO.titulo, fontWeight: '800', color: CORES.texto, marginBottom: ESPACO },
  rodape: { marginTop: 28, paddingTop: 16, borderTopWidth: 1, borderTopColor: CORES.borda },
  textoDoRodape: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26 },
});
