import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { ENDERECO_DA_API } from '../src/api/cliente';
import { useApp } from '../src/estado';
import { Botao } from '../src/ui/Botao';
import { Cartao } from '../src/ui/Cartao';
import { Confirmacao } from '../src/ui/Confirmacao';
import { Tela } from '../src/ui/Tela';
import { CORES, TEXTO } from '../src/ui/estilo';

export default function Conta() {
  const { eu, condominio, sair } = useApp();
  const router = useRouter();
  const [perguntando, setPerguntando] = useState(false);
  const [saindo, setSaindo] = useState(false);

  return (
    <Tela titulo="Minha conta" rodape="Trocar senha, configurar o condomínio e ver a auditoria ficam no painel do computador.">
      <Cartao>
        <Text style={estilos.nome}>{eu?.nome ?? '—'}</Text>
        <Text style={estilos.detalhe}>{eu?.email ?? ''}</Text>
        {condominio != null ? <Text style={estilos.detalhe}>{condominio.nome}</Text> : null}
        <Text style={estilos.fraco}>Segunda etapa de segurança: {eu?.mfaAtivo === true ? 'ligada' : 'desligada'}</Text>
        <Text style={estilos.fraco}>Servidor: {ENDERECO_DA_API === '' ? 'não informado' : ENDERECO_DA_API}</Text>
      </Cartao>

      <Botao tipo="secundario" aoTocar={() => setPerguntando(true)}>
        Sair do aplicativo
      </Botao>

      <Confirmacao
        aberta={perguntando}
        titulo="Sair do aplicativo?"
        aviso="Você vai precisar digitar o e-mail, a senha e o código de seis números para entrar de novo."
        rotuloDoSim="Sim, sair"
        trabalhando={saindo}
        aoConfirmar={async () => {
          setSaindo(true);
          await sair();
          setSaindo(false);
          setPerguntando(false);
          router.replace('/entrar');
        }}
        aoCancelar={() => setPerguntando(false)}
      />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nome: { fontSize: TEXTO.titulo, fontWeight: '700', color: CORES.texto },
  detalhe: { fontSize: TEXTO.corpo, color: CORES.texto, marginTop: 6, lineHeight: 28 },
  fraco: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 10, lineHeight: 25 },
});
