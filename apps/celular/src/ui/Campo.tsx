import { StyleSheet, Text, TextInput, View } from 'react-native';

import { ALTURA_DO_BOTAO, CORES, TEXTO } from './estilo';

/** Campo de texto com rótulo visível — nunca só placeholder: ele some ao digitar. */
export function Campo({
  rotulo,
  valor,
  aoMudar,
  tipo = 'texto',
  dica,
  autoFoco = false,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: 'texto' | 'email' | 'senha' | 'codigo';
  dica?: string;
  autoFoco?: boolean;
}) {
  return (
    <View style={estilos.volta}>
      <Text style={estilos.rotulo}>{rotulo}</Text>
      <TextInput
        accessibilityLabel={rotulo}
        value={valor}
        onChangeText={aoMudar}
        autoFocus={autoFoco}
        style={[estilos.campo, tipo === 'codigo' ? estilos.codigo : null]}
        keyboardType={tipo === 'email' ? 'email-address' : tipo === 'codigo' ? 'number-pad' : 'default'}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={tipo === 'senha'}
        textContentType={tipo === 'senha' ? 'password' : tipo === 'email' ? 'emailAddress' : 'none'}
        maxLength={tipo === 'codigo' ? 8 : undefined}
        maxFontSizeMultiplier={1.5}
      />
      {dica != null ? <Text style={estilos.dica}>{dica}</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  volta: { marginBottom: 14 },
  rotulo: { fontSize: TEXTO.corpo, fontWeight: '600', color: CORES.texto, marginBottom: 6 },
  campo: {
    minHeight: ALTURA_DO_BOTAO,
    borderWidth: 2,
    borderColor: CORES.borda,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: TEXTO.destaque,
    color: CORES.texto,
    backgroundColor: CORES.cartao,
  },
  codigo: { letterSpacing: 8, textAlign: 'center', fontSize: 30 },
  dica: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 6, lineHeight: 25 },
});
