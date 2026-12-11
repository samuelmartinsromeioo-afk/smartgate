// @vitest-environment jsdom
/**
 * Testes da tela, com DOM de verdade.
 *
 * O que vale testar numa tela de portaria não é o layout: é o que ela IMPEDE
 * e o que ela NÃO deixa de dizer. Negar sem motivo, dizer "abriu" quando o
 * portão recusou e esconder o alerta de quem não vê cor são os três erros que
 * machucariam de verdade.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Api from './api.js';
import type { Caso, Pessoa } from './api.js';

const api = {
  pessoas: vi.fn(),
  entrar: vi.fn(),
  sair: vi.fn(),
  estado: vi.fn(),
  visitantes: vi.fn(),
  confirmar: vi.fn(),
  negar: vi.fn(),
  abrirPortao: vi.fn(),
  bloquearPortao: vi.fn(),
  liberarPortao: vi.fn(),
  limparFalha: vi.fn(),
  bloquearPlaca: vi.fn(),
  liberarPlaca: vi.fn(),
};

vi.mock('./api.js', async () => {
  const real = await vi.importActual<typeof Api>('./api.js');
  return { ...real, api };
});

const { Entrar } = await import('./Entrar.js');
const { Fila } = await import('./Fila.js');
const { Placas } = await import('./Placas.js');

const PORTEIRO: Pessoa = { id: 'u1', nome: 'Ana Porteira', papel: 'PORTEIRO' };

function caso(o: Partial<Caso> = {}): Caso {
  return {
    id: 'evt-1',
    em: new Date().toISOString(),
    vencEm: new Date(Date.now() + 90_000).toISOString(),
    camera: 'cam-entrada',
    portaoId: null,
    sentido: 'ENTRADA',
    placa: 'ABC1D23',
    tipo: 'MORADOR',
    motivos: ['Leitura com confiança intermediária.'],
    codigos: ['CONFIANCA_MEDIA'],
    confianca: 0.74,
    quadros: 4,
    quadrosLegiveis: 3,
    cor: 'prata',
    corConfiavel: true,
    categoria: 'CARRO',
    imagem: null,
    ...o,
  };
}

/** Botão desabilitado, sem precisar de matcher extra. */
const desabilitado = (elemento: HTMLElement) => (elemento as HTMLButtonElement).disabled;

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
});
afterEach(cleanup);

describe('entrada na portaria', () => {
  it('mostra os nomes e só deixa entrar depois de escolher um', async () => {
    api.pessoas.mockResolvedValue({ pessoas: [PORTEIRO, { id: 'u2', nome: 'Beto Síndico', papel: 'SINDICO' }] });
    render(<Entrar aoEntrar={() => undefined} />);
    await screen.findByRole('button', { name: 'Ana Porteira' });
    expect(desabilitado(screen.getByLabelText(/senha da portaria/i))).toBe(true);
    await clicar(screen.getByRole('button', { name: 'Ana Porteira' }));
    expect(desabilitado(screen.getByLabelText(/senha da portaria/i))).toBe(false);
  });

  it('senha errada aparece na tela, em português', async () => {
    api.pessoas.mockResolvedValue({ pessoas: [PORTEIRO] });
    api.entrar.mockRejectedValue(new Error('Nome ou senha da portaria não conferem.'));
    render(<Entrar aoEntrar={() => undefined} />);
    await clicar(await screen.findByRole('button', { name: 'Ana Porteira' }));
    await digitar(screen.getByLabelText(/senha da portaria/i), 'errada');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('Nome ou senha da portaria não conferem.')).toBeTruthy();
  });

  it('sem ninguém com senha, explica o que fazer em vez de dar erro', async () => {
    api.pessoas.mockResolvedValue({ pessoas: [] });
    render(<Entrar aoEntrar={() => undefined} />);
    expect(await screen.findByText(/peça ao síndico/i)).toBeTruthy();
  });
});

