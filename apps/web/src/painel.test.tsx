// @vitest-environment jsdom
/**
 * Testes dos painéis. O que vale testar aqui é o que teria consequência:
 * o fluxo de duas etapas (que protege quem mexe em cadastro), o segredo que
 * aparece uma única vez, e a configuração que só manda o que mudou.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as Api from './api.js';

const api = {
  entrar: vi.fn(),
  mfa: vi.fn(),
  configurarMfa: vi.fn(),
  ativarMfa: vi.fn(),
  sair: vi.fn(),
  eu: vi.fn(),
  meusCondominios: vi.fn(),
  pessoasDaPortaria: vi.fn(),
  definirSenhaDaPortaria: vi.fn(),
  revogarSenhaDaPortaria: vi.fn(),
  configuracao: vi.fn(),
  salvarConfiguracao: vi.fn(),
  configuracaoDaPlataforma: vi.fn(),
  salvarConfiguracaoDaPlataforma: vi.fn(),
  alterarPortao: vi.fn(),
  acessos: vi.fn(),
  acessosCsv: vi.fn(),
  visaoGeral: vi.fn(),
  portoes: vi.fn(),
  portoesDaPlataforma: vi.fn(),
  criarPortao: vi.fn(),
  condominios: vi.fn(),
};

vi.mock('./api.js', async () => {
  const real = await vi.importActual<typeof Api>('./api.js');
  return { ...real, api, guardarAcesso: vi.fn(), avisarQuandoPerderSessao: vi.fn(), renovar: vi.fn().mockResolvedValue(false) };
});

const { Entrar } = await import('./Entrar.js');
const { AcessoDaPortaria, Configuracao, Historico, Portoes } = await import('./condominio.js');
const { Condominios, VisaoGeral } = await import('./plataforma.js');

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
  // Escolher um condomínio em "Instalar e administrar" renderiza as regras
  // dele, lidas da plataforma: sem um valor padrão, todo teste que escolhe um
  // condomínio quebra ao chamar `.then` em `undefined`.
  api.configuracaoDaPlataforma.mockResolvedValue({ nome: 'Alfa', configuracao: {} });
});
afterEach(cleanup);

describe('entrar no painel', () => {
  it('senha certa sem MFA entra direto', async () => {
    api.entrar.mockResolvedValue({ etapa: 'PRONTO', acesso: 'a', renovacao: 'r' });
    const aoEntrar = vi.fn();
    render(<Entrar aoEntrar={aoEntrar} />);
    await digitar(screen.getByLabelText(/e-mail/i), 'sindico@exemplo.com');
    await digitar(screen.getByLabelText('Senha *'), 'uma-senha-longa');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(aoEntrar).toHaveBeenCalled());
  });

  it('quando a conta tem duas etapas, pede o código', async () => {
    api.entrar.mockResolvedValue({ etapa: 'MFA', desafio: 'd1' });
    api.mfa.mockResolvedValue({ etapa: 'PRONTO', acesso: 'a', renovacao: 'r' });
    const aoEntrar = vi.fn();
    render(<Entrar aoEntrar={aoEntrar} />);
    await digitar(screen.getByLabelText(/e-mail/i), 'sindico@exemplo.com');
    await digitar(screen.getByLabelText('Senha *'), 'uma-senha-longa');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    const campo = await screen.findByLabelText('Código');
    expect(desabilitado(screen.getByRole('button', { name: 'Confirmar' }))).toBe(true);
    await digitar(campo, '123456');
    await clicar(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(api.mfa).toHaveBeenCalledWith('d1', '123456'));
  });

  it('na primeira vez, mostra como cadastrar o aplicativo', async () => {
    api.entrar.mockResolvedValue({ etapa: 'CONFIGURAR_MFA', desafio: 'd2' });
    api.configurarMfa.mockResolvedValue({ segredo: 'JBSWY3DPEHPK3PXP', url: 'otpauth://totp/SmartGate:a@b?secret=JBSWY3DPEHPK3PXP' });
    render(<Entrar aoEntrar={vi.fn()} />);
    await digitar(screen.getByLabelText(/e-mail/i), 'a@b.com');
    await digitar(screen.getByLabelText('Senha *'), 'uma-senha-longa');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/otpauth:\/\/totp/)).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
  });

  it('os códigos de recuperação aparecem antes de entrar, uma vez só', async () => {
    api.entrar.mockResolvedValue({ etapa: 'PRONTO', acesso: 'a', renovacao: 'r', codigosDeRecuperacao: ['aaa-111', 'bbb-222'] });
    const aoEntrar = vi.fn();
    render(<Entrar aoEntrar={aoEntrar} />);
    await digitar(screen.getByLabelText(/e-mail/i), 'a@b.com');
    await digitar(screen.getByLabelText('Senha *'), 'uma-senha-longa');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/aaa-111/)).toBeTruthy();
    expect(aoEntrar).not.toHaveBeenCalled();
    await clicar(screen.getByRole('button', { name: /guardei/i }));
    expect(aoEntrar).toHaveBeenCalled();
  });

  it('erro da API aparece em português', async () => {
    api.entrar.mockRejectedValue(new Error('E-mail ou senha incorretos.'));
    render(<Entrar aoEntrar={vi.fn()} />);
    await digitar(screen.getByLabelText(/e-mail/i), 'a@b.com');
    await digitar(screen.getByLabelText('Senha *'), 'errada-errada');
    await clicar(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('E-mail ou senha incorretos.')).toBeTruthy();
  });
});

describe('acesso à portaria', () => {
  it('mostra quem não tem senha como "não entra"', async () => {
    api.pessoasDaPortaria.mockResolvedValue([
      { id: 'u1', nome: 'Ana', email: 'ana@e.com', papeis: ['PORTEIRO'], senhaDefinidaEm: null },
      { id: 'u2', nome: 'Beto', email: 'beto@e.com', papeis: ['SINDICO'], senhaDefinidaEm: '2026-12-10T12:00:00Z' },
    ]);
    render(<AcessoDaPortaria condominioId="c1" />);
    expect(await screen.findByText('sem senha: não entra')).toBeTruthy();
    expect(screen.getByText(/definida/)).toBeTruthy();
  });

  it('a senha gerada aparece na tela, com o aviso de que é uma vez só', async () => {
    api.pessoasDaPortaria.mockResolvedValue([{ id: 'u1', nome: 'Ana', email: 'ana@e.com', papeis: ['PORTEIRO'], senhaDefinidaEm: null }]);
    api.definirSenhaDaPortaria.mockResolvedValue({ usuarioId: 'u1', nome: 'Ana', senha: 'k7m2-9qx4-vb3t' });
    render(<AcessoDaPortaria condominioId="c1" />);
    await clicar(await screen.findByRole('button', { name: 'Gerar senha' }));
    expect(await screen.findByText('k7m2-9qx4-vb3t')).toBeTruthy();
    expect(screen.getByText(/uma vez/i)).toBeTruthy();
  });

  it('explica por que a senha da portaria é separada da conta', async () => {
    api.pessoasDaPortaria.mockResolvedValue([]);
    render(<AcessoDaPortaria condominioId="c1" />);
    expect(await screen.findByText(/não abre este painel/i)).toBeTruthy();
  });
});

describe('configuração', () => {
  const atual = {
    visitantesPermitidos: true,
    vagasDeVisitante: 2,
    prazoMaximoDeVisitanteDias: 30,
    visitantesSimultaneosPorUnidade: 3,
    minutosDoModoEmergencia: 20,
    diasMaximosSemSincronizar: 7,
    exigirDuasLeituras: true,
    saidaLivre: true,
  };

  it('só manda o que mudou, e exige dizer quem pediu', async () => {
    api.configuracao.mockResolvedValue(atual);
    api.configuracaoDaPlataforma.mockResolvedValue({ nome: 'Alfa', configuracao: atual });
    api.salvarConfiguracaoDaPlataforma.mockResolvedValue(atual);
    render(<Configuracao condominioId="c1" editavel />);
    const vagas = await screen.findByLabelText(/vagas de visitante/i);
    expect(desabilitado(screen.getByRole('button', { name: 'Salvar' }))).toBe(true);

    await digitar(vagas, '5');
    // Mudou o valor, mas ainda sem a origem do pedido: continua travado. É o
    // que impede a plataforma de alterar regra sem dizer a mando de quem — sem
    // isso, o poder só teria mudado de mãos.
    expect(desabilitado(screen.getByRole('button', { name: 'Salvar' }))).toBe(true);

    await digitar(screen.getByLabelText(/quem pediu esta mudança/i), 'ata da assembleia de 15/12');
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(api.salvarConfiguracaoDaPlataforma).toHaveBeenCalledWith('c1', { vagasDeVisitante: 5 }, 'ata da assembleia de 15/12'),
    );
  });

  /** A tela da gestão é de consulta: é o centro da mudança de 21/12/2026. */
  it('para a gestão, não oferece salvar nem pede origem do pedido', async () => {
    api.configuracao.mockResolvedValue(atual);
    render(<Configuracao condominioId="c1" />);
    await screen.findByLabelText(/vagas de visitante/i);
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.queryByLabelText(/quem pediu esta mudança/i)).toBeNull();
    expect(screen.getByText(/peça à administração do sistema/i)).toBeTruthy();
  });

  it('e mostra os valores, travados, para a gestão poder consultar', async () => {
    api.configuracao.mockResolvedValue(atual);
    render(<Configuracao condominioId="c1" />);
    const vagas = (await screen.findByLabelText(/vagas de visitante/i)) as HTMLInputElement;
    expect(vagas.disabled).toBe(true);
    expect(vagas.value).toBe(String(atual.vagasDeVisitante));
  });

  it('avisa o que desligar as duas leituras significa', async () => {
    api.configuracao.mockResolvedValue(atual);
    render(<Configuracao condominioId="c1" editavel />);
    expect(await screen.findByText(/aumenta a chance de abrir para placa lida errado/i)).toBeTruthy();
  });
});

