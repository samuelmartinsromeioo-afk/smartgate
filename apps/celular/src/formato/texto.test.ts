import { describe, expect, it } from 'vitest';

import { ate, carrosEsperando, oQueAconteceu, placa, quando, tipoDeEmergencia, unidade } from './texto';

/**
 * O relógio é fixo em todos os testes de data. Sem isso, "ontem" passa de dia e
 * o teste falha de madrugada — o tipo de falha que faz gente desconfiar da suíte
 * em vez do código.
 */
const AGORA = new Date(2026, 11, 16, 15, 0, 0); // 16/12/2026, quarta-feira, 15h

describe('quando: data em palavra de gente', () => {
  it('diz "hoje às" com a hora', () => {
    expect(quando(new Date(2026, 11, 16, 14, 30), AGORA)).toBe('hoje às 14:30');
  });

  it('diz "ontem às" mesmo que falte menos de 24 horas', () => {
    // 16/12 às 15h menos 20 horas = 15/12 às 19h: é ontem, não "há 20 horas".
    expect(quando(new Date(2026, 11, 15, 19, 10), AGORA)).toBe('ontem às 19:10');
  });

  it('usa o dia da semana dentro dos próximos dias', () => {
    expect(quando(new Date(2026, 11, 14, 8, 5), AGORA)).toBe('segunda-feira às 8:05');
  });

  it('cai para dia/mês quando passa de uma semana', () => {
    expect(quando(new Date(2026, 11, 1, 8, 5), AGORA)).toBe('01/12 às 8:05');
  });

  it('entende "amanhã", porque liberação de visitante olha para a frente', () => {
    expect(quando(new Date(2026, 11, 17, 18, 0), AGORA)).toBe('amanhã às 18:00');
  });

  it('põe zero no minuto, nunca "9:5"', () => {
    expect(quando(new Date(2026, 11, 16, 9, 5), AGORA)).toBe('hoje às 9:05');
  });

  it('nunca mostra data técnica, mesmo com lixo na entrada', () => {
    expect(quando('nada disso', AGORA)).toBe('data desconhecida');
  });

  /**
   * Este é o teste que faltava, e a falta dele custou uma tela branca: a lista
   * de veículos da API não traz a data do pedido, então `v.criadoEm` chegava
   * `undefined` e `undefined.getTime()` derrubava a tela de Carros inteira.
   *
   * Campo que falta tem de virar linha sem data, nunca tela que não abre.
   */
  it('não quebra quando o campo de data não veio da API', () => {
    expect(quando(undefined, AGORA)).toBe('data não informada');
    expect(quando(null, AGORA)).toBe('data não informada');
  });

  it('aceita o texto ISO que a API manda', () => {
    const iso = new Date(2026, 11, 16, 10, 0).toISOString();
    expect(quando(iso, AGORA)).toBe('hoje às 10:00');
  });
});

describe('ate: prazo do visitante', () => {
  it('escreve "até hoje às 18:00"', () => {
    expect(ate(new Date(2026, 11, 16, 18, 0), AGORA)).toBe('até hoje às 18:00');
  });

  it('não escreve "até data não informada" quando o prazo falta', () => {
    expect(ate(undefined, AGORA)).toBe('sem prazo informado');
  });
});

describe('placa', () => {
  it('separa o padrão antigo', () => {
    expect(placa('ABC1234')).toBe('ABC-1234');
  });

  it('separa o padrão Mercosul', () => {
    expect(placa('ABC1D23')).toBe('ABC-1D23');
  });

  it('limpa espaço, traço e caixa antes de decidir', () => {
    expect(placa(' abc-1d23 ')).toBe('ABC-1D23');
  });

  it('devolve como veio o que não é placa, em vez de inventar separador', () => {
    expect(placa('SEM PLACA')).toBe('SEM PLACA');
    expect(placa('AB123')).toBe('AB123');
  });

  it('não quebra sem placa: o histórico tem passagem com leitura falhada', () => {
    expect(placa(null)).toBe('sem placa');
    expect(placa(undefined)).toBe('sem placa');
    expect(placa('   ')).toBe('sem placa');
  });
});

describe('unidade', () => {
  it('escreve bloco e apartamento por extenso', () => {
    expect(unidade({ bloco: 'C', numero: '101' })).toBe('Bloco C, apartamento 101');
  });

  it('vira "Casa" quando não há bloco, porque condomínio de casas não tem', () => {
    expect(unidade({ bloco: '', numero: '14' })).toBe('Casa 14');
    expect(unidade({ bloco: null, numero: '14' })).toBe('Casa 14');
  });

  it('não quebra quando a unidade não veio', () => {
    expect(unidade(null)).toBe('unidade não informada');
  });
});

describe('carrosEsperando: singular, plural e nenhum', () => {
  it.each([
    [0, 'Nenhum carro esperando'],
    [1, '1 carro esperando sua aprovação'],
    [3, '3 carros esperando sua aprovação'],
  ])('%i → %s', (n, esperado) => {
    expect(carrosEsperando(n)).toBe(esperado);
  });
});

describe('oQueAconteceu: nada de ENTRADA/ABRIR na tela', () => {
  it.each([
    ['ABRIR', 'ENTRADA', 'entrou'],
    ['ABRIR', 'SAIDA', 'saiu'],
    ['NEGAR', 'ENTRADA', 'entrada negada'],
    ['NEGAR', 'SAIDA', 'saída negada'],
    ['CONSULTAR_PORTARIA', 'ENTRADA', 'foi para a portaria decidir'],
  ])('%s %s → %s', (acao, sentido, esperado) => {
    expect(oQueAconteceu(acao, sentido)).toBe(esperado);
  });
});

describe('tipoDeEmergencia', () => {
  it('explica o tipo em vez de mostrar a palavra do banco', () => {
    expect(tipoDeEmergencia('SAUDE')).toBe('Ambulância / problema de saúde');
    expect(tipoDeEmergencia('QUALQUER_COISA')).toBe('Emergência');
  });
});
