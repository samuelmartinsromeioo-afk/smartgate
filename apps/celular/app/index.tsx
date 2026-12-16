import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useApp } from '../src/estado';
import { CORES, ESPACO, TEXTO } from '../src/ui/estilo';

/** Decide, na abertura, se vai para o login ou direto para as abas. */
export default function Abertura() {
  const { pronto, entrou } = useApp();

  if (!pronto) {
    return (
      <View style={estilos.meio}>
        <ActivityIndicator size="large" color={CORES.principal} />
        <Text style={estilos.texto}>Abrindo o SmartGate…</Text>
      </View>
    );
  }
  return <Redirect href={entrou ? '/(abas)/inicio' : '/entrar'} />;
}

const estilos = StyleSheet.create({
  meio: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: CORES.fundo, padding: ESPACO },
  texto: { fontSize: TEXTO.destaque, color: CORES.texto, marginTop: ESPACO },
});
