import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { StyleSheet, Text } from 'react-native';

import { useApp } from '../../src/estado';
import { usarLista } from '../../src/usarLista';
import { carrosEsperando, quando, unidade as nomeDaUnidade } from '../../src/formato/texto';
import { Aviso, Cartao, CartaoDeNumero } from '../../src/ui/Cartao';
import { Botao } from '../../src/ui/Botao';
import { Tela } from '../../src/ui/Tela';
import { CORES, TEXTO } from '../../src/ui/estilo';

/** O que precisa do síndico AGORA, em cartões grandes e tocáveis. */
export default function Inicio() {
  const { api, condominio, ehGestao, pedidoPendente, pedidoRecusado } = useApp();
  const router = useRouter();
  const id = condominio?.id ?? '';

  const buscar = useCallback(async () => {
    if (id === '') return null;
    const [painel, avisos, pedidos] = await Promise.all([
      api.painel(id),
      api.avisos().catch(() => []),
      ehGestao ? api.pedidos(id, 'PENDENTE').catch(() => []) : Promise.resolve([]),
    ]);
    return {
      painel,
      naoLidos: avisos.filter((a) => a.lidaEm == null).length,
      alertas: avisos.filter((a) => a.lidaEm == null && a.prioridade === 'ALTA').length,
      pedidos: pedidos.length,
    };
  }, [api, id, ehGestao]);

  const { dados, carregando, erro, atualizar } = usarLista(buscar);

  // --- a antessala: conta criada, mas ainda sem condomínio ------------------
  //
  // Esta é a tela que a pessoa vê entre "criei a conta" e "o síndico aprovou".
  // Ela NÃO tem papel no condomínio, então toda rota de carro, visitante e
  // histórico responde 403 — e é por isso que aqui não há nada para tentar.
  if (condominio == null) {
    if (pedidoPendente != null) {
      return (
        <Tela titulo="Seu pedido está com o síndico" aoAtualizar={() => void atualizar()} carregando={carregando}>
          <Cartao>
            <Text style={estilos.espera}>⏳</Text>
            <Text style={estilos.textoDaEspera}>
              Você pediu para entrar em {pedidoPendente.condominio?.nome ?? 'seu condomínio'}
              {pedidoPendente.unidade != null ? `, na ${nomeDaUnidade(pedidoPendente.unidade)}` : ''}.
            </Text>
            <Text style={estilos.textoDaEspera}>Pedido enviado {quando(pedidoPendente.criadoEm)}.</Text>
            <Text style={estilos.ajuda}>
              Assim que o síndico aprovar, você vai poder cadastrar os seus carros aqui. Toque em Atualizar para ver
              se já saiu.
            </Text>
          </Cartao>
        </Tela>
      );
    }

    if (pedidoRecusado != null) {
      return (
        <Tela titulo="Seu pedido não foi aceito" aoAtualizar={() => void atualizar()} carregando={carregando}>
          <Aviso tipo="erro" texto={pedidoRecusado.motivo ?? 'O síndico não aceitou o seu pedido.'} />
          <Cartao>
            <Text style={estilos.ajuda}>
              Corrija o que o síndico pediu e mande outro pedido. Se não entender o motivo, fale com ele.
            </Text>
            <Botao tipo="confirmar" aoTocar={() => router.push('/entrar-no-condominio')}>
              Pedir de novo
            </Botao>
          </Cartao>
        </Tela>
      );
    }

    return (
      <Tela titulo="Bem-vindo ao SmartGate" aoAtualizar={() => void atualizar()} carregando={carregando}>
        <Cartao>
          <Text style={estilos.textoDaEspera}>
            Falta um passo: entrar no seu condomínio. Você vai precisar do código que o síndico divulga.
          </Text>
          <Botao tipo="confirmar" aoTocar={() => router.push('/entrar-no-condominio')}>
            Entrar no meu condomínio
          </Botao>
          <Text style={estilos.ajuda}>
            Não tem o código? Peça ao síndico do seu prédio. Por segurança, não existe lista de condomínios no
            aplicativo.
          </Text>
        </Cartao>
      </Tela>
    );
  }

  const p = dados?.painel;

  return (
    <Tela
      titulo={condominio.nome}
      aoAtualizar={() => void atualizar()}
      carregando={carregando}
      erro={erro}
      rodape="Cadastro de moradores, portões, configuração e auditoria ficam no painel do computador. Aqui fica o que precisa de você no dia a dia."
    >
      {p != null && p.emergenciasAtivas > 0 ? (
        <Aviso tipo="erro" texto={`Há ${p.emergenciasAtivas} emergência(s) acontecendo agora neste condomínio.`} />
      ) : null}

      {ehGestao ? (
        <>
          <CartaoDeNumero
            numero={dados?.pedidos ?? 0}
            rotulo={(dados?.pedidos ?? 0) === 1 ? 'pessoa esperando para entrar no condomínio' : 'pessoas esperando para entrar no condomínio'}
            destaque={(dados?.pedidos ?? 0) > 0}
            aoTocar={() => router.push('/(abas)/moradores')}
          />
          <CartaoDeNumero
            numero={p?.veiculosAguardandoAprovacao ?? '—'}
            rotulo={carrosEsperando(p?.veiculosAguardandoAprovacao ?? 0)}
            destaque={(p?.veiculosAguardandoAprovacao ?? 0) > 0}
            aoTocar={() => router.push('/(abas)/carros')}
          />
        </>
      ) : null}

      {/* O sino: para a gestão, Avisos saiu da barra de abas para caber Moradores. */}
      <CartaoDeNumero
        numero={dados?.naoLidos ?? 0}
        rotulo={(dados?.naoLidos ?? 0) === 1 ? 'aviso para ler' : 'avisos para ler'}
        destaque={(dados?.alertas ?? 0) > 0}
        aoTocar={() => router.push(ehGestao ? '/avisos' : '/(abas)/avisos')}
      />

      <CartaoDeNumero
        numero={p?.visitantesLiberadosAgora ?? '—'}
        rotulo="visitantes liberados agora"
        aoTocar={() => router.push('/(abas)/visitantes')}
      />

      <CartaoDeNumero
        numero={`${p?.ultimas24h.entradas ?? 0} / ${p?.ultimas24h.saidas ?? 0} / ${p?.ultimas24h.negados ?? 0}`}
        rotulo="hoje: entraram, saíram e foram barrados"
        aoTocar={() => router.push('/historico')}
      />

      <Botao tipo="perigo" aoTocar={() => router.push('/emergencia')} rotulo="Abrir a tela de emergência">
        Emergência
      </Botao>
      <Botao tipo="secundario" aoTocar={() => router.push('/conta')}>
        Minha conta
      </Botao>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  espera: { fontSize: 56, textAlign: 'center', marginBottom: 8 },
  textoDaEspera: { fontSize: TEXTO.destaque, color: CORES.texto, lineHeight: 32, marginBottom: 10 },
  ajuda: { fontSize: TEXTO.minimo, color: CORES.textoFraco, lineHeight: 26, marginTop: 8 },
});
