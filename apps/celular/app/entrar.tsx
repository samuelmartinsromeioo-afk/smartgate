/**
 * Entrar. Três passos, e o do meio é o que quase ninguém acerta.
 *
 * 1. e-mail e senha
 * 2. PRIMEIRO ACESSO: o QR code não serve, porque o aplicativo autenticador
 *    está NESTE celular — não há segunda tela para apontar a câmera. Então aqui
 *    tem um botão que abre o autenticador direto (otpauth://) e um que copia a
 *    chave, para colar à mão. Depois, os códigos de recuperação aparecem UMA
 *    vez, em tela cheia.
 * 3. o código de seis dígitos
 *
 * O segundo fator é obrigatório para síndico e NÃO é enfraquecido aqui: quem
 * decide é a API, que responde `CONFIGURAR_MFA` e não entrega token sem o
 * código. Este arquivo só torna o passo possível de cumprir num celular só.
 */
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErroDaApi } from '../src/api/erros';
import { useApp } from '../src/estado';
import { Aviso, Cartao } from '../src/ui/Cartao';
import { Botao } from '../src/ui/Botao';
import { Campo } from '../src/ui/Campo';
import { CORES, ESPACO, TEXTO } from '../src/ui/estilo';

type Passo = 'SENHA' | 'CODIGO' | 'PRIMEIRO_ACESSO' | 'GUARDE_OS_CODIGOS';

