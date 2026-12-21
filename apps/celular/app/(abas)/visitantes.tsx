import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { ErroDaApi } from '../../src/api/erros';
import { useApp } from '../../src/estado';
import { ate, placa as formatarPlaca } from '../../src/formato/texto';
import { frasesDeVisitante } from '../../src/regras';
import { mapearUnidades, rotuloDaUnidade } from '../../src/unidades';
import { usarLista } from '../../src/usarLista';
import { Botao } from '../../src/ui/Botao';
import { Cartao, Vazio } from '../../src/ui/Cartao';
import { Confirmacao } from '../../src/ui/Confirmacao';
import { Regras } from '../../src/ui/Regras';
import { Tela } from '../../src/ui/Tela';
import { CORES, TEXTO } from '../../src/ui/estilo';
import type { Visitante } from '../../src/tipos/smartgate';

/**
 * Quem está liberado agora, e até quando.
 *
 * As regras do visitante aparecem aqui em cima porque são a resposta da
 * pergunta que chega ao síndico: "liberei o visitante e mesmo assim ele não
 * entrou". As duas causas são regra do condomínio — vaga de visitante ocupada
 * (vai para a portaria) e fora do horário permitido (o portão nega) — e ele não
 * tem mais tela de configuração para consultar.
 */
export default function Visitantes() {
  const { api, condominio } = useApp();
  const id = condominio?.id ?? '';

  const buscar = useCallback(async () => {
    if (id === '') return { liberacoes: [], unidades: mapearUnidades([]), posso: null };
    const [liberacoes, unidades, posso] = await Promise.all([
      api.visitantesAgora(id),
      api.unidades(id).catch(() => []),
      // Regra na tela é conforto: se esta rota falhar, a lista continua.
      api.posso(id).catch(() => null),
    ]);
    return { liberacoes, unidades: mapearUnidades(unidades), posso };
  }, [api, id]);
  const { dados, carregando, erro, atualizar } = usarLista(buscar);

  const [paraCancelar, setParaCancelar] = useState<Visitante | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);

  async function cancelar(): Promise<void> {
    if (paraCancelar == null) return;
    setTrabalhando(true);
    try {
      await api.cancelarVisitante(id, paraCancelar.id);
      setRecado(`Liberação do carro ${formatarPlaca(paraCancelar.placa)} cancelada.`);
      setParaCancelar(null);
      await atualizar();
    } catch (e: unknown) {
      setRecado(e instanceof ErroDaApi ? e.message : 'Não foi possível cancelar. Tente de novo.');
      setParaCancelar(null);
    } finally {
      setTrabalhando(false);
    }
  }

  const lista = (dados?.liberacoes ?? []).filter((v) => v.canceladaEm == null);

  return (
    <Tela
      titulo="Visitantes liberados"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro ?? recado}
      rodape="Quem libera visitante é o morador, pelo aplicativo dele. Aqui você vê quem está liberado e pode cancelar."
    >
      {dados?.posso != null ? <Regras frases={frasesDeVisitante(dados.posso)} /> : null}

      {lista.length === 0 && !carregando ? <Vazio>Nenhum visitante liberado neste momento.</Vazio> : null}

      {lista.map((v) => (
        <Cartao key={v.id}>
          <Text style={estilos.placa}>{formatarPlaca(v.placa)}</Text>
          <Text style={estilos.detalhe}>{v.cor}</Text>
          <Text style={estilos.detalhe}>{rotuloDaUnidade(dados?.unidades ?? mapearUnidades([]), v.unidadeId)}</Text>
          <Text style={estilos.prazo}>Liberado {ate(v.ate)}</Text>
          <Botao tipo="secundario" aoTocar={() => setParaCancelar(v)} rotulo={`Cancelar a liberação do carro ${formatarPlaca(v.placa)}`}>
            Cancelar esta liberação
          </Botao>
        </Cartao>
      ))}

      <Confirmacao
        aberta={paraCancelar != null}
        perigo
        titulo="Cancelar esta liberação?"
        aviso={
          paraCancelar == null
            ? ''
            : `O carro ${formatarPlaca(paraCancelar.placa)} deixa de entrar automaticamente a partir de agora. Se ele já estiver dentro do condomínio, continua podendo sair.`
        }
        rotuloDoSim="Sim, cancelar"
        aoConfirmar={() => void cancelar()}
        aoCancelar={() => setParaCancelar(null)}
        trabalhando={trabalhando}
      />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  placa: { fontSize: 32, fontWeight: '800', color: CORES.principal, letterSpacing: 2 },
  detalhe: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginTop: 2 },
  prazo: { fontSize: TEXTO.destaque, color: CORES.confirmar, fontWeight: '700', marginTop: 8 },
});
