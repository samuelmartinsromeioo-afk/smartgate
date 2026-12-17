/**
 * Moradores, para o síndico: a fila de pedidos e a lista de quem já mora.
 *
 * Os pedidos vêm primeiro porque são o que precisa de decisão; a lista é
 * consulta. Antes de aprovar, o síndico pode **corrigir o apartamento** — é o
 * erro mais comum de quem se cadastra, e sem isso ele teria de recusar e pedir
 * para a pessoa tentar de novo.
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { ErroDaApi } from '../../src/api/erros';
import { useApp } from '../../src/estado';
import { quando, unidade as nomeDaUnidade } from '../../src/formato/texto';
import { mapearUnidades, rotuloDaUnidade } from '../../src/unidades';
import { usarLista } from '../../src/usarLista';
import { Botao } from '../../src/ui/Botao';
import { Campo } from '../../src/ui/Campo';
import { Aviso, Cartao, Vazio } from '../../src/ui/Cartao';
import { Confirmacao } from '../../src/ui/Confirmacao';
import { Tela } from '../../src/ui/Tela';
import { CORES, ESPACO, TEXTO } from '../../src/ui/estilo';
import type { Morador, PedidoDeCadastro, Unidade } from '../../src/tipos/smartgate';

type Pergunta =
  | { readonly acao: 'aprovar'; readonly pedido: PedidoDeCadastro; readonly unidadeId: string }
  | { readonly acao: 'recusar'; readonly pedido: PedidoDeCadastro }
  | { readonly acao: 'desligar'; readonly morador: Morador };

export default function Moradores() {
  const { api, condominio } = useApp();
  const id = condominio?.id ?? '';

  const buscar = useCallback(async () => {
    if (id === '') return null;
    const [pedidos, moradores, unidades, codigo] = await Promise.all([
      api.pedidos(id, 'PENDENTE'),
      api.moradores(id).catch(() => [] as Morador[]),
      api.unidades(id).catch(() => [] as Unidade[]),
      api.codigoDeEntrada(id).catch(() => null),
    ]);
    return { pedidos, moradores, unidades, mapa: mapearUnidades(unidades), codigo };
  }, [api, id]);

  const { dados, carregando, erro, atualizar } = usarLista(buscar);

  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [motivo, setMotivo] = useState('');
  const [busca, setBusca] = useState('');
  const [trocandoUnidade, setTrocandoUnidade] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);

  const unidadeDe = (unidadeId: string | null | undefined) => rotuloDaUnidade(dados?.mapa ?? mapearUnidades([]), unidadeId);

  async function confirmar(): Promise<void> {
    if (pergunta == null) return;
    setTrabalhando(true);
    try {
      if (pergunta.acao === 'aprovar') {
        await api.aprovarPedido(id, pergunta.pedido.id, pergunta.unidadeId);
        setRecado(`${pergunta.pedido.usuario?.nome ?? 'A pessoa'} agora é moradora. Ela foi avisada.`);
      } else if (pergunta.acao === 'recusar') {
        await api.recusarPedido(id, pergunta.pedido.id, motivo.trim());
        setRecado('Pedido recusado. A pessoa recebeu o motivo que você escreveu.');
        setMotivo('');
      } else {
        await api.desligarMorador(id, pergunta.morador.id);
        setRecado(`${pergunta.morador.nome} foi desligado do condomínio.`);
      }
      setPergunta(null);
      setTrocandoUnidade(null);
      await atualizar();
    } catch (e: unknown) {
      setRecado(e instanceof ErroDaApi ? e.message : 'Não foi possível concluir. Tente de novo.');
      setPergunta(null);
    } finally {
      setTrabalhando(false);
    }
  }

  const pedidos = dados?.pedidos ?? [];
  const todos = dados?.moradores ?? [];
  const procurado = busca.trim().toLowerCase();
  const moradores = procurado === ''
    ? todos
    : todos.filter(
        (m) => m.nome.toLowerCase().includes(procurado) || unidadeDe(m.unidadeId).toLowerCase().includes(procurado),
      );

  // Agrupa por unidade, para a lista ficar na ordem do prédio e não do banco.
  const porUnidade = new Map<string, Morador[]>();
  for (const m of moradores) {
    const chave = unidadeDe(m.unidadeId);
    porUnidade.set(chave, [...(porUnidade.get(chave) ?? []), m]);
  }

  return (
    <Tela
      titulo="Moradores"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro ?? recado}
      rodape="Para cadastrar morador à mão, corrigir e-mail ou mexer em bloco e apartamento, use o painel no computador."
    >
      {/* --- o código do condomínio -------------------------------------- */}
      {dados?.codigo != null ? (
        <Cartao titulo="Convite para os moradores">
          {dados.codigo.codigo == null ? (
            <>
              <Text style={estilos.explicacao}>
                Ainda não existe convite. Gere um e mande no grupo do condomínio: o morador abre o link, preenche os
                dados e já fica cadastrado.
              </Text>
              <Botao tipo="confirmar" aoTocar={async () => { await api.girarCodigo(id); await atualizar(); }}>
                Gerar o convite
              </Botao>
            </>
          ) : (
            <>
              <Text style={estilos.codigo} selectable accessibilityLabel={`Código ${dados.codigo.codigo.split('').join(' ')}`}>
                {dados.codigo.codigo}
              </Text>
                <Text style={estilos.ajuda}>
                {!dados.codigo.valendo
                  ? 'Este convite NÃO vale mais. Gere um novo para os moradores conseguirem entrar.'
                  : dados.codigo.entradaAutomatica
                    ? 'Quem abrir este link e preencher JÁ ENTRA como morador, sem passar por você.'
                    : 'Quem abrir este link manda um pedido, e você decide.'}
              </Text>
              {dados.codigo.expiraEm != null ? (
                <Text style={estilos.ajuda}>O link vale {quando(dados.codigo.expiraEm)}.</Text>
              ) : (
                <Text style={estilos.ajuda}>Este link não tem prazo para vencer.</Text>
              )}
              {dados.codigo.usosRestantes != null ? (
                <Text style={estilos.ajuda}>
                  Ainda cabem {dados.codigo.usosRestantes} {dados.codigo.usosRestantes === 1 ? 'pessoa' : 'pessoas'} neste link.
                </Text>
              ) : null}

              {dados.codigo.avisoSobreOLink != null ? <Aviso tipo="erro" texto={dados.codigo.avisoSobreOLink} /> : null}

              <Botao
                tipo="confirmar"
                rotulo="Copiar a mensagem pronta para mandar no grupo do condomínio"
                aoTocar={async () => {
                  const texto = dados.codigo?.mensagemParaCompartilhar;
                  if (texto == null) return;
                  await Share.share({ message: texto }).catch(() => undefined);
                }}
              >
                Mandar o convite
              </Botao>
              <Botao
                tipo="secundario"
                aoTocar={async () => {
                  if (dados.codigo?.link == null) return;
                  await Clipboard.setStringAsync(dados.codigo.link);
                  setRecado('Link copiado.');
                }}
              >
                Copiar só o link
              </Botao>
              <Botao
                tipo="secundario"
                aoTocar={async () => {
                  await api.abrirPedidos(id, !dados.codigo!.pedidosAbertos);
                  await atualizar();
                }}
              >
                {dados.codigo.pedidosAbertos ? 'Fechar os pedidos' : 'Abrir os pedidos'}
              </Botao>
              <Botao
                tipo="secundario"
                aoTocar={async () => {
                  await api.girarCodigo(id);
                  setRecado('Código novo gerado. O anterior não vale mais — avise o condomínio.');
                  await atualizar();
                }}
              >
                Gerar um convite novo
              </Botao>
              <Text style={estilos.ajuda}>
                O convite novo vale 30 dias, e o anterior deixa de valer na hora. Use quando o link tiver saído do
                grupo do condomínio — ou de tempos em tempos, por garantia.
              </Text>
            </>
          )}
        </Cartao>
      ) : null}

      {/* --- pedidos ------------------------------------------------------ */}
      <Text style={estilos.secao} accessibilityRole="header">
        Pedidos de cadastro {pedidos.length > 0 ? `(${pedidos.length})` : ''}
      </Text>

      {pedidos.length === 0 && !carregando ? <Vazio>Nenhum pedido esperando. Está tudo em dia.</Vazio> : null}

      {pedidos.map((p) => (
        <Cartao key={p.id}>
          <Text style={estilos.nome}>{p.usuario?.nome ?? 'Sem nome'}</Text>
          <Text style={estilos.detalhe}>{p.usuario?.email ?? ''}</Text>
          <Text style={estilos.detalheForte}>{p.unidade != null ? nomeDaUnidade(p.unidade) : unidadeDe(p.unidadeId)}</Text>
          <Text style={estilos.detalhe}>{p.tipo === 'TITULAR' ? 'Titular do apartamento' : 'Mora junto com o titular'}</Text>
          <Text style={estilos.fraco}>Pediu {quando(p.criadoEm)}</Text>

          {trocandoUnidade === p.id ? (
            <View style={estilos.troca}>
              <Text style={estilos.explicacao}>Escolha o apartamento certo:</Text>
              {(dados?.unidades ?? []).map((u) => (
                <Pressable
                  key={u.id}
                  accessibilityRole="button"
                  accessibilityLabel={nomeDaUnidade(u)}
                  onPress={() => setPergunta({ acao: 'aprovar', pedido: p, unidadeId: u.id })}
                  style={({ pressed }) => [estilos.opcao, pressed ? estilos.tocado : null]}
                >
                  <Text style={estilos.textoDaOpcao}>{nomeDaUnidade(u)}</Text>
                </Pressable>
              ))}
              <Botao tipo="secundario" aoTocar={() => setTrocandoUnidade(null)}>
                Cancelar a troca
              </Botao>
            </View>
          ) : (
            <>
              <Botao
                tipo="confirmar"
                aoTocar={() => setPergunta({ acao: 'aprovar', pedido: p, unidadeId: p.unidade?.id ?? p.unidadeId ?? '' })}
                rotulo={`Aprovar o cadastro de ${p.usuario?.nome ?? 'esta pessoa'}`}
              >
                Aprovar
              </Botao>
              <Botao tipo="secundario" aoTocar={() => setTrocandoUnidade(p.id)}>
                Aprovar em outro apartamento
              </Botao>
              <Botao tipo="secundario" aoTocar={() => setPergunta({ acao: 'recusar', pedido: p })}>
                Recusar
              </Botao>
            </>
          )}
        </Cartao>
      ))}

      {/* --- moradores ---------------------------------------------------- */}
      <Text style={estilos.secao} accessibilityRole="header">
        Quem mora aqui ({todos.length})
      </Text>

      <Campo rotulo="Procurar por nome ou apartamento" valor={busca} aoMudar={setBusca} />

      {moradores.length === 0 && !carregando ? (
        <Vazio>{procurado === '' ? 'Nenhum morador cadastrado ainda.' : 'Ninguém encontrado com esse nome ou apartamento.'}</Vazio>
      ) : null}

      {[...porUnidade.entries()].map(([rotulo, lista]) => (
        <Cartao key={rotulo} titulo={rotulo}>
          {lista.map((m) => (
            <View key={m.id} style={estilos.morador}>
              <Text style={estilos.nome}>{m.nome}</Text>
              {m.email != null ? <Text style={estilos.detalhe}>{m.email}</Text> : null}
              <Text style={estilos.detalhe}>{m.tipo === 'TITULAR' ? 'Titular' : 'Mora junto'}</Text>
              <Botao tipo="secundario" aoTocar={() => setPergunta({ acao: 'desligar', morador: m })} rotulo={`Desligar ${m.nome}`}>
                Desligar do condomínio
              </Botao>
            </View>
          ))}
        </Cartao>
      ))}

      {/* --- confirmações -------------------------------------------------- */}
      <Confirmacao
        aberta={pergunta?.acao === 'aprovar'}
        titulo="Aprovar este cadastro?"
        aviso={
          pergunta?.acao !== 'aprovar'
            ? ''
            : `${pergunta.pedido.usuario?.nome ?? 'A pessoa'} passa a fazer parte da ${unidadeDe(pergunta.unidadeId)} e poderá cadastrar os carros dela no aplicativo. Ela será avisada.`
        }
        rotuloDoSim="Sim, aprovar"
        aoConfirmar={() => void confirmar()}
        aoCancelar={() => { setPergunta(null); setTrocandoUnidade(null); }}
        trabalhando={trabalhando}
      />

      <Confirmacao
        aberta={pergunta?.acao === 'desligar'}
        perigo
        titulo="Desligar este morador?"
        aviso={
          pergunta?.acao !== 'desligar'
            ? ''
            : `${pergunta.morador.nome} deixa de ser morador. Os carros dele param de abrir o portão automaticamente. O histórico de passagens continua guardado.`
        }
        rotuloDoSim="Sim, desligar"
        aoConfirmar={() => void confirmar()}
        aoCancelar={() => setPergunta(null)}
        trabalhando={trabalhando}
      />

      {/* Recusar pede um motivo, que a pessoa LÊ: por isso não é um Confirmacao. */}
      {pergunta?.acao === 'recusar' ? (
        <Cartao titulo="Por que está recusando?">
          <Aviso texto="A pessoa vai ler exatamente o que você escrever aqui. Explique o que ela precisa corrigir." />
          <Campo
            rotulo="Motivo"
            valor={motivo}
            aoMudar={setMotivo}
            autoFoco
            dica="Por exemplo: este apartamento não é o seu, confira o número."
          />
          <Botao tipo="perigo" aoTocar={() => void confirmar()} carregando={trabalhando} desabilitado={motivo.trim().length < 3}>
            Sim, recusar
          </Botao>
          <Botao tipo="secundario" aoTocar={() => { setPergunta(null); setMotivo(''); }} desabilitado={trabalhando}>
            Não, voltar
          </Botao>
        </Cartao>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  secao: { fontSize: TEXTO.titulo, fontWeight: '800', color: CORES.texto, marginTop: 24, marginBottom: 12 },
  nome: { fontSize: TEXTO.destaque, fontWeight: '700', color: CORES.texto, lineHeight: 30 },
  detalhe: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 27, marginTop: 2 },
  detalheForte: { fontSize: TEXTO.destaque, color: CORES.principal, fontWeight: '700', marginTop: 6 },
  fraco: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 6 },
  explicacao: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 10 },
  ajuda: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 10 },
  codigo: { fontSize: 40, fontWeight: '800', color: CORES.principal, letterSpacing: 4, textAlign: 'center', paddingVertical: 10 },
  morador: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: CORES.borda },
  troca: { marginTop: 12 },
  opcao: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: ESPACO,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: CORES.borda,
    backgroundColor: CORES.cartao,
    marginBottom: 10,
  },
  tocado: { opacity: 0.85 },
  textoDaOpcao: { fontSize: TEXTO.destaque, color: CORES.texto, fontWeight: '600' },
});
