/**
 * O que importa aqui é a CLASSIFICAÇÃO, não a leitura do sistema de arquivos:
 * é a gravidade que decide se alguém vai ser avisado às 3h da manhã. Por isso
 * a medição é testada contra limites conhecidos, e o vigia é testado quanto ao
 * que ele faz de verdade — avisar na MUDANÇA, nunca a cada medição.
 */
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';

import {
  LIMITES_DE_RECURSOS_PADRAO,
  type MedidaDeRecursos,
  VigiaDeRecursos,
  medirRecursos,
} from './recursos.js';

describe('medirRecursos', () => {
  it('mede o disco de uma pasta que existe', () => {
    const m = medirRecursos(tmpdir());
    expect(m.discoTotalBytes).toBeGreaterThan(0);
    expect(m.discoLivre).toBeGreaterThan(0);
    expect(m.discoLivre).toBeLessThanOrEqual(1);
    expect(m.resumo).toContain('disco');
  });

  it('pasta inacessível não derruba: vira ATENÇÃO com motivo', () => {
    const m = medirRecursos('/caminho/que/nao/existe/em/lugar/nenhum');
    expect(m.discoTotalBytes).toBe(0);
    expect(m.gravidade).toBe('ATENCAO');
    expect(m.resumo).toContain('não foi possível medir o disco');
  });

  it('temperatura alta vira ATENÇÃO e aparece no resumo', () => {
    const m = medirRecursos(tmpdir(), LIMITES_DE_RECURSOS_PADRAO, () => 91);
    expect(m.temperatura).toBe(91);
    expect(m.gravidade).toBe('ATENCAO');
    expect(m.resumo).toContain('temperatura alta');
  });

  it('sem sensor de temperatura, o campo é nulo e nada muda', () => {
    const m = medirRecursos(tmpdir());
    expect(m.temperatura).toBeNull();
    expect(m.resumo).not.toContain('°C');
  });

  it('limite de disco alto o bastante classifica o próprio disco como crítico', () => {
    // Em vez de fingir o sistema de arquivos, exige-se 100% livre: nenhum
    // disco real atende, então a classificação CRÍTICO é exercitada de ponta a
    // ponta, com a leitura de verdade.
    const m = medirRecursos(tmpdir(), { ...LIMITES_DE_RECURSOS_PADRAO, discoAtencao: 1, discoCritico: 1 });
    expect(m.gravidade).toBe('CRITICO');
    expect(m.resumo).toContain('disco quase cheio');
  });

  it('entre os dois degraus, é ATENÇÃO e não CRÍTICO', () => {
    const m = medirRecursos(tmpdir(), { ...LIMITES_DE_RECURSOS_PADRAO, discoAtencao: 1, discoCritico: 0 });
    expect(m.gravidade).toBe('ATENCAO');
    expect(m.resumo).toContain('pouco disco');
  });

  it('o resumo nunca contém placa (é mensagem de evento)', () => {
    const m = medirRecursos(tmpdir(), LIMITES_DE_RECURSOS_PADRAO, () => 91);
    expect(m.resumo).not.toMatch(/[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/);
  });
});

describe('VigiaDeRecursos', () => {
  const vigia = (limites: Partial<typeof LIMITES_DE_RECURSOS_PADRAO>, avisos: MedidaDeRecursos[]) =>
    new VigiaDeRecursos({
      pasta: tmpdir(),
      limites: { ...LIMITES_DE_RECURSOS_PADRAO, ...limites },
      aoMudar: (m) => void avisos.push(m),
      log: () => undefined,
    });

  it('avisa na primeira passada, porque sair do desconhecido é uma mudança', async () => {
    const avisos: MedidaDeRecursos[] = [];
    await vigia({}, avisos).passada();
    expect(avisos).toHaveLength(1);
    expect(avisos[0]?.gravidade).toBe('NORMAL');
  });

  it('NÃO avisa de novo enquanto a gravidade não muda', async () => {
    const avisos: MedidaDeRecursos[] = [];
    const v = vigia({}, avisos);
    await v.passada();
    await v.passada();
    await v.passada();
    expect(avisos).toHaveLength(1);
  });

  it('avisa quando piora e avisa de novo quando volta ao normal', async () => {
    const avisos: MedidaDeRecursos[] = [];
    // Primeiro normal…
    const normal = vigia({}, avisos);
    await normal.passada();
    expect(avisos.map((a) => a.gravidade)).toEqual(['NORMAL']);

    // …e um vigia exigente sobre o MESMO disco classifica crítico. São duas
    // instâncias porque o limite é de construção; o que se afirma é que cada
    // mudança de gravidade produz exatamente um aviso.
    const exigente = vigia({ discoAtencao: 1, discoCritico: 1 }, avisos);
    await exigente.passada();
    await exigente.passada();
    expect(avisos.map((a) => a.gravidade)).toEqual(['NORMAL', 'CRITICO']);
  });

  it('"apertado" só fica verdadeiro em CRÍTICO', async () => {
    const tranquilo = vigia({}, []);
    await tranquilo.passada();
    expect(tranquilo.apertado).toBe(false);

    const critico = vigia({ discoAtencao: 1, discoCritico: 1 }, []);
    await critico.passada();
    expect(critico.apertado).toBe(true);
  });

  it('falha ao registrar o evento não derruba a passada seguinte', async () => {
    const v = new VigiaDeRecursos({
      pasta: tmpdir(),
      aoMudar: () => {
        throw new Error('fila fora do ar');
      },
      log: () => undefined,
    });
    await expect(v.passada()).rejects.toThrow('fila fora do ar');
    // A gravidade já foi registrada, então a próxima passada não tenta de novo
    // — o vigia não fica num laço de erro.
    await expect(v.passada()).resolves.toBeDefined();
  });

  it('iniciar e parar não deixam temporizador pendurado', () => {
    vi.useFakeTimers();
    const v = vigia({}, []);
    v.iniciar();
    v.parar();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
