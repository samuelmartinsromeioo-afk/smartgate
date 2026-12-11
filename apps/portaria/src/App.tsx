/**
 * A tela da portaria.
 *
 * O estado vem de duas fontes, de propósito: um aviso ao vivo (SSE) para a
 * fila aparecer na hora, e uma releitura periódica como rede de segurança. Se
 * o aviso ao vivo cair — e cai, em rede de condomínio —, a tela continua
 * certa alguns segundos depois, em vez de mostrar uma fila velha.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { ErroDaApi, type Estado, type Pessoa, type Visitante, api } from './api.js';
import { Entrar } from './Entrar.js';
import { Fila } from './Fila.js';
import { Placas } from './Placas.js';
import { FaixaDosPortoes, Portoes } from './Portoes.js';
import { Visitantes } from './Visitantes.js';
import { Selo } from './componentes.js';
import { CLASSE } from './componentes.js';
import { dataEHora, resumoDaNuvem } from './dominio.js';

type Aba = 'fila' | 'visitantes' | 'portoes' | 'placas';

const ABAS: readonly { readonly id: Aba; readonly texto: string }[] = [
  { id: 'fila', texto: 'Fila' },
  { id: 'visitantes', texto: 'Visitantes' },
  { id: 'portoes', texto: 'Portões' },
  { id: 'placas', texto: 'Placas' },
];

/** De quanto em quanto tempo reler, quando o aviso ao vivo não está de pé. */
const RELEITURA_MS = 4_000;

export function App() {
  const [pessoa, setPessoa] = useState<Pessoa | null>(null);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [visitantes, setVisitantes] = useState<readonly Visitante[]>([]);
  const [aba, setAba] = useState<Aba>('fila');
  const [erro, setErro] = useState<string | null>(null);
  const [aoVivo, setAoVivo] = useState(false);
  const naFila = useRef(0);

  const recarregar = useCallback(async () => {
    try {
      const e = await api.estado();
      setEstado(e);
      setPessoa(e.pessoa);
      setErro(null);
      // Carro novo na fila: um toque curto, porque ninguém fica olhando a
      // tela. Só quando a fila CRESCE, para não apitar a cada releitura.
      if (e.fila.length > naFila.current) tocar();
      naFila.current = e.fila.length;
    } catch (e: unknown) {
      if (e instanceof ErroDaApi && e.semSessao) {
        setPessoa(null);
        setEstado(null);
        return;
      }
      setErro(e instanceof Error ? e.message : 'Falha ao ler o estado.');
    }
  }, []);

  // Sessão já aberta (a pessoa recarregou a página): o cookie resolve.
  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  useEffect(() => {
    if (pessoa == null) return;
    void api.visitantes().then((r) => setVisitantes(r.visitantes)).catch(() => undefined);
  }, [pessoa, estado?.nuvem.versaoDoPacote]);

  // Avisos ao vivo.
  useEffect(() => {
    if (pessoa == null) return undefined;
    const fonte = new EventSource('/portaria/eventos', { withCredentials: true });
    const mexeu = () => void recarregar();
    fonte.addEventListener('pronto', () => setAoVivo(true));
    fonte.addEventListener('fila', mexeu);
    fonte.addEventListener('portao', mexeu);
    fonte.addEventListener('passagem', mexeu);
    fonte.onerror = () => setAoVivo(false);
    return () => {
      fonte.close();
      setAoVivo(false);
    };
  }, [pessoa, recarregar]);

  // Rede de segurança: relê sempre, mais devagar quando o ao vivo funciona.
  useEffect(() => {
    if (pessoa == null) return undefined;
    const t = setInterval(() => void recarregar(), aoVivo ? RELEITURA_MS * 5 : RELEITURA_MS);
    return () => clearInterval(t);
  }, [pessoa, aoVivo, recarregar]);

  if (pessoa == null || estado == null) {
    return <Entrar aoEntrar={(p) => { setPessoa(p); void recarregar(); }} />;
  }

  const nuvem = resumoDaNuvem(estado.nuvem);
  return (
    <>
      <header className="topo">
        <h1>{estado.condominio ?? 'Portaria'}</h1>
        <FaixaDosPortoes portoes={estado.portoes} />
        <span className="espaco" />
        <Selo icone={nuvem.icone} gravidade={nuvem.gravidade}>
          {nuvem.texto}
        </Selo>
        <span className="fraco">{pessoa.nome}</span>
        <button
          type="button"
          onClick={() => {
            void api.sair().finally(() => {
              setPessoa(null);
              setEstado(null);
            });
          }}
        >
          Sair
        </button>
      </header>

      <main className="corpo">
        {erro != null ? (
          <p className={`cartao ${CLASSE.GRAVE}`} role="alert">
            {erro}
          </p>
        ) : null}

        <nav className="abas" aria-label="Seções da portaria">
          {ABAS.map((a) => (
            <button key={a.id} type="button" aria-current={aba === a.id} onClick={() => setAba(a.id)}>
              {a.texto}
              {a.id === 'fila' && estado.fila.length > 0 ? ` (${estado.fila.length})` : ''}
            </button>
          ))}
        </nav>

        {aba === 'fila' ? <Fila casos={estado.fila} aoResolver={() => void recarregar()} /> : null}
        {aba === 'visitantes' ? <Visitantes visitantes={visitantes} /> : null}
        {aba === 'portoes' ? <Portoes portoes={estado.portoes} pessoa={pessoa} aoAgir={() => void recarregar()} /> : null}
        {aba === 'placas' ? <Placas /> : null}

        {estado.resolvidos.length > 0 ? (
          <section className="cartao" aria-labelledby="titulo-ultimos">
            <h3 id="titulo-ultimos">Últimas decisões</h3>
            <table>
              <thead>
                <tr>
                  <th scope="col">Hora</th>
                  <th scope="col">Placa</th>
                  <th scope="col">O que foi</th>
                </tr>
              </thead>
              <tbody>
                {estado.resolvidos.map((r) => (
                  <tr key={`${r.id}-${r.em}`}>
                    <td>{dataEHora(r.em)}</td>
                    <td>{r.placa ?? 'sem placa'}</td>
                    <td>{DESFECHOS[r.desfecho] ?? r.desfecho}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </main>
    </>
  );
}

const DESFECHOS: Record<string, string> = {
  CONFIRMADO: 'Confirmado na portaria',
  NEGADO: 'Negado na portaria',
  VENCIDO: 'Ninguém atendeu no prazo',
  SUBSTITUIDO: 'O carro tentou de novo',
};

/**
 * Um toque curto quando entra carro na fila. Sem arquivo de áudio: é um
 * oscilador, para não depender de asset nem de permissão. Se o navegador
 * ainda não deixa tocar som (precisa de um clique antes), falha calada — o
 * aviso visual é o que importa.
 */
function tocar(): void {
  try {
    const Contexto = window.AudioContext;
    if (Contexto == null) return;
    const ctx = new Contexto();
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.frequency.value = 880;
    ganho.gain.value = 0.08;
    osc.connect(ganho).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    osc.onended = () => void ctx.close();
  } catch {
    // Sem som: a tela já mostra.
  }
}
