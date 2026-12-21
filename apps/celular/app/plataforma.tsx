/**
 * A tela de quem entrou com conta da plataforma.
 *
 * Este aplicativo é do condomínio: síndico e morador. Conta de plataforma
 * (superadministrador ou suporte) **não tem papel em condomínio nenhum**, de
 * propósito — é o menor privilégio descrito em `docs/30`. Então todas as telas
 * daqui responderiam 403 para ela.
 *
 * Antes o aplicativo mostrava as abas assim mesmo, e o Início pedia para
 * "entrar no seu condomínio" — o que, para quem administra a plataforma, é um
 * convite sem sentido. A pessoa tocava em Carros, não acontecia nada, e
 * concluía que o aplicativo estava quebrado.
 *
 * Então em vez de abas vazias, uma tela que diz o que é e para onde ir.
 */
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

export default function Plataforma() {
  const { eu, sair } = useApp();
  const router = useRouter();
  const [perguntando, setPerguntando] = useState(false);
  const [saindo, setSaindo] = useState(false);

  return (
    <Tela titulo="Conta da plataforma">
      <Cartao>
        <Text style={estilos.nome}>{eu?.nome ?? ''}</Text>
        <Text style={estilos.detalhe}>{eu?.email ?? ''}</Text>
      </Cartao>

      <Cartao titulo="Este aplicativo é do condomínio">
        <Text style={estilos.texto}>
          A sua conta administra a <Text style={estilos.negrito}>plataforma</Text>: criar condomínios, cadastrar quem
          administra cada um e instalar os servidores das guaritas.
        </Text>
        <Text style={estilos.texto}>
          Nada disso se faz pelo celular, e é de propósito: a sua conta não tem acesso ao cadastro de nenhum
          condomínio — nem morador, nem placa, nem quem entrou e a que horas.
        </Text>
        <Text style={estilos.texto}>
          Abra o painel no computador:
        </Text>
        <Text style={estilos.endereco} selectable>
          {ENDERECO_DA_API === '' ? 'o endereço do sistema' : ENDERECO_DA_API}
        </Text>
      </Cartao>

      <Cartao titulo="Também é síndico de algum condomínio?">
        <Text style={estilos.texto}>
          Se for, peça a quem administra aquele condomínio para lhe dar o papel de síndico lá. Aí este aplicativo passa
          a mostrar as telas dele.
        </Text>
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
  detalhe: { fontSize: TEXTO.corpo, color: CORES.textoFraco, marginTop: 6 },
  texto: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 12 },
  negrito: { fontWeight: '700' },
  endereco: { fontSize: TEXTO.destaque, fontWeight: '700', color: CORES.principal, paddingVertical: 8 },
});
