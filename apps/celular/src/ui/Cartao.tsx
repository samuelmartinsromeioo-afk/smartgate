import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CORES, ESPACO, TEXTO } from './estilo';

/** Cartão grande do Início. Tocável inteiro: alvo de toque do tamanho do cartão. */
export function CartaoDeNumero({
  numero,
  rotulo,
  aoTocar,
  destaque = false,
}: {
  numero: number | string;
  rotulo: string;
  aoTocar?: () => void;
  destaque?: boolean;
}) {
  const conteudo = (
    <>
      <Text style={[estilos.numero, destaque ? estilos.numeroDestaque : null]} maxFontSizeMultiplier={1.4}>
        {numero}
      </Text>
      <Text style={estilos.rotulo}>{rotulo}</Text>
    </>
  );
  if (aoTocar == null) {
    return (
      <View style={[estilos.cartao, destaque ? estilos.cartaoDestaque : null]} accessibilityLabel={`${numero} ${rotulo}`}>
        {conteudo}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${numero} ${rotulo}. Toque para abrir.`}
      onPress={aoTocar}
      style={({ pressed }) => [estilos.cartao, destaque ? estilos.cartaoDestaque : null, pressed ? estilos.tocado : null]}
    >
      {conteudo}
    </Pressable>
  );
}

export function Cartao({ titulo, children }: { titulo?: string; children: React.ReactNode }) {
  return (
    <View style={estilos.cartao}>
      {titulo != null ? <Text style={estilos.tituloDoCartao}>{titulo}</Text> : null}
      {children}
    </View>
  );
}

export function Aviso({ texto, tipo = 'atencao' }: { texto: string; tipo?: 'atencao' | 'erro' }) {
  return (
    <View style={[estilos.faixa, tipo === 'erro' ? estilos.faixaErro : null]} accessibilityRole="alert">
      <Text style={[estilos.textoDaFaixa, tipo === 'erro' ? estilos.textoDoErro : null]}>{texto}</Text>
    </View>
  );
}

export function Linha({ principal, secundario }: { principal: string; secundario?: string }) {
  return (
    <View style={estilos.linha} accessible accessibilityLabel={secundario != null ? `${principal}. ${secundario}` : principal}>
      <Text style={estilos.linhaPrincipal}>{principal}</Text>
      {secundario != null ? <Text style={estilos.linhaSecundaria}>{secundario}</Text> : null}
    </View>
  );
}

export function Vazio({ children }: { children: string }) {
  return <Text style={estilos.vazio}>{children}</Text>;
}

const estilos = StyleSheet.create({
  cartao: {
    backgroundColor: CORES.cartao,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: CORES.borda,
    padding: ESPACO + 2,
    marginBottom: 12,
  },
  cartaoDestaque: { borderColor: CORES.atencao, borderWidth: 3, backgroundColor: CORES.atencaoFundo },
  tocado: { opacity: 0.85 },
  numero: { fontSize: TEXTO.numeroGrande, fontWeight: '800', color: CORES.principal },
  numeroDestaque: { color: CORES.atencao },
  rotulo: { fontSize: TEXTO.destaque, color: CORES.texto, marginTop: 2, lineHeight: 30 },
  tituloDoCartao: { fontSize: TEXTO.destaque, fontWeight: '700', color: CORES.texto, marginBottom: 10 },
  faixa: { backgroundColor: CORES.atencaoFundo, borderLeftWidth: 5, borderLeftColor: CORES.atencao, padding: ESPACO, borderRadius: 8, marginBottom: 12 },
  faixaErro: { backgroundColor: '#fdeaea', borderLeftColor: CORES.perigo },
  textoDaFaixa: { fontSize: TEXTO.corpo, color: CORES.atencao, lineHeight: 27 },
  textoDoErro: { color: CORES.perigo },
  linha: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: CORES.borda },
  linhaPrincipal: { fontSize: TEXTO.destaque, color: CORES.texto, fontWeight: '600' },
  linhaSecundaria: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 4, lineHeight: 25 },
  vazio: { fontSize: TEXTO.corpo, color: CORES.textoFraco, paddingVertical: ESPACO, lineHeight: 27 },
});
