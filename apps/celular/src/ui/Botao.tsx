import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ALTURA_DO_BOTAO, CORES, ESPACO, TEXTO } from './estilo';

export type TipoDeBotao = 'principal' | 'confirmar' | 'perigo' | 'secundario';

/**
 * Botão grande, de largura cheia por padrão.
 *
 * `accessibilityLabel` cai para o próprio texto: é o que garante que TalkBack e
 * VoiceOver leiam alguma coisa mesmo quando quem escreveu a tela esqueceu.
 */
export function Botao({
  children,
  aoTocar,
  tipo = 'principal',
  desabilitado = false,
  rotulo,
  carregando = false,
}: {
  children: string;
  aoTocar: () => void;
  tipo?: TipoDeBotao;
  desabilitado?: boolean;
  rotulo?: string;
  carregando?: boolean;
}) {
  const inativo = desabilitado || carregando;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo ?? children}
      accessibilityState={{ disabled: inativo, busy: carregando }}
      disabled={inativo}
      onPress={aoTocar}
      style={({ pressed }) => [
        estilos.base,
        estilos[tipo],
        pressed && !inativo ? estilos.tocado : null,
        inativo ? estilos.inativo : null,
      ]}
    >
      <View style={estilos.conteudo}>
        <Text
          style={[estilos.texto, tipo === 'secundario' ? estilos.textoSecundario : null]}
          // A letra cresce com a do celular, mas para antes de virar uma palavra por linha.
          maxFontSizeMultiplier={1.6}
        >
          {carregando ? 'Aguarde…' : children}
        </Text>
      </View>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  base: {
    minHeight: ALTURA_DO_BOTAO,
    borderRadius: 10,
    justifyContent: 'center',
    paddingHorizontal: ESPACO,
    paddingVertical: 12,
    width: '100%',
    marginTop: 12,
  },
  conteudo: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  principal: { backgroundColor: CORES.principal },
  confirmar: { backgroundColor: CORES.confirmar },
  perigo: { backgroundColor: CORES.perigo },
  secundario: { backgroundColor: CORES.cartao, borderWidth: 2, borderColor: CORES.borda },
  tocado: { opacity: 0.85 },
  inativo: { opacity: 0.5 },
  texto: { color: CORES.principalTexto, fontSize: TEXTO.destaque, fontWeight: '700', textAlign: 'center' },
  textoSecundario: { color: CORES.texto },
});
