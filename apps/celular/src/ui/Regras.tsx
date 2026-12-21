import { StyleSheet, Text, View } from 'react-native';

import { Cartao } from './Cartao';
import { CORES, TEXTO } from './estilo';
import { QUEM_MUDA } from '../regras';

/**
 * As regras do condomínio, na tela em que cada uma vale.
 *
 * Não é `Aviso`: aviso tem `accessibilityRole="alert"`, e leitor de tela
 * anuncia alerta interrompendo o que a pessoa está fazendo. Isto aqui é
 * informação calma, para ler quando precisar — a mesma razão de não ter cor de
 * atenção nem ícone.
 *
 * Cada frase é um `Text` próprio, e não um parágrafo só com pontos: o TalkBack
 * lê frase a frase e a pessoa pode parar no meio.
 */
export function Regras({ frases }: { frases: readonly string[] }) {
  return (
    <Cartao titulo="As regras daqui">
      <View style={estilos.lista}>
        {frases.map((f) => (
          <Text key={f} style={estilos.frase}>
            {f}
          </Text>
        ))}
      </View>
      <Text style={estilos.rodape}>{QUEM_MUDA}</Text>
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  lista: { gap: 10 },
  frase: {
    fontSize: TEXTO.corpo,
    color: CORES.texto,
    lineHeight: 28,
    borderLeftWidth: 4,
    borderLeftColor: CORES.borda,
    paddingLeft: 12,
  },
  rodape: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 12 },
});