describe('fila', () => {
  it('a placa aparece grande e o motivo em palavras, com ícone', async () => {
    render(<Fila casos={[caso()]} aoResolver={() => undefined} />);
    expect(screen.getByText('ABC 1D23')).toBeTruthy();
    // O texto é o traduzido, não o código do sistema.
    expect(screen.getByText('Leitura com confiança média')).toBeTruthy();
    expect(screen.queryByText('CONFIANCA_MEDIA')).toBeNull();
    // Cada motivo tem um ícone além da cor (§12.3).
    const item = screen.getByText('Leitura com confiança média').closest('li');
    expect(item?.querySelector('.icone')?.textContent).toBe('!');
  });

  it('motivo sem tradução ainda aparece, com a frase do servidor', () => {
    render(
      <Fila
        casos={[caso({ codigos: ['INVENTADO_AMANHA'], motivos: ['Aconteceu algo que a tela ainda não conhece.'] })]}
        aoResolver={() => undefined}
      />,
    );
    expect(screen.getByText('Aconteceu algo que a tela ainda não conhece.')).toBeTruthy();
  });

  it('negar fica bloqueado até o motivo ser escrito', async () => {
    render(<Fila casos={[caso()]} aoResolver={() => undefined} />);
    const negar = screen.getByRole('button', { name: /escreva o motivo/i });
    expect(desabilitado(negar)).toBe(true);
    await digitar(screen.getByLabelText(/por que você está decidindo/i), 'o carro não bate com o cadastro');
    expect(desabilitado(screen.getByRole('button', { name: 'Negar entrada' }))).toBe(false);
  });

  it('avisa antes de clicar quando o motivo tem placa', async () => {
    render(<Fila casos={[caso()]} aoResolver={() => undefined} />);
    await digitar(screen.getByLabelText(/por que você está decidindo/i), 'a ABC1D23 não bate');
    expect(screen.getByText(/não escreva a placa aqui/i)).toBeTruthy();
  });

  it('confirmar com o portão recusando NÃO diz que abriu', async () => {
    api.confirmar.mockResolvedValue({ ok: true, portao: { ok: false, codigo: 'OBSTRUCAO_NO_PORTAO', mensagem: 'Há alguém no vão do portão.' } });
    render(<Fila casos={[caso()]} aoResolver={() => undefined} />);
    await clicar(screen.getByRole('button', { name: 'Confirmar e abrir' }));
    const aviso = await screen.findByText(/o portão não abriu/i);
    expect(aviso.textContent).toContain('Há alguém no vão do portão.');
    expect(aviso.textContent).toContain('Abra manualmente');
  });

  it('confirmar com o portão abrindo diz que o comando saiu', async () => {
    api.confirmar.mockResolvedValue({ ok: true, portao: { ok: true } });
    render(<Fila casos={[caso()]} aoResolver={() => undefined} />);
    await clicar(screen.getByRole('button', { name: 'Confirmar e abrir' }));
    expect(await screen.findByText(/o comando de abrir saiu/i)).toBeTruthy();
  });

  it('fila vazia explica para que serve a tela', () => {
    render(<Fila casos={[]} aoResolver={() => undefined} />);
    expect(screen.getByText(/quando o sistema tiver dúvida/i)).toBeTruthy();
  });

  it('caso grave avisa para conferir com atenção', () => {
    render(<Fila casos={[caso({ codigos: ['POSSIVEL_CARONA'], motivos: ['x'] })]} aoResolver={() => undefined} />);
    expect(screen.getByText('Confira com atenção')).toBeTruthy();
  });
});

describe('bloquear placa', () => {
  it('só libera o botão com placa completa e motivo', async () => {
    render(<Placas />);
    const bloquear = screen.getByRole('button', { name: /bloquear esta placa/i });
    expect(desabilitado(bloquear)).toBe(true);
    await digitar(screen.getByLabelText('Placa'), 'abc1d23');
    expect(desabilitado(bloquear)).toBe(true);
    await digitar(screen.getByLabelText(/motivo/i), 'veiculo de terceiro na vaga');
    expect(desabilitado(bloquear)).toBe(false);
  });

  it('manda a placa canônica e mostra até quando vale', async () => {
    api.bloquearPlaca.mockResolvedValue({ placa: 'ABC1D23', validoAte: '2026-12-11T20:00:00Z' });
    render(<Placas />);
    await digitar(screen.getByLabelText('Placa'), 'abc-1d23');
    await digitar(screen.getByLabelText(/motivo/i), 'veiculo de terceiro na vaga');
    await clicar(screen.getByRole('button', { name: /bloquear esta placa/i }));
    await waitFor(() => expect(api.bloquearPlaca).toHaveBeenCalledWith('ABC1D23', 'veiculo de terceiro na vaga', 12));
    expect(await screen.findByText(/bloqueada a placa abc 1d23/i)).toBeTruthy();
  });

  it('o prazo máximo oferecido é de três dias', () => {
    render(<Placas />);
    const opcoes = [...screen.getByLabelText(/por quanto tempo/i).querySelectorAll('option')].map((o) => o.textContent);
    expect(opcoes).toEqual(['2 horas', '12 horas', '1 dia', '3 dias (máximo)']);
  });
});