export default function Entrar() {
  const { api, cliente, carregarQuemSou, semEndereco } = useApp();
  // Depois de entrar, quem decide para onde ir é a tela de abertura: ela já
  // sabe distinguir conta de plataforma de conta de condomínio.
  const router = useRouter();

  const [passo, setPasso] = useState<Passo>('SENHA');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [desafio, setDesafio] = useState('');
  const [segredo, setSegredo] = useState('');
  const [urlDoAutenticador, setUrlDoAutenticador] = useState('');
  const [codigosDeRecuperacao, setCodigosDeRecuperacao] = useState<string[]>([]);
  const [copiado, setCopiado] = useState(false);
  const [trabalhando, setTrabalhando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const falhou = (e: unknown) =>
    setErro(e instanceof ErroDaApi ? e.message : 'Não foi possível entrar. Tente de novo.');

  async function tentar<T>(acao: () => Promise<T>, depois: (r: T) => Promise<void> | void): Promise<void> {
    setTrabalhando(true);
    setErro(null);
    try {
      await depois(await acao());
    } catch (e: unknown) {
      falhou(e);
    } finally {
      setTrabalhando(false);
    }
  }

  const entrarComSenha = () =>
    tentar(
      () => api.entrar(email.trim(), senha),
      async (r) => {
        if (r.etapa === 'PRONTO') {
          await cliente.sessao.entrou({ acesso: r.acesso, renovacao: r.renovacao });
          await carregarQuemSou();
          router.replace('/');
          return;
        }
        setDesafio(r.desafio);
        setSenha('');
        if (r.etapa === 'MFA') {
          setPasso('CODIGO');
          return;
        }
        // CONFIGURAR_MFA: busca o segredo para o autenticador deste celular.
        const inicio = await api.comecarSegundaEtapa(r.desafio);
        setSegredo(inicio.segredo);
        setUrlDoAutenticador(inicio.url);
        setPasso('PRIMEIRO_ACESSO');
      },
    );

  const confirmarCodigo = () =>
    tentar(
      () => api.confirmarCodigo(desafio, codigo.trim()),
      async (r) => {
        if (r.etapa !== 'PRONTO') {
          setErro('Código não aceito. Confira o número no aplicativo autenticador e tente de novo.');
          return;
        }
        await cliente.sessao.entrou({ acesso: r.acesso, renovacao: r.renovacao });
        await carregarQuemSou();
        router.replace('/');
      },
    );

  const ligarSegundaEtapa = () =>
    tentar(
      () => api.ligarSegundaEtapa(desafio, codigo.trim()),
      async (r) => {
        await cliente.sessao.entrou({ acesso: r.acesso, renovacao: r.renovacao });
        setCodigosDeRecuperacao(r.codigosDeRecuperacao);
        setPasso('GUARDE_OS_CODIGOS');
      },
    );

  const copiar = async (texto: string) => {
    await Clipboard.setStringAsync(texto);
    setCopiado(true);
  };

  return (
    <ScrollView style={estilos.fundo} contentContainerStyle={estilos.conteudo}>
      <Text style={estilos.marca}>SmartGate</Text>

      {semEndereco ? (
        <Aviso
          tipo="erro"
          texto="O aplicativo não sabe o endereço do servidor. Quem instalou precisa informar o endereço da API."
        />
      ) : null}
      {erro != null ? <Aviso texto={erro} tipo="erro" /> : null}

      {passo === 'SENHA' ? (
        <Cartao titulo="Entrar">
          <Campo rotulo="Seu e-mail" valor={email} aoMudar={setEmail} tipo="email" autoFoco />
          <Campo rotulo="Sua senha" valor={senha} aoMudar={setSenha} tipo="senha" />
          <Botao
            tipo="confirmar"
            aoTocar={entrarComSenha}
            carregando={trabalhando}
            desabilitado={email.trim() === '' || senha === '' || semEndereco}
          >
            Entrar
          </Botao>
          <Botao tipo="secundario" aoTocar={() => router.push('/criar-conta')} desabilitado={trabalhando}>
            Ainda não tenho conta
          </Botao>
          <Text style={estilos.ajuda}>
            Esqueceu a senha? Abra o painel no computador e use “Esqueci minha senha”. Por segurança, isso não é
            feito pelo celular.
          </Text>
        </Cartao>
      ) : null}

      {passo === 'CODIGO' ? (
        <Cartao titulo="Código de seis números">
          <Text style={estilos.explicacao}>
            Abra o seu aplicativo autenticador e digite o número que aparece para o SmartGate. Ele troca a cada 30
            segundos.
          </Text>
          <Campo rotulo="Código" valor={codigo} aoMudar={setCodigo} tipo="codigo" autoFoco dica="Também aceita um código de recuperação." />
          <Botao tipo="confirmar" aoTocar={confirmarCodigo} carregando={trabalhando} desabilitado={codigo.trim().length < 6}>
            Confirmar
          </Botao>
          <Botao tipo="secundario" aoTocar={() => { setPasso('SENHA'); setCodigo(''); setErro(null); }} desabilitado={trabalhando}>
            Voltar
          </Botao>
        </Cartao>
      ) : null}

      {passo === 'PRIMEIRO_ACESSO' ? (
        <Cartao titulo="Primeiro acesso: ligue a segunda etapa">
          <Text style={estilos.explicacao}>
            Para a sua conta ficar protegida, além da senha é preciso um número que muda sozinho, de um aplicativo
            autenticador. Como você está no celular, não há QR code para apontar a câmera: use um dos botões abaixo.
          </Text>

          <Botao
            aoTocar={() => void Linking.openURL(urlDoAutenticador).catch(() => setErro('Não encontrei um aplicativo autenticador instalado. Instale o Google Authenticator e volte aqui, ou use o botão Copiar a chave.'))}
            rotulo="Abrir o meu aplicativo autenticador e cadastrar o SmartGate"
          >
            Abrir meu aplicativo autenticador
          </Botao>
          <Botao tipo="secundario" aoTocar={() => void copiar(segredo)} rotulo="Copiar a chave para colar no autenticador">
            {copiado ? 'Chave copiada!' : 'Copiar a chave'}
          </Botao>
          <Text style={estilos.ajuda}>
            Se não tiver um autenticador, instale o Google Authenticator pela loja do celular. Depois volte aqui e
            toque em “Abrir meu aplicativo autenticador”.
          </Text>

          <View style={estilos.separador} />
          <Text style={estilos.explicacao}>Agora digite o número que apareceu lá:</Text>
          <Campo rotulo="Código" valor={codigo} aoMudar={setCodigo} tipo="codigo" />
          <Botao tipo="confirmar" aoTocar={ligarSegundaEtapa} carregando={trabalhando} desabilitado={codigo.trim().length < 6}>
            Ligar a segunda etapa
          </Botao>
        </Cartao>
      ) : null}

      {passo === 'GUARDE_OS_CODIGOS' ? (
        <Cartao titulo="Guarde estes códigos agora">
          <Aviso texto="Esta tela aparece UMA ÚNICA VEZ. Estes códigos são o seu jeito de entrar se perder o celular. Anote no papel e guarde em lugar seguro." />
          <View style={estilos.codigos}>
            {codigosDeRecuperacao.map((c) => (
              <Text key={c} style={estilos.codigoDeRecuperacao} selectable>
                {c}
              </Text>
            ))}
          </View>
          <Botao tipo="secundario" aoTocar={() => void copiar(codigosDeRecuperacao.join('\n'))}>
            {copiado ? 'Códigos copiados!' : 'Copiar os códigos'}
          </Botao>
          <Botao
            tipo="confirmar"
            aoTocar={async () => {
              await carregarQuemSou();
              router.replace('/');
            }}
          >
            Já guardei. Continuar
          </Botao>
        </Cartao>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: CORES.fundo },
  conteudo: { padding: ESPACO, paddingTop: 56, paddingBottom: 48 },
  marca: { fontSize: 36, fontWeight: '800', color: CORES.principal, marginBottom: 24, textAlign: 'center' },
  explicacao: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 12 },
  ajuda: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 14 },
  separador: { height: 1, backgroundColor: CORES.borda, marginVertical: 20 },
  codigos: { backgroundColor: CORES.fundo, borderRadius: 10, padding: ESPACO, marginVertical: 12 },
  codigoDeRecuperacao: { fontSize: 24, fontWeight: '700', color: CORES.texto, letterSpacing: 2, paddingVertical: 6, textAlign: 'center' },
});
