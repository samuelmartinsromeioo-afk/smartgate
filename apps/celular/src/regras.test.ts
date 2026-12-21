/*
 * Cópia do teste do painel (`apps/web/src/regras.test.ts`), porque o módulo
 * também é cópia: o app está fora dos workspaces. Mudou a frase de um lado,
 * mude do outro — é para este teste falhar quando as duas se separarem.
 */
import { describe, expect, it } from 'vitest';

import {
  diasEmTexto,
  frasesDeCarro,
  frasesDeVisitante,
  horaDoDia,
  janelaEmTexto,
  limiteDaUnidadeEmTexto,
  type RegrasDoCondominio,
} from './regras';

const BASE: RegrasDoCondominio = {
  veiculosPorUnidade: null,
  aprovacaoDeVeiculo: 'GESTAO',
  visitantesPermitidos: true,
  prazoMaximoDeVisitanteDias: 30,
  visitantesSimultaneosPorUnidade: 3,
  vagasDeVisitante: 2,
  horariosDeVisitante: [],
};

describe('hora do dia', () => {
  it('escreve meia-noite e meio-dia por extenso', () => {
    expect(horaDoDia(0)).toBe('meia-noite');
    expect(horaDoDia(1440)).toBe('meia-noite');
    expect(horaDoDia(720)).toBe('meio-dia');
  });

  it('escreve hora cheia sem minutos e hora quebrada com dois dígitos', () => {
    expect(horaDoDia(480)).toBe('8h');
    expect(horaDoDia(1050)).toBe('17h30');
    expect(horaDoDia(485)).toBe('8h05');
  });
});

describe('dias da semana', () => {
  it('junta os casos comuns numa expressão só', () => {
    expect(diasEmTexto([1, 2, 3, 4, 5])).toBe('de segunda a sexta');
    expect(diasEmTexto([0, 6])).toBe('sábado e domingo');
    expect(diasEmTexto([0, 1, 2, 3, 4, 5, 6])).toBe('todos os dias');
  });

  it('lista os demais em ordem, sem repetir', () => {
    expect(diasEmTexto([3, 1, 1])).toBe('segunda e quarta');
    expect(diasEmTexto([5])).toBe('sexta');
  });

  it('não quebra com dia fora da faixa', () => {
    expect(diasEmTexto([9])).toBe('nenhum dia');
  });

  it('escreve a janela inteira', () => {
    expect(janelaEmTexto({ dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1080 })).toBe('de segunda a sexta, das 8h às 18h');
  });
});

describe('limite de carros da unidade', () => {
  it('a exceção da unidade substitui o limite do condomínio, para mais ou para menos', () => {
    expect(limiteDaUnidadeEmTexto(3, 1)).toBe('3 carros (exceção)');
    expect(limiteDaUnidadeEmTexto(1, 4)).toBe('1 carro (exceção)');
  });

  it('sem exceção, vale o do condomínio', () => {
    expect(limiteDaUnidadeEmTexto(null, 2)).toBe('2 carros');
  });

  it('sem nenhum dos dois, não há limite', () => {
    expect(limiteDaUnidadeEmTexto(null, null)).toBe('sem limite');
  });
});

describe('regras de carro', () => {
  it('diz o limite e concorda o plural', () => {
    expect(frasesDeCarro({ ...BASE, veiculosPorUnidade: 1 })[0]).toBe('Cada apartamento pode ter no máximo 1 carro.');
    expect(frasesDeCarro({ ...BASE, veiculosPorUnidade: 2 })[0]).toContain('no máximo 2 carros');
  });

  it('sem limite configurado, diz isso em vez de omitir', () => {
    expect(frasesDeCarro(BASE)[0]).toBe('Não há limite de carros por apartamento.');
  });

  it('avisa quando há apartamento com limite diferente, e só então', () => {
    expect(frasesDeCarro(BASE, 0).join(' ')).not.toContain('limite diferente');
    expect(frasesDeCarro(BASE, 1).join(' ')).toContain('Um apartamento tem limite diferente');
    expect(frasesDeCarro(BASE, 4).join(' ')).toContain('4 apartamentos têm limite diferente');
  });

  it('diz se o carro do morador espera aprovação', () => {
    expect(frasesDeCarro({ ...BASE, aprovacaoDeVeiculo: 'GESTAO' }).join(' ')).toContain('espera a sua aprovação');
    expect(frasesDeCarro({ ...BASE, aprovacaoDeVeiculo: 'AUTOMATICA' }).join(' ')).toContain('já entra liberado');
  });
});

describe('regras de visitante', () => {
  it('quando o condomínio não aceita visitante, essa é a única frase', () => {
    const f = frasesDeVisitante({ ...BASE, visitantesPermitidos: false });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('não aceita visitante de carro');
  });

  it('diz prazo, liberações por apartamento, vagas e horário', () => {
    const f = frasesDeVisitante(BASE).join(' ');
    expect(f).toContain('até 30 dias');
    expect(f).toContain('3 liberações ao mesmo tempo');
    expect(f).toContain('2 vagas de visitante');
    expect(f).toContain('a qualquer hora');
  });

  // As duas frases abaixo são o motivo desta tela: explicam "liberei o
  // visitante e mesmo assim ele não entrou". Uma manda para a portaria, a outra
  // nega — e dizer uma pela outra manda o síndico atrás do problema errado.
  it('vaga ocupada manda para a portaria; fora do horário o portão nega', () => {
    expect(frasesDeVisitante({ ...BASE, vagasDeVisitante: 0 }).join(' ')).toContain('passa pela portaria');
    expect(frasesDeVisitante({ ...BASE, vagasDeVisitante: 2 }).join(' ')).toContain('mandado para a portaria');

    const comHorario = frasesDeVisitante({
      ...BASE,
      horariosDeVisitante: [{ dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1080 }],
    }).join(' ');
    expect(comHorario).toContain('de segunda a sexta, das 8h às 18h');
    expect(comHorario).toContain('o portão nega');
    expect(comHorario).toContain('quem já está dentro consegue sair');
  });

  it('escreve mais de uma janela de horário', () => {
    const f = frasesDeVisitante({
      ...BASE,
      horariosDeVisitante: [
        { dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1080 },
        { dias: [6], inicio: 540, fim: 720 },
      ],
    }).join(' ');
    expect(f).toContain('de segunda a sexta, das 8h às 18h');
    expect(f).toContain('sábado, das 9h ao meio-dia');
  });
});
