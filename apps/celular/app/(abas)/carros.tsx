import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErroDaApi } from '../../src/api/erros';
import { useApp } from '../../src/estado';
import { placa as formatarPlaca, quando } from '../../src/formato/texto';
import { frasesDeCarro } from '../../src/regras';
import { mapearUnidades, rotuloDaUnidade } from '../../src/unidades';
import { usarLista } from '../../src/usarLista';
import { Botao } from '../../src/ui/Botao';
import { Campo } from '../../src/ui/Campo';
import { Aviso, Cartao, Vazio } from '../../src/ui/Cartao';
import { Confirmacao } from '../../src/ui/Confirmacao';
import { Regras } from '../../src/ui/Regras';
import { Tela } from '../../src/ui/Tela';
import { CORES, TEXTO } from '../../src/ui/estilo';
import type { Veiculo } from '../../src/tipos/smartgate';

type Pergunta = { veiculo: Veiculo; acao: 'aprovar' | 'recusar' };

/**
 * Carros. A tela é a mesma, o conteúdo muda com o papel:
 *
 *   - **gestão** vê a fila de aprovação, e a ação é aprovar. Em cima, as regras
 *     de carro deste condomínio: é onde o síndico fica sabendo o limite por
 *     apartamento, já que não tem mais tela de configuração;
 *   - **morador** vê os próprios carros e cadastra um novo — dentro do limite
 *     que o condomínio configurou, e a tela já diz quantos cabem ANTES de a
 *     pessoa digitar a placa. Oferecer um botão que vai dar erro é desrespeito
 *     com quem está do outro lado.
 */