describe('histórico', () => {
  it('exporta CSV e avisa que a exportação é auditada', async () => {
    api.acessos.mockResolvedValue([]);
    api.portoes.mockResolvedValue([]);
    api.acessosCsv.mockResolvedValue('id,ocorrido_em\n1,2026-12-11');
    // jsdom não baixa arquivo: o que importa é a chamada e o aviso.
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<Historico condominioId="c1" />);
    await clicar(await screen.findByRole('button', { name: /exportar csv/i }));
    await waitFor(() => expect(api.acessosCsv).toHaveBeenCalled());
    expect(await screen.findByText(/registrada na auditoria/i)).toBeTruthy();
  });
});

describe('visão geral da plataforma', () => {
  it('diz de relance quantos precisam de atenção', async () => {
    api.visaoGeral.mockResolvedValue([
      { id: 'c1', nome: 'Alfa', situacao: 'ATIVO', versaoDosCadastros: 3, saudavel: true, semServidor: false, servidores: [{ id: 's1', nome: 'p', ultimoContatoEm: new Date().toISOString(), versaoAplicada: 3, versaoDoSoftware: '0.1.0', minutosSemContato: 0, online: true, atualizado: true, inventario: null, inventarioEm: null }] },
      { id: 'c2', nome: 'Beta', situacao: 'ATIVO', versaoDosCadastros: 5, saudavel: false, semServidor: true, servidores: [] },
    ]);
    render(<VisaoGeral />);
    expect(await screen.findByText('Alfa')).toBeTruthy();
    expect(screen.getByText('precisam de atenção')).toBeTruthy();
    expect(screen.getByText('não instalado')).toBeTruthy();
  });
});

