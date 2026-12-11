// @vitest-environment jsdom
/**
 * Testes do aplicativo do morador. O que vale travar aqui:
 *
 *  - o aplicativo NÃO tem botão de abrir portão (§12.4 é explícito);
 *  - o veículo novo diz que não abre nada até ser aprovado;
 *  - o prazo de visitante oferecido respeita o limite do condomínio;
 *  - a emergência exige confirmação e explica que não abre o portão.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Api from './api.js';
import type { MeuCondominio } from './api.js';

const api = {
  veiculos: vi.fn(),
  criarVeiculo: vi.fn(),
  pedirAviso: vi.fn(),
  tirarAviso: vi.fn(),
  liberacoes: vi.fn(),
  liberar: vi.fn(),
  cancelarLiberacao: vi.fn(),
  encurtarLiberacao: vi.fn(),
  acessos: vi.fn(),
  avisos: vi.fn(),
  marcarLido: vi.fn(),
  preferencias: vi.fn(),
  salvarPreferencias: vi.fn(),
  configuracao: vi.fn(),
  acionarEmergencia: vi.fn(),
  emergencias: vi.fn(),
  encerrarEmergencia: vi.fn(),
};

vi.mock('./api.js', async () => {
  const real = await vi.importActual<typeof Api>('./api.js');
  return { ...real, api, guardarAcesso: vi.fn(), avisarQuandoPerderSessao: vi.fn(), renovar: vi.fn().mockResolvedValue(false) };
});

const { Avisos, Emergencia, Inicio, Veiculos, Visitantes } = await import('./telas.js');

const UNIDADE = { moradorId: 'm1', tipo: 'TITULAR' as const, id: 'un1', bloco: 'A', numero: '101', situacao: 'ATIVA' };
const CONDOMINIO: MeuCondominio = { id: 'c1', nome: 'Residencial Teste', papeis: ['MORADOR'], unidades: [UNIDADE] };

const desabilitado = (e: HTMLElement) => (e as HTMLButtonElement).disabled;
const digitar = async (campo: HTMLElement, texto: string) => {
  const { fireEvent } = await import('@testing-library/dom');
  fireEvent.change(campo, { target: { value: texto } });
};
const clicar = async (botao: HTMLElement) => {
  const { fireEvent } = await import('@testing-library/dom');
  fireEvent.click(botao);
};

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.veiculos.mockResolvedValue([]);
  api.liberacoes.mockResolvedValue([]);
  api.avisos.mockResolvedValue([]);
  api.emergencias.mockResolvedValue([]);
  api.acessos.mockResolvedValue([]);
  api.preferencias.mockResolvedValue({ VEICULO_PASSOU: true, VISITANTE_PASSOU: false });
  api.configuracao.mockResolvedValue({ prazoMaximoDeVisitanteDias: 30, visitantesPermitidos: true });
});
afterEach(cleanup);

describe('o aplicativo não abre portão', () => {
  it('nenhuma tela do morador oferece abrir', async () => {
    const { container } = render(
      <>
        <Inicio condominio={CONDOMINIO} unidade={UNIDADE} />
        <Veiculos condominio={CONDOMINIO} unidade={UNIDADE} />
        <Visitantes condominio={CONDOMINIO} unidade={UNIDADE} />
      </>,
    );
    await waitFor(() => expect(api.veiculos).toHaveBeenCalled());
    const botoes = [...container.querySelectorAll('button')].map((b) => b.textContent ?? '');
    expect(botoes.some((t) => /abrir|portão agora|acionar portão/i.test(t))).toBe(false);
  });
});

describe('veículos', () => {
  it('diz que o veículo não abre nada até ser aprovado', async () => {
    api.criarVeiculo.mockResolvedValue({ id: 'v1', placa: 'ABC1D23', situacao: 'PENDENTE', cor: 'prata', categoria: 'CARRO', unidadeId: 'un1', bloqueioPermanente: false, bloqueadoAte: null });
    render(<Veiculos condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(desabilitado(screen.getByRole('button', { name: /enviar para aprovação/i }))).toBe(true);
    await digitar(screen.getByLabelText('Placa *'), 'abc1d23');
    await digitar(screen.getByLabelText('Cor *'), 'prata');
    await clicar(screen.getByRole('button', { name: /enviar para aprovação/i }));
    expect(await screen.findByText(/precisa aprovar antes de ele abrir o portão/i)).toBeTruthy();
  });

  it('a chave de aviso por veículo mostra o estado em palavras', async () => {
    api.veiculos.mockResolvedValue([
      { id: 'v1', placa: 'ABC1D23', cor: 'prata', categoria: 'CARRO', situacao: 'ATIVO', unidadeId: 'un1', bloqueioPermanente: false, bloqueadoAte: null, avisarMe: true },
    ]);
    render(<Veiculos condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText('avisos ligados')).toBeTruthy();
    await clicar(screen.getByRole('button', { name: /parar de me avisar/i }));
    await waitFor(() => expect(api.tirarAviso).toHaveBeenCalledWith('c1', 'v1'));
  });

  it('veículo bloqueado pela administração aparece como tal', async () => {
    api.veiculos.mockResolvedValue([
      { id: 'v1', placa: 'ABC1D23', cor: 'prata', categoria: 'CARRO', situacao: 'ATIVO', unidadeId: 'un1', bloqueioPermanente: true, bloqueadoAte: null },
    ]);
    render(<Veiculos condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText('bloqueado pela administração')).toBeTruthy();
  });
});

describe('liberar visitante', () => {
  it('oferece só os prazos que o condomínio permite', async () => {
    api.configuracao.mockResolvedValue({ prazoMaximoDeVisitanteDias: 2, visitantesPermitidos: true });
    render(<Visitantes condominio={CONDOMINIO} unidade={UNIDADE} />);
    await waitFor(() => expect(screen.getByText(/permite até 2 dias/i)).toBeTruthy());
    expect(screen.getByRole('button', { name: '1 dia' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2 dias' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '10 dias' })).toBeNull();
    expect(screen.queryByRole('button', { name: '1 mês' })).toBeNull();
  });

  it('manda a duração escolhida e diz até quando vale', async () => {
    api.liberar.mockResolvedValue({ id: 'l1', placa: 'XYZ9A88', de: '2026-12-11T10:00:00Z', ate: '2026-12-12T10:00:00Z', canceladaEm: null, unidadeId: 'un1', cor: 'preto', categoria: 'CARRO' });
    render(<Visitantes condominio={CONDOMINIO} unidade={UNIDADE} />);
    await digitar(screen.getByLabelText(/placa do visitante/i), 'xyz9a88');
    await digitar(screen.getByLabelText(/cor do carro/i), 'preto');
    await clicar(screen.getByRole('button', { name: '2 dias' }));
    await clicar(screen.getByRole('button', { name: /liberar visitante/i }));
    await waitFor(() =>
      expect(api.liberar).toHaveBeenCalledWith('c1', expect.objectContaining({ placa: 'XYZ9A88', duracao: '2d', avisarMorador: true })),
    );
    expect(await screen.findByText(/a portaria já está sabendo/i)).toBeTruthy();
  });

  it('quando o condomínio não aceita visitante, explica e bloqueia', async () => {
    api.configuracao.mockResolvedValue({ prazoMaximoDeVisitanteDias: 30, visitantesPermitidos: false });
    render(<Visitantes condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText(/não está aceitando visitante de carro/i)).toBeTruthy();
    await digitar(screen.getByLabelText(/placa do visitante/i), 'xyz9a88');
    await digitar(screen.getByLabelText(/cor do carro/i), 'preto');
    expect(desabilitado(screen.getByRole('button', { name: /liberar visitante/i }))).toBe(true);
  });

  it('mostra se a liberação já chegou à portaria', async () => {
    api.liberacoes.mockResolvedValue([
      { id: 'l1', placa: 'XYZ9A88', cor: 'preto', categoria: 'CARRO', de: new Date(Date.now() - 1000).toISOString(), ate: new Date(Date.now() + 3_600_000).toISOString(), canceladaEm: null, unidadeId: 'un1', naPortaria: false },
    ]);
    render(<Visitantes condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText('indo para a portaria')).toBeTruthy();
  });
});

describe('emergência', () => {
  it('explica que não abre o portão e exige confirmação', async () => {
    api.acionarEmergencia.mockResolvedValue({ id: 'e1', ate: '2026-12-11T12:20:00Z' });
    render(<Emergencia condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText(/não abre o portão agora/i)).toBeTruthy();
    await clicar(screen.getByRole('button', { name: /chamei uma emergência/i }));
    // Um clique só não aciona: aparece a confirmação.
    expect(api.acionarEmergencia).not.toHaveBeenCalled();
    await clicar(screen.getByRole('button', { name: /confirmar: eu chamei/i }));
    await waitFor(() => expect(api.acionarEmergencia).toHaveBeenCalledWith('c1', { unidadeId: 'un1', tipo: 'SAUDE' }));
  });

  it('com emergência aberta, mostra até quando vale e deixa encerrar', async () => {
    api.emergencias.mockResolvedValue([{ id: 'e1', de: new Date().toISOString(), ate: new Date(Date.now() + 600_000).toISOString(), tipo: 'SAUDE', encerradaEm: null }]);
    render(<Emergencia condominio={CONDOMINIO} unidade={UNIDADE} />);
    expect(await screen.findByText(/portaria e o síndico foram avisados/i)).toBeTruthy();
    await clicar(screen.getByRole('button', { name: /já foi atendido/i }));
    await waitFor(() => expect(api.encerrarEmergencia).toHaveBeenCalledWith('c1', 'e1'));
  });
});

describe('avisos', () => {
  it('deixa desligar o que é opcional e diz o que nunca se desliga', async () => {
    api.salvarPreferencias.mockResolvedValue({ VEICULO_PASSOU: false, VISITANTE_PASSOU: false });
    render(<Avisos />);
    expect(await screen.findByText(/sempre chegam/i)).toBeTruthy();
    const desligar = screen.getAllByRole('button', { name: 'Desligar' });
    await clicar(desligar[0] as HTMLElement);
    await waitFor(() => expect(api.salvarPreferencias).toHaveBeenCalledWith({ VEICULO_PASSOU: false }));
  });
});