export default function Carros() {
  const { api, condominio, ehGestao } = useApp();
  const id = condominio?.id ?? '';
  const minhaUnidade = condominio?.unidades[0]?.id ?? '';

  const [placa, setPlaca] = useState('');
  const [cor, setCor] = useState('');
  const [modelo, setModelo] = useState('');

  // As duas coisas juntas: o veículo traz só o `unidadeId`, e quem sabe bloco e
  // número é a lista de unidades. Sem isto a tela dizia "unidade não informada"
  // em todo carro — justamente o dado que decide a aprovação.
  const buscar = useCallback(async () => {
    if (id === '') return { carros: [], unidades: mapearUnidades([]), posso: null };
    const [carros, unidades, posso] = await Promise.all([
      ehGestao ? api.carrosEsperando(id) : api.meusVeiculos(id, minhaUnidade),
      api.unidades(id).catch(() => []),
      // A gestão também lê daqui, desde 21/12/2026: é como o síndico fica
      // sabendo o limite de carros, já que não tem mais tela de configuração.
      api.posso(id).catch(() => null),
    ]);
    return { carros, unidades: mapearUnidades(unidades), posso };
  }, [api, id, ehGestao, minhaUnidade]);
  const { dados, carregando, erro, atualizar } = usarLista(buscar);
  const unidadeDe = (unidadeId: string) => rotuloDaUnidade(dados?.unidades ?? mapearUnidades([]), unidadeId);

  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);

  async function confirmar(): Promise<void> {
    if (pergunta == null) return;
    setTrabalhando(true);
    try {
      if (pergunta.acao === 'aprovar') {
        await api.aprovarCarro(id, pergunta.veiculo.id);
        setRecado(`Carro ${formatarPlaca(pergunta.veiculo.placa)} aprovado. Já pode entrar pelo portão.`);
      } else {
        await api.recusarCarro(id, pergunta.veiculo.id);
        setRecado(`Pedido do carro ${formatarPlaca(pergunta.veiculo.placa)} recusado.`);
      }
      setPergunta(null);
      await atualizar();
    } catch (e: unknown) {
      setRecado(e instanceof ErroDaApi ? e.message : 'Não foi possível concluir. Tente de novo.');
      setPergunta(null);
    } finally {
      setTrabalhando(false);
    }
  }

  const lista = dados?.carros ?? [];
  // Apartamentos com limite próprio, contados da lista de unidades que a tela
  // já carregou para mostrar bloco e número.
  const excecoes = [...(dados?.unidades.values() ?? [])].filter((u) => u.limiteDeVeiculos != null).length;

  // --- o que o morador vê --------------------------------------------------
  if (!ehGestao) {
    const minha = dados?.posso?.unidades.find((x) => x.unidadeId === minhaUnidade) ?? null;
    const cabem = minha?.cabem ?? null;
    const podeCadastrar = cabem == null || cabem > 0;
    const meus = lista.filter((v) => v.situacao !== 'REMOVIDO');

    return (
      <Tela
        titulo="Meus carros"
        aoAtualizar={() => void atualizar()}
        carregando={carregando}
        erro={erro ?? recado}
        rodape="Para bloquear um carro ou mudar de apartamento, fale com o síndico."
      >
        {minha?.limite != null ? (
          <Aviso
            texto={
              cabem === 0
                ? `Você pode cadastrar até ${minha.limite} ${minha.limite === 1 ? 'carro' : 'carros'}. Já tem ${minha.usados}. Para cadastrar outro, peça ao síndico.`
                : `Você pode cadastrar até ${minha.limite} ${minha.limite === 1 ? 'carro' : 'carros'}. Já tem ${minha.usados}.`
            }
          />
        ) : null}

        {meus.length === 0 && !carregando ? <Vazio>Você ainda não cadastrou nenhum carro.</Vazio> : null}

        {meus.map((v) => (
          <Cartao key={v.id}>
            <Text style={estilos.placa}>{formatarPlaca(v.placa)}</Text>
            <Text style={estilos.detalhe}>{[v.cor, v.marca, v.modelo].filter((x) => x != null && x !== '').join(' · ')}</Text>
            <Text style={v.situacao === 'ATIVO' ? estilos.ativo : estilos.detalheFraco}>
              {v.situacao === 'ATIVO'
                ? 'Liberado: abre o portão automaticamente'
                : v.situacao === 'PENDENTE'
                  ? 'Esperando o síndico aprovar'
                  : 'Desativado'}
            </Text>
          </Cartao>
        ))}

        {podeCadastrar ? (
          <Cartao titulo="Cadastrar um carro">
            <Campo rotulo="Placa" valor={placa} aoMudar={setPlaca} dica="Pode digitar com ou sem o tracinho." />
            <Campo rotulo="Cor" valor={cor} aoMudar={setCor} />
            <Campo rotulo="Modelo (se quiser)" valor={modelo} aoMudar={setModelo} />
            <Botao
              tipo="confirmar"
              carregando={trabalhando}
              desabilitado={placa.trim().length < 7 || cor.trim() === ''}
              aoTocar={async () => {
                setTrabalhando(true);
                try {
                  await api.cadastrarVeiculo(id, minhaUnidade, placa.trim(), cor.trim(), modelo.trim());
                  setRecado(
                    dados?.posso?.aprovacaoDeVeiculo === 'AUTOMATICA'
                      ? 'Carro cadastrado e já liberado.'
                      : 'Carro cadastrado. O síndico vai aprovar e você será avisado.',
                  );
                  setPlaca('');
                  setCor('');
                  setModelo('');
                  await atualizar();
                } catch (e: unknown) {
                  setRecado(e instanceof ErroDaApi ? e.message : 'Não foi possível cadastrar. Tente de novo.');
                } finally {
                  setTrabalhando(false);
                }
              }}
            >
              Cadastrar
            </Botao>
            <Text style={estilos.detalheFraco}>
              {dados?.posso?.aprovacaoDeVeiculo === 'AUTOMATICA'
                ? 'Neste condomínio o carro já entra liberado.'
                : 'Neste condomínio o síndico precisa aprovar antes de o carro abrir o portão.'}
            </Text>
          </Cartao>
        ) : null}
      </Tela>
    );
  }

  // --- o que a gestão vê ----------------------------------------------------
  return (
    <Tela
      titulo="Carros esperando"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro ?? recado}
      rodape="Para cadastrar um carro novo, bloquear ou trocar de unidade, use o painel no computador."
    >
      {dados?.posso != null ? <Regras frases={frasesDeCarro(dados.posso, excecoes)} /> : null}

      {lista.length === 0 && !carregando ? <Vazio>Nenhum carro esperando sua aprovação. Está tudo em dia.</Vazio> : null}

      {lista.map((v) => (
        <Cartao key={v.id}>
          <Text style={estilos.placa} accessibilityLabel={`Placa ${formatarPlaca(v.placa).split('').join(' ')}`}>
            {formatarPlaca(v.placa)}
          </Text>
          <View style={estilos.detalhes}>
            <Text style={estilos.detalhe}>{[v.cor, v.marca, v.modelo].filter((x) => x != null && x !== '').join(' · ')}</Text>
            <Text style={estilos.detalhe}>{unidadeDe(v.unidadeId)}</Text>
            <Text style={estilos.detalheFraco}>Pedido feito {quando(v.criadoEm)}</Text>
          </View>
          <Botao tipo="confirmar" aoTocar={() => setPergunta({ veiculo: v, acao: 'aprovar' })} rotulo={`Aprovar o carro ${formatarPlaca(v.placa)}`}>
            Aprovar
          </Botao>
          <Botao tipo="secundario" aoTocar={() => setPergunta({ veiculo: v, acao: 'recusar' })} rotulo={`Recusar o carro ${formatarPlaca(v.placa)}`}>
            Recusar
          </Botao>
        </Cartao>
      ))}

      <Confirmacao
        aberta={pergunta != null}
        perigo={pergunta?.acao === 'recusar'}
        titulo={pergunta?.acao === 'aprovar' ? 'Aprovar este carro?' : 'Recusar este carro?'}
        aviso={
          pergunta == null
            ? ''
            : pergunta.acao === 'aprovar'
              ? `O carro ${formatarPlaca(pergunta.veiculo.placa)}, da ${unidadeDe(pergunta.veiculo.unidadeId)}, vai passar a entrar pelo portão automaticamente. O morador será avisado.`
              : `O pedido do carro ${formatarPlaca(pergunta.veiculo.placa)} sai da lista e o carro NÃO vai poder entrar. O morador será avisado e poderá pedir de novo.`
        }
        rotuloDoSim={pergunta?.acao === 'aprovar' ? 'Sim, aprovar' : 'Sim, recusar'}
        aoConfirmar={() => void confirmar()}
        aoCancelar={() => setPergunta(null)}
        trabalhando={trabalhando}
      />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  placa: { fontSize: 34, fontWeight: '800', color: CORES.principal, letterSpacing: 2 },
  detalhes: { marginTop: 8, marginBottom: 6 },
  detalhe: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28 },
  detalheFraco: { fontSize: TEXTO.minimo, color: CORES.textoFraco, marginTop: 4, lineHeight: 25 },
  ativo: { fontSize: TEXTO.corpo, color: CORES.confirmar, fontWeight: '700', marginTop: 6 },
});
