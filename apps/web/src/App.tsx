/**
 * O painel: uma aplicação, duas áreas.
 *
 * Quem entra cai na área que os seus papéis permitem — superadministrador vê a
 * plataforma, síndico e administração veem o condomínio, e quem tem os dois
 * escolhe. Isto é conveniência de navegação, não permissão: **quem decide o
 * que cada pessoa pode fazer é o servidor**, a cada pedido. Esconder um botão
 * no navegador nunca foi segurança.
 */
import { useCallback, useEffect, useState } from 'react';

import { type CondominioDaLista, type Eu, api, avisarQuandoPerderSessao, guardarAcesso, renovar } from './api.js';
import { Entrar } from './Entrar.js';
import { AcessoDaPortaria, Auditoria, Historico, Moradores, Painel, PedidosDeCadastro, Portoes, Unidades, Veiculos, Visitantes } from './condominio.js';
import { AuditoriaDaPlataforma, Condominios, VisaoGeral } from './plataforma.js';
import { Aviso, Escolha, Selo } from './comum.js';

type Secao =
  | 'visao-geral'
  | 'condominios'
  | 'auditoria-plataforma'
  | 'painel'
  | 'unidades'
  | 'moradores'
  | 'veiculos'
  | 'visitantes'
  | 'historico'
  | 'portoes'
  | 'portaria'
  | 'auditoria';

const DA_PLATAFORMA: readonly { readonly id: Secao; readonly texto: string }[] = [
  { id: 'visao-geral', texto: 'Visão geral' },
  { id: 'condominios', texto: 'Condomínios' },
  { id: 'auditoria-plataforma', texto: 'Auditoria' },
];

/*
 * Configuração NÃO está aqui, desde 21/12/2026: as regras do condomínio são
 * alteradas pela administração do sistema, a pedido formal (ver docs/30). Uma
 * tela só de consulta, que não deixa mexer em nada, era mais um item de menu
 * para a gestão abrir, ler e fechar sem fazer nada.
 */
const DO_CONDOMINIO: readonly { readonly id: Secao; readonly texto: string }[] = [
  { id: 'painel', texto: 'Painel' },
  { id: 'unidades', texto: 'Unidades' },
  { id: 'moradores', texto: 'Moradores' },
  { id: 'veiculos', texto: 'Veículos' },
  { id: 'visitantes', texto: 'Visitantes' },
  { id: 'historico', texto: 'Histórico' },
  { id: 'portoes', texto: 'Portões' },
  { id: 'portaria', texto: 'Portaria' },
  { id: 'auditoria', texto: 'Auditoria' },
];

