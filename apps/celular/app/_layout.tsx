import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ProvedorDoApp } from '../src/estado';
import { CORES, TEXTO } from '../src/ui/estilo';

export default function Raiz() {
  return (
    <SafeAreaProvider>
      <ProvedorDoApp>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: CORES.principal },
            headerTintColor: CORES.principalTexto,
            headerTitleStyle: { fontSize: TEXTO.destaque, fontWeight: '700' },
            headerBackTitle: 'Voltar',
            contentStyle: { backgroundColor: CORES.fundo },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="entrar" options={{ headerShown: false }} />
          <Stack.Screen name="criar-conta" options={{ headerShown: false }} />
          <Stack.Screen name="entrar-no-condominio" options={{ title: 'Meu condomínio' }} />
          <Stack.Screen name="avisos" options={{ title: 'Avisos' }} />
          <Stack.Screen name="(abas)" options={{ headerShown: false }} />
          <Stack.Screen name="historico" options={{ title: 'Quem passou' }} />
          <Stack.Screen name="emergencia" options={{ title: 'Emergência' }} />
          <Stack.Screen name="conta" options={{ title: 'Minha conta' }} />
          <Stack.Screen name="plataforma" options={{ headerShown: false }} />
        </Stack>
      </ProvedorDoApp>
    </SafeAreaProvider>
  );
}
