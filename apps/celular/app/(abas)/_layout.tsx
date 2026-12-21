import { Ionicons } from '@expo/vector-icons';
import { Redirect, Tabs } from 'expo-router';

import { useApp } from '../../src/estado';
import { CORES, TEXTO } from '../../src/ui/estilo';

/**
 * O ícone da aba usa a NOSSA paleta, e não a cor que o navegador injeta: o tipo
 * dela aceita número (cor já processada), que o Ionicons não recebe, e o
 * contraste das abas é coisa que este app decide, não herda.
 */
const icone =
  (nome: React.ComponentProps<typeof Ionicons>['name']) =>
  ({ focused, size }: { focused: boolean; size: number }) => (
    <Ionicons name={nome} color={focused ? CORES.principal : CORES.textoFraco} size={size} />
  );

/**
 * Quatro abas, nunca mais: com cinco, o rótulo encolhe e some. Todas têm ÍCONE
 * E TEXTO — ícone sozinho é adivinhação.
 *
 * Emergência e Histórico ficam FORA daqui, alcançáveis pelo Início. Botão de
 * emergência numa barra fixa é tocado sem querer.
 */
export default function Abas() {
  const { pronto, entrou, ehGestao, ehDaPlataforma } = useApp();
  if (pronto && !entrou) return <Redirect href="/entrar" />;
  // Mesmo desvio da abertura: quem voltar para cá pelo histórico não cai em
  // abas vazias.
  if (pronto && ehDaPlataforma) return <Redirect href="/plataforma" />;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: CORES.principal },
        headerTintColor: CORES.principalTexto,
        headerTitleStyle: { fontSize: TEXTO.destaque, fontWeight: '700' },
        tabBarActiveTintColor: CORES.principal,
        tabBarInactiveTintColor: CORES.textoFraco,
        tabBarLabelStyle: { fontSize: 14, fontWeight: '700', paddingBottom: 2 },
        tabBarStyle: { height: 68, paddingTop: 6, borderTopWidth: 1, borderTopColor: CORES.borda },
      }}
    >
      <Tabs.Screen
        name="inicio"
        options={{ title: 'Início', tabBarIcon: icone('home') }}
      />
      <Tabs.Screen
        name="carros"
        options={{ title: 'Carros', tabBarIcon: icone('car') }}
      />
      <Tabs.Screen
        name="visitantes"
        options={{ title: 'Visitantes', tabBarIcon: icone('people') }}
      />
      {/*
        A quarta aba muda com o papel, e as duas continuam sendo QUATRO:
        com cinco, o rótulo encolhe e some, que é o contrário do que este app é.

        Para o síndico, Moradores — porque aprovar cadastro é ação, e ação
        merece aba. Ele chega nos avisos pelo sino do Início.
        Para o morador, Avisos — ele não tem o que aprovar.
      */}
      <Tabs.Screen
        name="moradores"
        options={{
          title: 'Moradores',
          tabBarIcon: icone('people-circle'),
          href: ehGestao ? '/(abas)/moradores' : null,
        }}
      />
      <Tabs.Screen
        name="avisos"
        options={{
          title: 'Avisos',
          tabBarIcon: icone('notifications'),
          href: ehGestao ? null : '/(abas)/avisos',
        }}
      />
    </Tabs>
  );
}