export function App() {
  const [eu, setEu] = useState<Eu | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [condominios, setCondominios] = useState<readonly CondominioDaLista[]>([]);
  const [condominioId, setCondominioId] = useState<string>('');
  const [secao, setSecao] = useState<Secao>('painel');
  const [erro, setErro] = useState<string | null>(null);

  const superadmin = eu?.papeis.some((p) => p.papel === 'SUPERADMIN' || p.papel === 'SUPORTE') === true;

  /**
   * Se esta pessoa tem papel NESTE condomínio.
   *
   * É o que decide se as seções do condomínio aparecem. Antes bastava haver um
   * condomínio na lista, e administrar a plataforma não dá acesso ao cadastro de
   * nenhum: o menu mostrava dez seções das quais quase todas respondem 403.
   * Menu que oferece o que não funciona não é só feio — faz a pessoa duvidar do
   * sistema inteiro.
   */
  const temPapelNoCondominio = (id: string) => eu?.papeis.some((p) => p.condominioId === id) === true;
  const podeVerOCondominio = condominioId !== '' && temPapelNoCondominio(condominioId);

  const carregarEu = useCallback(async () => {
    try {
      const dados = await api.eu();
      setEu(dados);
      const meus = await api.meusCondominios().catch(() => []);
      setCondominios(meus);
      const temPlataforma = dados.papeis.some((p) => p.papel === 'SUPERADMIN' || p.papel === 'SUPORTE');
      if (temPlataforma) {
        setSecao('visao-geral');
      } else if (meus.length > 0) {
        setCondominioId(meus[0]?.id ?? '');
        setSecao('painel');
      }
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar a sua conta.');
    }
  }, []);

  // Sessão de antes: o cookie da renovação resolve sem pedir senha de novo.
  useEffect(() => {
    void (async () => {
      if (await renovar()) await carregarEu();
      setCarregando(false);
    })();
  }, [carregarEu]);

  useEffect(() => {
    avisarQuandoPerderSessao(() => {
      setEu(null);
      setErro('A sua sessão terminou. Entre de novo.');
    });
  }, []);

  if (carregando) {
    return (
      <main className="corpo">
        <p className="fraco">Carregando…</p>
      </main>
    );
  }

  if (eu == null) {
    return (
      <>
        <Aviso texto={erro} gravidade="ATENCAO" />
        <Entrar
          aoEntrar={() => {
            setErro(null);
            void carregarEu();
          }}
        />
      </>
    );
  }

  const noCondominio = DO_CONDOMINIO.some((s) => s.id === secao);
  const nomeDoCondominio = condominios.find((c) => c.id === condominioId)?.nome;

  return (
    <>
      <header className="topo">
        <h1>SmartGate</h1>
        {superadmin ? <Selo gravidade="INFORMACAO">plataforma</Selo> : null}
        {nomeDoCondominio != null ? <span className="fraco">{nomeDoCondominio}</span> : null}
        <span className="espaco" />
        {!eu.mfaAtivo ? <Selo gravidade="ATENCAO">sem duas etapas</Selo> : null}
        <span className="fraco">{eu.nome}</span>
        <button
          type="button"
          onClick={() => {
            void api.sair().finally(() => {
              guardarAcesso(null);
              setEu(null);
            });
          }}
        >
          Sair
        </button>
      </header>

      <nav className="menu" aria-label="Seções">
        {superadmin ? DA_PLATAFORMA.map((s) => (
          <button key={s.id} type="button" aria-current={secao === s.id} onClick={() => setSecao(s.id)}>
            {s.texto}
          </button>
        )) : null}
        {podeVerOCondominio ? DO_CONDOMINIO.map((s) => (
          <button key={s.id} type="button" aria-current={secao === s.id} onClick={() => setSecao(s.id)}>
            {s.texto}
          </button>
        )) : null}
      </nav>

      <main className="corpo largo">
        <Aviso texto={erro} gravidade="GRAVE" />

        {noCondominio && condominios.length > 1 ? (
          <Escolha
            rotulo="Condomínio"
            valor={condominioId}
            aoMudar={setCondominioId}
            opcoes={condominios.map((c) => ({ valor: c.id, texto: c.nome }))}
          />
        ) : null}

        {noCondominio && !podeVerOCondominio ? (
          <p className="cartao vazio">
            {superadmin
              ? 'A sua conta administra a plataforma e não tem acesso ao cadastro dos condomínios — nem morador, nem placa, nem histórico. Use "Visão geral" e "Condomínios".'
              : 'Você ainda não está ligado a nenhum condomínio.'}
          </p>
        ) : null}

        {secao === 'visao-geral' ? <VisaoGeral /> : null}
        {secao === 'condominios' ? (
          <Condominios
            temPapelEm={temPapelNoCondominio}
            aoAbrir={(id, nome) => {
              setCondominioId(id);
              setCondominios((atuais) => (atuais.some((c) => c.id === id) ? atuais : [...atuais, { id, nome, situacao: 'ATIVO' }]));
              setSecao('painel');
            }}
          />
        ) : null}
        {secao === 'auditoria-plataforma' ? <AuditoriaDaPlataforma /> : null}

        {podeVerOCondominio ? (
          <>
            {secao === 'painel' ? <Painel condominioId={condominioId} /> : null}
            {secao === 'unidades' ? <Unidades condominioId={condominioId} /> : null}
            {secao === 'moradores' ? (
              <>
                <PedidosDeCadastro condominioId={condominioId} />
                <Moradores condominioId={condominioId} />
              </>
            ) : null}
            {secao === 'veiculos' ? <Veiculos condominioId={condominioId} /> : null}
            {secao === 'visitantes' ? <Visitantes condominioId={condominioId} /> : null}
            {secao === 'historico' ? <Historico condominioId={condominioId} /> : null}
            {secao === 'portoes' ? <Portoes condominioId={condominioId} /> : null}
            {secao === 'portaria' ? <AcessoDaPortaria condominioId={condominioId} /> : null}
            {secao === 'auditoria' ? <Auditoria condominioId={condominioId} /> : null}
          </>
        ) : null}
      </main>
    </>
  );
}
