/**
 * O estado que todas as telas compartilham: quem entrou, em que condomínio e o
 * cliente da API já com a sessão dentro.
 *
 * Ao abrir, o app tenta renovar com o que está no cofre do aparelho. Dá certo:
 * entra direto. Não dá: pede para entrar de novo, sem explicar token nem sessão.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { Cliente } from './api/cliente';
import { ErroDaApi } from './api/erros';
import { rotas, type Rotas } from './api/rotas';
import { condominioDeGestao, ehDaPlataforma, ehGestao as calcularGestao } from './papel';
import type { Eu, MeuCondominio, PedidoDeCadastro } from './tipos/smartgate';

interface Estado {
  readonly pronto: boolean;
  readonly entrou: boolean;
  readonly eu: Eu | null;
  readonly condominio: MeuCondominio | null;
  readonly ehGestao: boolean;
  /** Conta de plataforma: este aplicativo não é para ela. */
  readonly ehDaPlataforma: boolean;
  /** Pedido esperando o síndico, se houver. É o que segura a pessoa na antessala. */
  readonly pedidoPendente: PedidoDeCadastro | null;
  /** O último pedido recusado ainda não "lido", para mostrar o motivo. */
  readonly pedidoRecusado: PedidoDeCadastro | null;
  readonly api: Rotas;
  readonly cliente: Cliente;
  readonly semEndereco: boolean;
  carregarQuemSou(): Promise<void>;
  sair(): Promise<void>;
}

const Contexto = createContext<Estado | null>(null);

export function ProvedorDoApp({ children, cliente }: { children: React.ReactNode; cliente?: Cliente }) {
  const oCliente = useMemo(() => cliente ?? new Cliente(), [cliente]);
  const api = useMemo(() => rotas(oCliente), [oCliente]);

  const [pronto, setPronto] = useState(false);
  const [eu, setEu] = useState<Eu | null>(null);
  const [condominio, setCondominio] = useState<MeuCondominio | null>(null);
  const [pedidos, setPedidos] = useState<readonly PedidoDeCadastro[]>([]);

  const carregarQuemSou = useCallback(async () => {
    const quem = await api.eu();
    setEu(quem);
    const meus = await api.meusCondominios().catch(() => [] as MeuCondominio[]);
    // Abre no condomínio em que a pessoa manda; não mandando em nenhum, no
    // primeiro em que ela mora.
    setCondominio(condominioDeGestao(meus) ?? meus[0] ?? null);
    // Sem condomínio nenhum, a pessoa pode estar esperando aprovação: é o que
    // decide entre "peça o código ao síndico" e "seu pedido está com ele".
    setPedidos(meus.length === 0 ? await api.meusPedidos().catch(() => []) : []);
  }, [api]);

  const sair = useCallback(async () => {
    // Avisar a API é o que revoga a sessão na hora; se falhar, o cofre é limpo
    // do mesmo jeito — sair tem de funcionar mesmo sem internet.
    await api.sair().catch(() => undefined);
    await oCliente.sessao.sair();
    setEu(null);
    setCondominio(null);
  }, [api, oCliente]);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        if (oCliente.temEndereco() && (await oCliente.sessao.temSessaoGuardada())) {
          const acesso = await oCliente.sessao.renovar();
          if (acesso != null) await carregarQuemSou();
        }
      } catch (e: unknown) {
        // Renovação recusada ao abrir não é erro para mostrar: é só "entre de novo".
        if (!(e instanceof ErroDaApi)) throw e;
      } finally {
        if (vivo) setPronto(true);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [oCliente, carregarQuemSou]);

  const valor = useMemo<Estado>(
    () => ({
      pronto,
      entrou: eu != null,
      eu,
      condominio,
      ehGestao: calcularGestao(condominio),
      ehDaPlataforma: ehDaPlataforma(eu) && condominio == null,
      pedidoPendente: pedidos.find((p) => p.situacao === 'PENDENTE') ?? null,
      pedidoRecusado: pedidos.find((p) => p.situacao === 'RECUSADO') ?? null,
      api,
      cliente: oCliente,
      semEndereco: !oCliente.temEndereco(),
      carregarQuemSou,
      sair,
    }),
    [pronto, eu, condominio, pedidos, api, oCliente, carregarQuemSou, sair],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useApp(): Estado {
  const v = useContext(Contexto);
  if (v == null) throw new Error('useApp fora do ProvedorDoApp');
  return v;
}
