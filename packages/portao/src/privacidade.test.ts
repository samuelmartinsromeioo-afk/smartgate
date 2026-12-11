/**
 * Trava de privacidade (a mesma de `@sg/reconhecimento`): mensagem de
 * ocorrência do portão vai em texto claro para o histórico e para o evento
 * bruto, então NUNCA pode conter placa.
 */
import { describe, expect, it } from 'vitest';

import { MaquinaDoPortao } from './maquina.js';
import { OCORRENCIAS, PORTAO_PADRAO, RECUSAS } from './tipos.js';

const PLACA = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/;
const T0 = new Date('2026-12-10T08:00:00.000Z');
const em = (ms: number) => new Date(T0.getTime() + ms);

describe('nenhuma mensagem do portão contém placa', () => {
  it('as mensagens produzidas numa operação completa não têm placa', () => {
    const mensagens: string[] = [];
    const m = new MaquinaDoPortao('p1', {
      configuracao: { ...PORTAO_PADRAO, prazoDaConfirmacaoMs: 100, tempoMaximoAbertoMs: 100, tempoMaximoDeTransitoMs: 100, prazoDaPortariaMs: 100 },
      entradas: { posicao: 'FECHADO' },
    });
    const colher = (oc: readonly { mensagem: string }[]) => mensagens.push(...oc.map((o) => o.mensagem));

    colher(m.informarFase('AGUARDANDO_PORTARIA', em(0)));
    colher(m.tique(em(200)));
    colher(m.pedir({ id: 'a', origem: 'DECISAO', criadoEm: em(300) }, em(300)).ocorrencias);
    colher(m.pulsoEnviado('a', em(310)));
    colher(m.tique(em(500)));
    colher(m.aplicarEntradas({ fotocelula: 'INTERROMPIDA', borda: true, falha: true, manual: true, emergencia: true }, em(600)));
    colher(m.aplicarEntradas({ fotocelula: 'LIVRE', borda: false, falha: false, manual: false, emergencia: false }, em(700)));
    colher(m.pedir({ id: 'b', origem: 'PORTARIA', criadoEm: em(800), quem: 'porteiro' }, em(800)).ocorrencias);
    colher(m.pulsoFalhou('b', 'relé sem resposta', em(850)));
    colher(m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(900)));
    colher(m.tique(em(1_100)));
    colher(m.limparFalha('tecnico', 'trilho limpo', em(1_200)));
    colher(m.bloquear('sindico', 'manutenção', em(1_300)));
    colher(m.liberar('sindico', em(1_400)));

    expect(mensagens.length).toBeGreaterThan(10);
    for (const msg of mensagens) expect(msg, msg).not.toMatch(PLACA);
  });

  it('nenhum código de recusa ou de ocorrência parece uma placa', () => {
    for (const c of [...RECUSAS, ...OCORRENCIAS]) expect(c).not.toMatch(PLACA);
  });
});
