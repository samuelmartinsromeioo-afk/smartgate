/**
 * Acionar e encerrar emergência.
 *
 * Fica FORA das abas de propósito: botão de pânico em barra fixa é tocado sem
 * querer. E a confirmação aqui é a mais dura do aplicativo, porque acionar
 * emergência muda o comportamento do portão no condomínio inteiro.
 */
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { ErroDaApi } from '../src/api/erros';
import { useApp } from '../src/estado';
import { quando, tipoDeEmergencia } from '../src/formato/texto';
import { usarLista } from '../src/usarLista';
import { Botao } from '../src/ui/Botao';
import { Aviso, Cartao } from '../src/ui/Cartao';
import { Confirmacao } from '../src/ui/Confirmacao';
import { Tela } from '../src/ui/Tela';
import { CORES, TEXTO } from '../src/ui/estilo';
import type { Emergencia } from '../src/tipos/smartgate';

const TIPOS: readonly Emergencia['tipo'][] = ['SAUDE', 'INCENDIO', 'POLICIA', 'GERAL'];

export default function TelaDeEmergencia() {
  const { api, condominio } = useApp();
  const id = condominio?.id ?? '';

  const buscar = useCallback(() => (id === '' ? Promise.resolve([]) : api.emergencias(id)), [api, id]);
  const { dados, carregando, erro, atualizar } = usarLista(buscar);

  const [paraAcionar, setParaAcionar] = useState<Emergencia['tipo'] | null>(null);
  const [paraEncerrar, setParaEncerrar] = useState<Emergencia | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);

  const agora = Date.now();
  const ativas = (dados ?? []).filter((e) => e.encerradaEm == null && new Date(e.ate).getTime() > agora);

  async function fazer(acao: () => Promise<unknown>, aviso: string): Promise<void> {
    setTrabalhando(true);
    try {
      await acao();
      setRecado(aviso);
      setParaAcionar(null);
      setParaEncerrar(null);
      await atualizar();
    } catch (e: unknown) {
      setRecado(e instanceof ErroDaApi ? e.message : 'Não foi possível concluir. Tente de novo.');
      setParaAcionar(null);
      setParaEncerrar(null);
    } finally {
      setTrabalhando(false);
    }
  }

  return (
    <Tela
      titulo="Emergência"
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro ?? recado}
      rodape="Em caso de risco à vida, ligue primeiro para 192 (ambulância), 193 (bombeiros) ou 190 (polícia). Esta tela libera a passagem no portão — ela não chama socorro."
    >
      {ativas.length > 0 ? (
        <>
          <Aviso tipo="erro" texto="Há emergência acontecendo agora. O portão está no modo de emergência." />
          {ativas.map((e) => (
            <Cartao key={e.id} titulo={tipoDeEmergencia(e.tipo)}>
              <Text style={estilos.detalhe}>Acionada {quando(e.de)}</Text>
              <Text style={estilos.detalhe}>Termina sozinha {quando(e.ate)}</Text>
              <Botao tipo="secundario" aoTocar={() => setParaEncerrar(e)}>
                Encerrar agora
              </Botao>
            </Cartao>
          ))}
        </>
      ) : null}

      <Cartao titulo="Acionar emergência">
        <Text style={estilos.explicacao}>
          Use quando precisar que o portão libere a passagem de ambulância, bombeiro ou polícia. Escolha o motivo:
        </Text>
        {TIPOS.map((t) => (
          <Botao key={t} tipo="perigo" aoTocar={() => setParaAcionar(t)} rotulo={`Acionar emergência: ${tipoDeEmergencia(t)}`}>
            {tipoDeEmergencia(t)}
          </Botao>
        ))}
      </Cartao>

      <Confirmacao
        aberta={paraAcionar != null}
        perigo
        titulo="Acionar a emergência?"
        aviso={
          paraAcionar == null
            ? ''
            : `O portão vai entrar em modo de emergência e liberar a passagem para o socorro, no condomínio inteiro. A portaria e a administração serão avisadas na hora, e fica registrado quem acionou. O modo termina sozinho depois do prazo configurado.\n\nMotivo escolhido: ${tipoDeEmergencia(paraAcionar)}.`
        }
        rotuloDoSim="Sim, acionar agora"
        aoConfirmar={() =>
          void fazer(() => api.acionarEmergencia(id, paraAcionar!), 'Emergência acionada. O portão já está liberando a passagem.')
        }
        aoCancelar={() => setParaAcionar(null)}
        trabalhando={trabalhando}
      />

      <Confirmacao
        aberta={paraEncerrar != null}
        titulo="Encerrar a emergência?"
        aviso="O portão volta a funcionar normalmente, conferindo placa de novo. Faça isto só quando o socorro já tiver terminado."
        rotuloDoSim="Sim, encerrar"
        aoConfirmar={() => void fazer(() => api.encerrarEmergencia(id, paraEncerrar!.id), 'Emergência encerrada. O portão voltou ao normal.')}
        aoCancelar={() => setParaEncerrar(null)}
        trabalhando={trabalhando}
      />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  detalhe: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28 },
  explicacao: { fontSize: TEXTO.corpo, color: CORES.texto, lineHeight: 28, marginBottom: 6 },
});