/**
 * Portão é instalação física e entra no contrato: quem cadastra é a
 * plataforma. O síndico vê a lista, sem formulário — a API também recusa, mas
 * a tela não oferece o que daria erro.
 */
describe('portões', () => {
  const portoes = [
    { id: 'g1', nome: 'Portão social', sentido: 'ENTRADA', ativo: true, abrePeloLaco: false },
    { id: 'g2', nome: 'Saída', sentido: 'SAIDA', ativo: true, abrePeloLaco: true },
  ];

  it('o síndico vê os portões, mas não tem como criar', async () => {
    api.portoes.mockResolvedValue(portoes);
    render(<Portoes condominioId="c1" />);
    expect(await screen.findByText('Portão social')).toBeTruthy();
    expect(screen.getByText('abre pelo laço')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/fale com o suporte/i)).toBeTruthy();
    expect(api.criarPortao).not.toHaveBeenCalled();
  });

  it('a plataforma cadastra o portão no condomínio escolhido e vê o id para o portoes.json', async () => {
    api.condominios.mockResolvedValue([{ id: 'c1', nome: 'Alfa', situacao: 'ATIVO' }]);
    api.portoesDaPlataforma.mockResolvedValue([portoes[0]]);
    api.criarPortao.mockResolvedValue(portoes[1]);
    render(<Condominios aoAbrir={vi.fn()} temPapelEm={() => false} />);
    await screen.findByText(/instalar e administrar/i);
    await digitar(screen.getByLabelText(/^condomínio$/i), 'c1');

    expect(await screen.findByText('g1')).toBeTruthy();
    const cadastrar = screen.getByRole('button', { name: 'Cadastrar portão' });
    expect(desabilitado(cadastrar)).toBe(true);
    await digitar(screen.getByLabelText(/nome do portão/i), '  Saída  ');
    await digitar(screen.getByLabelText(/^sentido$/i), 'SAIDA');
    await digitar(screen.getByLabelText(/abre pelo laço/i), 'sim');
    await clicar(cadastrar);
    await waitFor(() => expect(api.criarPortao).toHaveBeenCalledWith('c1', 'Saída', 'SAIDA', true));
    expect(await screen.findByText(/portão cadastrado/i)).toBeTruthy();
  });

  it('nome repetido volta com a mensagem da API', async () => {
    api.condominios.mockResolvedValue([{ id: 'c1', nome: 'Alfa', situacao: 'ATIVO' }]);
    api.portoesDaPlataforma.mockResolvedValue([portoes[0]]);
    api.criarPortao.mockRejectedValue(new Error('Já existe um portão com este nome neste condomínio.'));
    render(<Condominios aoAbrir={vi.fn()} temPapelEm={() => false} />);
    await screen.findByText(/instalar e administrar/i);
    await digitar(screen.getByLabelText(/^condomínio$/i), 'c1');
    await digitar(await screen.findByLabelText(/nome do portão/i), 'Portão social');
    await clicar(screen.getByRole('button', { name: 'Cadastrar portão' }));
    expect(await screen.findByText(/já existe um portão com este nome/i)).toBeTruthy();
  });
});

