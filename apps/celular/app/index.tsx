import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useApp } from '../src/estado';
import { CORES, ESPACO, TEXTO } from '../src/ui/estilo';

/** Decide, na abertura, se vai para o login ou direto para as abas. */
export default function Abertura() {
  const { pronto, entrou, ehDaPlataforma } = useApp();

  if (!pronto) {
    return (
      <View style={estilos.meio}>
        <ActivityIndicator size="large" color={CORES.principal} />
        <Text style={estilos.texto}>Abrindo o SmartGate…</Text>
      </View>
    );
  }
  if (!entrou) return <Redirect href="/entrar" />;
  // Conta da plataforma não tem papel em condomínio nenhum: as abas estariam
  // todas vazias e metade responderia 403. Ver app/plataforma.tsx.
  return <Redirect href={ehDaPlataforma ? '/plataforma' : '/(abas)/inicio'} />;
}

const estilos = StyleSheet.create({
  meio: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: CORES.fundo, padding: ESPACO },
  texto: { fontSize: TEXTO.destaque, color: CORES.texto, marginTop: ESPACO },
});
