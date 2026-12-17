/**
 * Entrar num condomínio: código → confirmar o nome → escolher o apartamento.
 *
 * Não existe lista nem busca de condomínios aqui, e nunca deve existir: ela
 * entregaria quem são os clientes do produto. A pessoa precisa ter recebido o
 * código do síndico — do mural, do grupo, da ata.
 *
 * O passo de **confirmar o nome** existe para o caso banal e irritante de digitar
 * um código errado que, por acaso, é de outro condomínio: a pessoa lê o nome e
 * percebe antes de mandar o pedido para o síndico errado.
 */
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErroDaApi } from '../src/api/erros';
import { pegarConvite } from '../src/convite';
import { useApp } from '../src/estado';
import { unidade as nomeDaUnidade } from '../src/formato/texto';
import { Botao } from '../src/ui/Botao';
import { Campo } from '../src/ui/Campo';
import { Aviso, Cartao } from '../src/ui/Cartao';
import { CORES, ESPACO, TEXTO } from '../src/ui/estilo';
import type { CondominioPeloCodigo, Unidade } from '../src/tipos/smartgate';

type Passo = 'CODIGO' | 'CONFIRMAR' | 'UNIDADE' | 'TIPO';

export default function EntrarNoCondominio() {
  const { api, carregarQuemSou } = useApp();
  const router = useRouter();

  const [passo, setPasso] = useState<Passo>('CODIGO');
  const [codigo, setCodigo] = useState('');
  const [achado, setAchado] = useState<CondominioPeloCodigo | null>(null);
  const [unidade, setUnidade] = useState<Unidade | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const jaUsouOConvite = useRef(false);

  const falhou = (e: unknown, padrao: string) => setErro(e instanceof ErroDaApi ? e.message : padrao);

  async function procurar(): Promise<void> {
    setTrabalhando(true);
    setErro(null);
    try {
      setAchado(await api.condominioPeloCodigo(codigo.trim()));
      setPasso('CONFIRMAR');
    } catch (e: unknown) {
      falhou(e, 'Código não encontrado. Confira com o síndico.');
    } finally {
      setTrabalhando(false);
    }
  }

  async function pedir(tipo: 'TITULAR' | 'DEPENDENTE'): Promise<void> {
    if (achado == null || unidade == null) return;
    setTrabalhando(true);
    setErro(null);
    try {
      await api.pedirParaEntrar(achado.condominioId, unidade.id, tipo);
      await carregarQuemSou().catch(() => undefined);
      router.replace('/(abas)/inicio');
    } catch (e: unknown) {
      falhou(e, 'Não foi possível enviar o pedido. Tente de novo.');
    } finally {
      setTrabalhando(false);
    }
  }

  // Veio de um link: pula a digitação e já procura o condomínio.
  useEffect(() => {
    if (jaUsouOConvite.current) return;
    const doLink = pegarConvite();
    if (doLink == null || doLink === '') return;
    jaUsouOConvite.current = true;
    setCodigo(doLink);
    setTrabalhando(true);
    void api
      .condominioPeloCodigo(doLink)
      .then((c) => {
        setAchado(c);
        setPasso('CONFIRMAR');
      })
      .catch((e: unknown) => falhou(e, 'Este convite não vale mais. Peça um novo ao síndico.'))
      .finally(() => setTrabalhando(false));
    // `jaUsouOConvite` é o que garante uma vez só, e não a lista de
    // dependências: `api` é estável e o convite é lido e esquecido.
  }, [api]);

  return (
    <ScrollView style={estilos.fundo} contentContainerStyle={estilos.conteudo}>
      <Text style={estilos.titulo} accessibilityRole="header">
        Entrar no meu condomínio
      </Text>

      {erro != null ? <Aviso texto={erro} tipo="erro" /> : null}

      {passo === 'CODIGO' ? (
        <Cartao>
          <Text style={estilos.explicacao}>
            Digite o código do seu condomínio. Ele fica no mural ou o síndico manda no grupo. São 8 letras e números,
            como ABCD-2345.
          </Text>
          <Campo rotulo="Código do condomínio" valor={codigo} aoMudar={setCodigo} autoFoco dica="Pode digitar com ou sem o tracinho." />
          <Botao tipo="confirmar" aoTocar={() => void procurar()} carregando={trabalhando} desabilitado={codigo.trim().length < 8}>
            Procurar
          </Botao>
          <Text style={estilos.ajuda}>
            Não tem o código? Peça ao síndico do seu prédio. Por segurança, não existe lista de condomínios no
            aplicativo.
          </Text>
        </Cartao>
      ) : null}

      {passo === 'CONFIRMAR' && achado != null ? (
        <Cartao titulo="É este o seu condomínio?">
          <Text style={estilos.nomeDoCondominio}>{achado.nome}</Text>
          <Botao tipo="confirmar" aoTocar={() => setPasso('UNIDADE')}>
            Sim, é este
          </Botao>
          <Botao
            tipo="secundario"
            aoTocar={() => {
              setAchado(null);
              setCodigo('');
              setPasso('CODIGO');
            }}
          >
            Não, digitar outro código
          </Botao>
        </Cartao>
      ) : null}

      {passo === 'UNIDADE' && achado != null ? (
        <Cartao titulo="Qual é o seu apartamento?">
          {achado.unidades.length === 0 ? (
            <Text style={estilos.explicacao}>
              Este condomínio ainda não cadastrou os apartamentos. Fale com o síndico.
            </Text>
          ) : null}
          {achado.unidades.map((u) => (
            <Pressable
              key={u.id}
              accessibilityRole="button"
              accessibilityLabel={nomeDaUnidade(u)}
              onPress={() => {
                setUnidade(u);
                setPasso('TIPO');
              }}
              style={({ pressed }) => [estilos.opcao, pressed ? estilos.tocado : null]}
            >
              <Text style={estilos.textoDaOpcao}>{nomeDaUnidade(u)}</Text>
            </Pressable>
          ))}
          <Botao tipo="secundario" aoTocar={() => setPasso('CONFIRMAR')}>
            Voltar
          </Botao>
        </Cartao>
      ) : null}

      {passo === 'TIPO' && unidade != null ? (
        <Cartao titulo="Você é o titular?">
          <Text style={estilos.explicacao}>{nomeDaUnidade(unidade)}</Text>
          <View style={estilos.separador} />
          <Text style={estilos.explicacao}>
            <Text style={estilos.negrito}>Titular</Text> é quem responde pelo apartamento: dono ou locatário.{'\n'}
            <Text style={estilos.negrito}>Moro junto</Text> é quem mora lá com o titular: familiar, filho, companheiro.
          </Text>
          <Botao tipo="confirmar" aoTocar={() => void pedir('TITULAR')} carregando={trabalhando}>
            Sou o titular
          </Botao>
          <Botao tipo="secundario" aoTocar={() => void pedir('DEPENDENTE')} desabilitado={trabalhando}>
            Moro junto com o titular
          </Botao>
          <Text style={estilos.ajuda}>
            Depois de enviar, o síndico recebe o seu pedido e decide. Você vai ver a resposta aqui no aplicativo.
          </Text>
        </Cartao>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: CORES.fundo },
  conteudo: { padding: ESPACO, paddingTop: 40, paddingBottom: 48 },
  titulo: { fontSize: TEXTO.titulo, fontWeight: '800', color: CORES.texto, marginBottom: ESPACO },
  explicacao: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 12 },
  negrito: { fontWeight: '700' },
  ajuda: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 14 },
  nomeDoCondominio: { fontSize: 28, fontWeight: '800', color: CORES.principal, lineHeight: 36, marginBottom: 8 },
  opcao: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: ESPACO,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: CORES.borda,
    backgroundColor: CORES.cartao,
    marginBottom: 10,
  },
  tocado: { opacity: 0.85 },
  textoDaOpcao: { fontSize: TEXTO.destaque, color: CORES.texto, fontWeight: '600' },
  separador: { height: 1, backgroundColor: CORES.borda, marginVertical: 14 },
});
