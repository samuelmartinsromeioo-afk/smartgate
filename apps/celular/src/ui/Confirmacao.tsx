import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Botao } from './Botao';
import { CORES, ESPACO, TEXTO } from './estilo';

/**
 * A confirmação antes de uma ação importante.
 *
 * Os botões levam o NOME DA AÇÃO ("Sim, aprovar" / "Não, voltar"), nunca
 * OK/Cancelar: numa caixa com OK e Cancelar, quem não leu o texto não sabe o
 * que o OK faz. E `aviso` diz o que vai acontecer — não repete a pergunta.
 *
 * Não é o Alert do sistema de propósito: o Alert não respeita o tamanho de letra
 * do aparelho e não deixa escrever o rótulo dos botões em português longo.
 */
export function Confirmacao({
  aberta,
  titulo,
  aviso,
  rotuloDoSim,
  aoConfirmar,
  aoCancelar,
  perigo = false,
  trabalhando = false,
}: {
  aberta: boolean;
  titulo: string;
  aviso: string;
  rotuloDoSim: string;
  aoConfirmar: () => void;
  aoCancelar: () => void;
  perigo?: boolean;
  trabalhando?: boolean;
}) {
  return (
    <Modal visible={aberta} transparent animationType="fade" onRequestClose={aoCancelar}>
      <View style={estilos.fundo}>
        <View style={estilos.caixa} accessibilityViewIsModal accessibilityLabel={titulo}>
          <ScrollView>
            <Text style={estilos.titulo}>{titulo}</Text>
            <Text style={estilos.aviso}>{aviso}</Text>
          </ScrollView>
          <Botao tipo={perigo ? 'perigo' : 'confirmar'} aoTocar={aoConfirmar} carregando={trabalhando}>
            {rotuloDoSim}
          </Botao>
          <Botao tipo="secundario" aoTocar={aoCancelar} desabilitado={trabalhando}>
            Não, voltar
          </Botao>
        </View>
      </View>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: ESPACO },
  caixa: { backgroundColor: CORES.cartao, borderRadius: 14, padding: ESPACO + 4, maxHeight: '85%' },
  titulo: { fontSize: TEXTO.titulo, fontWeight: '700', color: CORES.texto, marginBottom: 12 },
  aviso: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 8 },
});
