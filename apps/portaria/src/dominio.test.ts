/**
 * O teste que mais importa aqui é o último: ele falha quando a regra ou o
 * portão ganham um motivo novo e ninguém escreveu o texto que a portaria vai
 * ler. Sem ele, um alerta novo apareceria na tela como `TENTATIVAS_REPETIDAS`
 * — jargão nosso, inútil para quem está no portão.
 */
import { OCORRENCIAS, RECUSAS } from '@sg/portao';
import { describe, expect, it } from 'vitest';

import { ROTULOS, estadoDoPortao, faltam, piorGravidade, placaLegivel, resumoDaNuvem, rotulo } from './dominio.js';

describe('rótulos', () => {
  it('traduzem o jargão para linguagem de portaria', () => {
    expect(rotulo('SEGUNDA_LEITURA_INDISPONIVEL').texto).toBe('O servidor não conseguiu conferir a placa');
    expect(rotulo('POSSIVEL_CARONA').gravidade).toBe('GRAVE');
  });

  it('todo rótulo tem ícone, para não depender de cor', () => {
    for (const [codigo, r] of Object.entries(ROTULOS)) {
      expect(r.icone.length, codigo).toBeGreaterThan(0);
      expect(r.texto.length, codigo).toBeGreaterThan(3);
    }
  });

  it('código sem rótulo mostra a mensagem do servidor, não desaparece', () => {
    expect(rotulo('CODIGO_NOVO', 'Aconteceu algo novo.').texto).toBe('Aconteceu algo novo.');
    expect(rotulo('CODIGO_NOVO').texto).toBe('CODIGO_NOVO');
  });

  it('nenhum rótulo contém placa (eles vão para a tela e para o log)', () => {
    for (const [codigo, r] of Object.entries(ROTULOS)) {
      expect(r.texto, codigo).not.toMatch(/[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/);
    }
  });

  it('a pior gravidade é a que manda no caso', () => {
    expect(piorGravidade(['CONFIANCA_MEDIA', 'POSSIVEL_CARONA'])).toBe('GRAVE');
    expect(piorGravidade(['CONFIANCA_MEDIA'])).toBe('ATENCAO');
    expect(piorGravidade(['MORADOR_AUTORIZADO'])).toBe('INFORMACAO');
    expect(piorGravidade([])).toBe('INFORMACAO');
  });
});

describe('placa e tempo', () => {
  it('a placa sai legível para quem lê em voz alta', () => {
    expect(placaLegivel('ABC1D23')).toBe('ABC 1D23');
    expect(placaLegivel(null)).toBe('sem placa');
  });

  it('o tempo é dito em palavras, e "venceu" não é "0 s"', () => {
    const agora = Date.parse('2026-12-11T12:00:00Z');
    expect(faltam('2026-12-11T12:00:40Z', agora)).toBe('falta 40 s');
    expect(faltam('2026-12-11T12:01:00Z', agora)).toBe('falta 1 min');
    expect(faltam('2026-12-11T12:30:00Z', agora)).toBe('faltam 30 min');
    expect(faltam('2026-12-11T15:00:00Z', agora)).toBe('faltam 3 h');
    expect(faltam('2026-12-13T12:00:00Z', agora)).toBe('faltam 2 dias');
    expect(faltam('2026-12-11T11:59:00Z', agora)).toBe('venceu');
    expect(faltam('qualquer coisa', agora)).toBe('');
  });
});

describe('estado do portão', () => {
  it('cada estado da máquina tem texto de portaria', () => {
    for (const e of [
      'FECHADO', 'VEICULO_DETECTADO', 'PLACA_EM_PROCESSAMENTO', 'AGUARDANDO_AUTORIZACAO',
      'AGUARDANDO_PORTARIA', 'AUTORIZADO', 'COMANDO_ENVIADO', 'ABRINDO', 'ABERTO', 'FECHANDO',
      'BLOQUEADO', 'FALHA', 'MANUAL', 'EMERGENCIA', 'DESCONHECIDO',
    ]) {
      expect(estadoDoPortao(e).texto, e).not.toBe(e);
    }
  });

  it('portão em falha ou bloqueado é grave', () => {
    expect(estadoDoPortao('FALHA').gravidade).toBe('GRAVE');
    expect(estadoDoPortao('BLOQUEADO').gravidade).toBe('GRAVE');
  });
});

describe('faixa da nuvem', () => {
  const agora = Date.parse('2026-12-11T12:00:00Z');

  it('conectado é informação', () => {
    expect(resumoDaNuvem({ conectado: true, ultimaSincronizacao: null }, agora).gravidade).toBe('INFORMACAO');
  });

  it('internet caída há pouco não assusta, mas avisa', () => {
    const r = resumoDaNuvem({ conectado: false, ultimaSincronizacao: '2026-12-11T09:00:00Z' }, agora);
    expect(r.gravidade).toBe('ATENCAO');
    expect(r.texto).toContain('portão continua funcionando');
  });

  it('muitos dias sem sincronizar diz o que muda na prática', () => {
    const r = resumoDaNuvem({ conectado: false, ultimaSincronizacao: '2026-12-08T12:00:00Z' }, agora);
    expect(r.gravidade).toBe('GRAVE');
    expect(r.texto).toContain('3 dias');
    expect(r.texto).toContain('visitante novo não entra');
  });

  it('sem cadastros e sem internet manda chamar o suporte', () => {
    expect(resumoDaNuvem({ conectado: false, ultimaSincronizacao: null }, agora).texto).toContain('suporte');
  });
});

/**
 * Trava de sincronia: a tela da portaria é escrita à mão, e os motivos vêm de
 * outro pacote. Quando alguém acrescenta um motivo lá, este teste falha aqui.
 */
describe('nada fica sem tradução', () => {
  it('todo motivo que a decisão pode emitir tem rótulo', async () => {
    const regras = await import('@sg/regras');
    // A lista de códigos não existe em tempo de execução (é tipo), então ela
    // é extraída do código-fonte da regra: é a fonte da verdade.
    const { readFileSync } = await import('node:fs');
    const fonte = readFileSync('packages/regras/src/decisao.ts', 'utf8');
    const bloco = /export type CodigoDoMotivo =([\s\S]*?);/.exec(fonte)?.[1] ?? '';
    const codigos = [...bloco.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1] as string);
    expect(codigos.length).toBeGreaterThan(30);
    const semRotulo = codigos.filter((c) => ROTULOS[c] == null);
    expect(semRotulo, `sem texto de portaria: ${semRotulo.join(', ')}`).toEqual([]);
    expect(typeof regras.decidirAcesso).toBe('function');
  });

  it('as recusas e ocorrências do portão aparecem em português na tela', () => {
    // Estas não precisam de rótulo próprio (a mensagem do servidor já vem em
    // português), mas nenhuma pode parecer uma placa nem ficar vazia.
    for (const c of [...RECUSAS, ...OCORRENCIAS]) {
      expect(rotulo(c, `mensagem de ${c}`).texto.length).toBeGreaterThan(3);
    }
  });
});
