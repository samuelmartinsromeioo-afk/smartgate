/**
 * Criar conta e confirmar o e-mail.
 *
 * Duas coisas que esta tela faz de propósito, e que vale não "melhorar" depois:
 *
 * 1. **Ela nunca diz se o e-mail já tem conta.** A API responde igual nos dois
 *    casos, e a tela repete a mesma frase: "Mandamos um código para o seu
 *    e-mail". Se a conta já existir, quem recebe o aviso é o dono do endereço,
 *    por e-mail — não quem está nesta tela. Mostrar "este e-mail já está
 *    cadastrado" transformaria o aplicativo num verificador de quem mora em
 *    condomínio com SmartGate.
 *
 * 2. **O aceite dos termos é um toque explícito.** Sem caixa pré-marcada e sem
 *    "ao continuar você concorda": a pessoa marca, e o que ela aceitou e quando
 *    fica registrado na conta dela.
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErroDaApi } from '../src/api/erros';
import { useApp } from '../src/estado';
import { Botao } from '../src/ui/Botao';
import { Campo } from '../src/ui/Campo';
import { Aviso, Cartao } from '../src/ui/Cartao';
import { CORES, ESPACO, TEXTO } from '../src/ui/estilo';

type Passo = 'DADOS' | 'CODIGO';

export default function CriarConta() {
  const { api, cliente, carregarQuemSou } = useApp();
  const router = useRouter();

  const [passo, setPasso] = useState<Passo>('DADOS');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [aceitou, setAceitou] = useState(false);
  const [trabalhando, setTrabalhando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [recado, setRecado] = useState<string | null>(null);

  const podeCriar = nome.trim().length >= 3 && email.trim() !== '' && senha.length >= 8 && aceitou;

  async function criar(): Promise<void> {
    setTrabalhando(true);
    setErro(null);
    try {
      await api.criarConta(nome.trim(), email.trim(), senha);
      // Mesma frase com e sem conta no endereço: ver o comentário do topo.
      setRecado('Mandamos um código de 6 números para o seu e-mail. Confira a caixa de entrada e o lixo eletrônico.');
      setSenha('');
      setPasso('CODIGO');
    } catch (e: unknown) {
      setErro(e instanceof ErroDaApi ? e.message : 'Não foi possível criar a conta. Tente de novo.');
    } finally {
      setTrabalhando(false);
    }
  }

  async function confirmar(): Promise<void> {
    setTrabalhando(true);
    setErro(null);
    try {
      await api.confirmarEmail(email.trim(), codigo.trim());
      setRecado('E-mail confirmado! Agora entre com a sua senha.');
      router.replace('/entrar');
    } catch (e: unknown) {
      setErro(e instanceof ErroDaApi ? e.message : 'Código errado ou vencido. Peça um novo código.');
    } finally {
      setTrabalhando(false);
    }
  }

  return (
    <ScrollView style={estilos.fundo} contentContainerStyle={estilos.conteudo}>
      <Text style={estilos.marca}>Criar a minha conta</Text>

      {erro != null ? <Aviso texto={erro} tipo="erro" /> : null}
      {recado != null && erro == null ? <Aviso texto={recado} /> : null}

      {passo === 'DADOS' ? (
        <Cartao>
          <Campo rotulo="Seu nome completo" valor={nome} aoMudar={setNome} autoFoco />
          <Campo rotulo="Seu e-mail" valor={email} aoMudar={setEmail} tipo="email" dica="É para lá que mandamos o código." />
          <Campo
            rotulo="Crie uma senha"
            valor={senha}
            aoMudar={setSenha}
            tipo="senha"
            dica="Pelo menos 8 letras. Não pode conter o seu nome nem o seu e-mail."
          />

          {/* Alvo de toque do tamanho da linha inteira, não só do quadradinho. */}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: aceitou }}
            accessibilityLabel="Li e aceito os termos de uso e a política de privacidade"
            onPress={() => setAceitou((x) => !x)}
            style={({ pressed }) => [estilos.aceite, pressed ? estilos.tocado : null]}
          >
            <View style={[estilos.quadrado, aceitou ? estilos.quadradoMarcado : null]}>
              {aceitou ? <Text style={estilos.visto}>✓</Text> : null}
            </View>
            <Text style={estilos.textoDoAceite}>
              Li e aceito os termos de uso e a política de privacidade.
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="link"
            onPress={() => void Linking.openURL('https://smartgate.local/termos').catch(() => setErro('Não consegui abrir os termos. Peça o texto ao síndico.'))}
          >
            <Text style={estilos.link}>Ler os termos</Text>
          </Pressable>

          <Botao tipo="confirmar" aoTocar={() => void criar()} carregando={trabalhando} desabilitado={!podeCriar}>
            Criar a minha conta
          </Botao>
          <Botao tipo="secundario" aoTocar={() => router.replace('/entrar')} desabilitado={trabalhando}>
            Já tenho conta
          </Botao>
        </Cartao>
      ) : (
        <Cartao titulo="Digite o código do e-mail">
          <Text style={estilos.explicacao}>
            Abra o seu e-mail e procure a mensagem do SmartGate. Digite aqui os 6 números que estão nela.
          </Text>
          <Campo rotulo="Código" valor={codigo} aoMudar={setCodigo} tipo="codigo" autoFoco />
          <Botao tipo="confirmar" aoTocar={() => void confirmar()} carregando={trabalhando} desabilitado={codigo.trim().length !== 6}>
            Confirmar
          </Botao>
          <Botao
            tipo="secundario"
            aoTocar={async () => {
              await api.reenviarCodigo(email.trim()).catch(() => undefined);
              setRecado('Mandamos outro código. Confira o seu e-mail.');
            }}
            desabilitado={trabalhando}
          >
            Não recebi. Mandar outro
          </Botao>
          <Text style={estilos.ajuda}>
            O código vale por 30 minutos. Se demorar, confira a caixa de lixo eletrônico — às vezes a mensagem cai lá.
          </Text>
        </Cartao>
      )}

      <Text style={estilos.rodape}>
        Criar a conta é o primeiro passo. Depois você digita o código do seu condomínio e o síndico aprova a sua
        entrada.
      </Text>

      {/* Fora do fluxo acima, mas a pessoa pode ter fechado o app no meio. */}
      {passo === 'DADOS' ? null : (
        <Botao
          tipo="secundario"
          aoTocar={async () => {
            await cliente.sessao.sair();
            await carregarQuemSou().catch(() => undefined);
            router.replace('/entrar');
          }}
        >
          Voltar para a tela de entrar
        </Botao>
      )}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: CORES.fundo },
  conteudo: { padding: ESPACO, paddingTop: 48, paddingBottom: 48 },
  marca: { fontSize: 30, fontWeight: '800', color: CORES.principal, marginBottom: 20, textAlign: 'center' },
  explicacao: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 12 },
  ajuda: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 14 },
  aceite: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, minHeight: 56 },
  tocado: { opacity: 0.8 },
  quadrado: {
    width: 32,
    height: 32,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: CORES.borda,
    backgroundColor: CORES.cartao,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  quadradoMarcado: { backgroundColor: CORES.confirmar, borderColor: CORES.confirmar },
  visto: { color: '#fff', fontSize: 22, fontWeight: '800', lineHeight: 26 },
  textoDoAceite: { flex: 1, fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 27 },
  link: { fontSize: TEXTO.corpo, color: CORES.principal, fontWeight: '700', textDecorationLine: 'underline', paddingVertical: 10 },
  rodape: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 20, textAlign: 'center' },
});
