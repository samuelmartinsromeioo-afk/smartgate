/**
 * O aplicativo do morador.
 *
 * Navegação embaixo, onde o polegar chega, com cinco destinos e nada mais.
 * O morador que tem unidade em dois condomínios escolhe no topo.
 */
import { useCallback, useEffect, useState } from 'react';

import { type MeuCondominio, type UnidadeDoMorador, api, avisarQuandoPerderSessao, guardarAcesso, renovar } from './api.js';
import { Entrar } from './Entrar.js';
import { Avisos, Emergencia, Historico, Inicio, Veiculos, Visitantes, nomeDaUnidade } from './telas.js';
import { Aviso, Escolha } from './comum.js';

type Aba = 'inicio' | 'veiculos' | 'visitantes' | 'historico' | 'avisos';

const ABAS: readonly { readonly id: Aba; readonly texto: string; readonly icone: string }[] = [
  { id: 'inicio', texto: 'Início', icone: '⌂' },
  { id: 'veiculos', texto: 'Veículos', icone: '⬒' },
  { id: 'visitantes', texto: 'Visitantes', icone: '✛' },
  { id: 'historico', texto: 'Histórico', icone: '≡' },
  { id: 'avisos', texto: 'Avisos', icone: '!' },
];

export function App() {
  const [entrou, setEntrou] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [nome, setNome] = useState('');
  const [condominios, setCondominios] = useState<readonly MeuCondominio[]>([]);
  const [condominioId, setCondominioId] = useState('');
  const [aba, setAba] = useState<Aba>('inicio');
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [eu, meus] = await Promise.all([api.eu(), api.condominios()]);
      setNome(eu.nome);
      setCondominios(meus);
      setCondominioId((atual) => (atual !== '' ? atual : (meus[0]?.id ?? '')));
      setEntrou(true);
      setErro(null);
    } catch (e: unknown) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar.');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      if (await renovar()) await carregar();
      setCarregando(false);
    })();
  }, [carregar]);

  useEffect(() => {
    avisarQuandoPerderSessao(() => {
      setEntrou(false);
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

  if (!entrou) {
    return (
      <>
        <Aviso texto={erro} gravidade="ATENCAO" />
        <Entrar
          aoEntrar={() => {
            setErro(null);
            void carregar();
          }}
        />
      </>
    );
  }

  const condominio = condominios.find((c) => c.id === condominioId) ?? null;
  // Dependente só vê a própria unidade; titular com mais de uma escolhe.
  const unidade: UnidadeDoMorador | null = condominio?.unidades.find((u) => u.situacao === 'ATIVA') ?? condominio?.unidades[0] ?? null;

  return (
    <>
      <header className="topo">
        <h1>Meu condomínio</h1>
        <span className="espaco" />
        <span className="fraco">{nome}</span>
        <button
          type="button"
          onClick={() => {
            void api.sair().finally(() => {
              guardarAcesso(null);
              setEntrou(false);
            });
          }}
        >
          Sair
        </button>
      </header>

      <main className="corpo">
        <Aviso texto={erro} gravidade="GRAVE" />

        {condominios.length > 1 ? (
          <Escolha
            rotulo="Condomínio"
            valor={condominioId}
            aoMudar={setCondominioId}
            opcoes={condominios.map((c) => ({ valor: c.id, texto: c.nome }))}
          />
        ) : null}

        {condominio == null ? (
          <p className="cartao vazio">
            A sua conta ainda não está ligada a um condomínio. Fale com a administração.
          </p>
        ) : (
          <>
            {unidade != null && condominio.unidades.length > 1 ? (
              <p className="fraco">Unidade {nomeDaUnidade(unidade)}</p>
            ) : null}
            {aba === 'inicio' ? (
              <>
                <Inicio condominio={condominio} unidade={unidade} />
                <Emergencia condominio={condominio} unidade={unidade} />
              </>
            ) : null}
            {aba === 'veiculos' ? <Veiculos condominio={condominio} unidade={unidade} /> : null}
            {aba === 'visitantes' ? <Visitantes condominio={condominio} unidade={unidade} /> : null}
            {aba === 'historico' ? <Historico condominio={condominio} unidade={unidade} /> : null}
            {aba === 'avisos' ? <Avisos /> : null}
          </>
        )}
      </main>

      <nav className="abas-de-baixo" aria-label="Seções">
        {ABAS.map((a) => (
          <button key={a.id} type="button" aria-current={aba === a.id} onClick={() => setAba(a.id)}>
            <span className="icone" aria-hidden="true">
              {a.icone}
            </span>
            {a.texto}
          </button>
        ))}
      </nav>
    </>
  );
}