describe('administrar condomínios, como plataforma', () => {
  const abrir = async (temPapel: boolean) => {
    api.condominios.mockResolvedValue([{ id: 'c1', nome: 'Alfa', situacao: 'ATIVO' }]);
    api.portoesDaPlataforma.mockResolvedValue([]);
    render(<Condominios aoAbrir={vi.fn()} temPapelEm={() => temPapel} />);
    await screen.findByText(/instalar e administrar/i);
    await digitar(screen.getByLabelText(/^condomínio$/i), 'c1');
  };

  /**
   * O botão levava a uma tela que responde 403: administrar a plataforma não dá
   * acesso ao cadastro de nenhum condomínio. Sem papel lá, ele não aparece — e
   * no lugar dele fica a explicação, porque sumir sem dizer por quê também
   * confunde.
   */
  it('sem papel no condomínio, não oferece abrir o painel dele', async () => {
    await abrir(false);
    expect(screen.queryByRole('button', { name: /abrir o painel deste condomínio/i })).toBeNull();
    expect(screen.getByText(/não lê o cadastro deles/i)).toBeTruthy();
  });

  it('com papel no condomínio, oferece abrir e não explica nada', async () => {
    await abrir(true);
    expect(await screen.findByRole('button', { name: /abrir o painel deste condomínio/i })).toBeTruthy();
    expect(screen.queryByText(/não lê o cadastro deles/i)).toBeNull();
  });
});
