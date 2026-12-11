import { describe, expect, it } from 'vitest';

import { MaquinaDoPortao } from './maquina.js';
import { type ConfiguracaoDoPortao, PORTAO_PADRAO, type PedidoDeAbertura } from './tipos.js';

const T0 = new Date('2026-12-10T08:00:00.000Z');
const em = (ms: number) => new Date(T0.getTime() + ms);

function pedido(parcial: Partial<PedidoDeAbertura> = {}): PedidoDeAbertura {
  return { id: parcial.id ?? crypto.randomUUID(), origem: 'DECISAO', criadoEm: parcial.criadoEm ?? T0, ...parcial };
}

function maquina(cfg: Partial<ConfiguracaoDoPortao> = {}, entradas = {}) {
  return new MaquinaDoPortao('p1', { configuracao: { ...PORTAO_PADRAO, ...cfg }, entradas });
}

const codigos = (oc: readonly { codigo: string }[]) => oc.map((o) => o.codigo);

describe('estado é o que o equipamento diz', () => {
  it('sem sensor nenhum, o estado é DESCONHECIDO e não FECHADO', () => {
    expect(maquina().estado).toBe('DESCONHECIDO');
  });

  it('comando aceito não significa aberto: fica em COMANDO_ENVIADO', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    const r = m.pedir(pedido(), em(10));
    expect(r.veredito.aceito).toBe(true);
    expect(m.estado).toBe('COMANDO_ENVIADO');
  });

  it('o portão só vira ABRINDO quando o sensor de posição se mexe', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    m.pedir(pedido(), em(10));
    m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(1_200));
    expect(m.estado).toBe('ABRINDO');
    m.aplicarEntradas({ posicao: 'ABERTO' }, em(6_000));
    expect(m.estado).toBe('ABERTO');
  });

  it('do aberto para o intermediário é FECHANDO, e depois FECHADO', () => {
    const m = maquina({}, { posicao: 'ABERTO' });
    m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(1_000));
    expect(m.estado).toBe('FECHANDO');
    m.aplicarEntradas({ posicao: 'FECHADO' }, em(9_000));
    expect(m.estado).toBe('FECHADO');
  });

  it('comando sem sensor de posição vira "não confirmado", e não falha', () => {
    const m = maquina({ prazoDaConfirmacaoMs: 1_000 });
    m.pedir(pedido(), em(0));
    const oc = m.tique(em(1_500));
    expect(codigos(oc)).toContain('ABERTURA_NAO_CONFIRMADA');
    expect(oc.find((o) => o.codigo === 'ABERTURA_NAO_CONFIRMADA')?.gravidade).toBe('INFO');
    expect(m.estado).toBe('DESCONHECIDO');
  });

  it('com sensor de posição parado, abertura não confirmada é alerta', () => {
    const m = maquina({ prazoDaConfirmacaoMs: 1_000 }, { posicao: 'FECHADO' });
    m.pedir(pedido(), em(0));
    const oc = m.tique(em(1_500));
    expect(oc.find((o) => o.codigo === 'ABERTURA_NAO_CONFIRMADA')?.gravidade).toBe('ALERTA');
    expect(m.estado).toBe('FECHADO');
  });

  it('três aberturas não confirmadas seguidas prendem o portão em FALHA', () => {
    const m = maquina({ prazoDaConfirmacaoMs: 1_000, intervaloMinimoEntrePulsosMs: 0 }, { posicao: 'FECHADO' });
    for (let i = 0; i < 3; i += 1) {
      m.pedir(pedido(), em(i * 2_000));
      m.tique(em(i * 2_000 + 1_500));
    }
    expect(m.estado).toBe('FALHA');
    expect(m.pedir(pedido({ criadoEm: em(7_000) }), em(7_000)).veredito).toMatchObject({ codigo: 'CENTRAL_EM_FALHA' });
  });
});

describe('precedência: sinais físicos vencem o software', () => {
  it('emergência vence tudo', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    m.informarFase('AGUARDANDO_AUTORIZACAO', em(0));
    m.aplicarEntradas({ emergencia: true, falha: true, manual: true }, em(100));
    expect(m.estado).toBe('EMERGENCIA');
  });

  it('falha da central vence operação manual e bloqueio', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    m.bloquear('sindico', 'manutenção', em(0));
    m.aplicarEntradas({ falha: true, manual: true }, em(100));
    expect(m.estado).toBe('FALHA');
  });

  it('operação manual vence bloqueio', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    m.bloquear('sindico', 'manutenção', em(0));
    m.aplicarEntradas({ manual: true }, em(100));
    expect(m.estado).toBe('MANUAL');
  });

  it('sensor dizendo ABERTO vence a fase de software', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    m.informarFase('AUTORIZADO', em(0));
    m.aplicarEntradas({ posicao: 'ABERTO' }, em(100));
    expect(m.estado).toBe('ABERTO');
  });
});

describe('verificações locais antes do comando', () => {
  it('fotocélula interrompida não recebe comando', () => {
    const m = maquina({}, { posicao: 'FECHADO', fotocelula: 'INTERROMPIDA' });
    expect(m.pedir(pedido(), em(0)).veredito).toMatchObject({ aceito: false, codigo: 'OBSTRUCAO_NO_PORTAO' });
  });

  it('borda de segurança acionada não recebe comando', () => {
    const m = maquina({}, { posicao: 'FECHADO', borda: true });
    expect(m.pedir(pedido(), em(0)).veredito).toMatchObject({ codigo: 'BORDA_ACIONADA' });
  });

  it('portão já aberto não recebe pulso (seria mandar fechar)', () => {
    const m = maquina({}, { posicao: 'ABERTO' });
    expect(m.pedir(pedido(), em(0)).veredito).toMatchObject({ codigo: 'PORTAO_JA_ABERTO' });
  });

  it('portão em movimento não recebe comando novo', () => {
    const m = maquina({}, { posicao: 'INTERMEDIARIO' });
    expect(m.pedir(pedido(), em(0)).veredito).toMatchObject({ codigo: 'COMANDO_EM_ANDAMENTO' });
  });

  it('pedido vencido não abre', () => {
    const m = maquina({ validadeDoPedidoMs: 5_000 }, { posicao: 'FECHADO' });
    expect(m.pedir(pedido({ criadoEm: T0 }), em(6_000)).veredito).toMatchObject({ codigo: 'PEDIDO_VENCIDO' });
  });

  it('pedido do futuro não abre (relógio mexido)', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    expect(m.pedir(pedido({ criadoEm: em(60_000) }), em(0)).veredito).toMatchObject({ codigo: 'PEDIDO_VENCIDO' });
  });

  it('o mesmo pedido não abre duas vezes', () => {
    const m = maquina({ intervaloMinimoEntrePulsosMs: 0 }, { posicao: 'FECHADO' });
    const p = pedido();
    expect(m.pedir(p, em(0)).veredito.aceito).toBe(true);
    m.aplicarEntradas({ posicao: 'FECHADO' }, em(10_000));
    expect(m.pedir(p, em(10_000)).veredito).toMatchObject({ codigo: 'PEDIDO_REPETIDO' });
  });

  it('dois pulsos seguidos demais são recusados', () => {
    const m = maquina({ intervaloMinimoEntrePulsosMs: 3_000, prazoDaConfirmacaoMs: 500 }, { posicao: 'FECHADO' });
    m.pedir(pedido(), em(0));
    m.tique(em(600));
    expect(m.pedir(pedido({ criadoEm: em(1_000) }), em(1_000)).veredito).toMatchObject({ codigo: 'PULSO_MUITO_SEGUIDO' });
  });

  it('pulsos demais no minuto prendem o portão em falha', () => {
    // Sem sensor de posição, para o teto por minuto ser a única coisa em jogo.
    const m = maquina({ pulsosMaximosPorMinuto: 3, intervaloMinimoEntrePulsosMs: 0, prazoDaConfirmacaoMs: 100 });
    for (let i = 0; i < 3; i += 1) {
      expect(m.pedir(pedido({ criadoEm: em(i * 200) }), em(i * 200)).veredito.aceito).toBe(true);
      m.tique(em(i * 200 + 150));
    }
    const r = m.pedir(pedido({ criadoEm: em(1_000) }), em(1_000));
    expect(r.veredito).toMatchObject({ codigo: 'PULSOS_DEMAIS' });
    expect(m.estado).toBe('FALHA');
    expect(m.emFalhaPresa).toBe('PULSOS_DEMAIS');
  });

  it('portão de saída livre não recebe comando automático, mas recebe o da portaria', () => {
    const m = maquina({ abrePeloLaco: true }, { posicao: 'FECHADO' });
    expect(m.pedir(pedido({ origem: 'DECISAO' }), em(0)).veredito).toMatchObject({ codigo: 'ABRE_PELO_LACO' });
    expect(m.pedir(pedido({ origem: 'PORTARIA', quem: 'porteiro' }), em(0)).veredito.aceito).toBe(true);
  });

  it('bloqueado recusa até pedido da portaria, mas não o de emergência', () => {
    const m = maquina({ intervaloMinimoEntrePulsosMs: 0 }, { posicao: 'FECHADO' });
    m.bloquear('sindico', 'obra no portão', em(0));
    expect(m.pedir(pedido({ origem: 'PORTARIA' }), em(100)).veredito).toMatchObject({ codigo: 'PORTAO_BLOQUEADO' });
    expect(m.pedir(pedido({ origem: 'EMERGENCIA', motivo: 'bombeiros' }), em(200)).veredito.aceito).toBe(true);
  });

  it('o pulso nunca passa do teto absoluto, nem com configuração errada', () => {
    const m = maquina({ duracaoDoPulsoMs: 60_000 }, { posicao: 'FECHADO' });
    const v = m.pedir(pedido(), em(0)).veredito;
    expect(v.aceito && v.pulsoMs).toBe(2_000);
  });

  it('pulso que não saiu não conta para o intervalo', () => {
    const m = maquina({ intervaloMinimoEntrePulsosMs: 3_000 }, { posicao: 'FECHADO' });
    const p = pedido();
    m.pedir(p, em(0));
    m.pulsoFalhou(p.id, 'relé não respondeu', em(50));
    expect(m.pedir(pedido({ criadoEm: em(100) }), em(100)).veredito.aceito).toBe(true);
  });
});

describe('prazos', () => {
  it('portaria que não responde solta a fase', () => {
    const m = maquina({ prazoDaPortariaMs: 10_000 }, { posicao: 'FECHADO' });
    m.informarFase('AGUARDANDO_PORTARIA', em(0));
    expect(m.estado).toBe('AGUARDANDO_PORTARIA');
    const oc = m.tique(em(11_000));
    expect(codigos(oc)).toContain('PORTARIA_NAO_RESPONDEU');
    expect(m.estado).toBe('FECHADO');
  });

  it('portão preso em movimento vira falha', () => {
    const m = maquina({ tempoMaximoDeTransitoMs: 5_000 }, { posicao: 'FECHADO' });
    m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(0));
    const oc = m.tique(em(6_000));
    expect(codigos(oc)).toContain('PORTAO_TRAVADO');
    expect(m.estado).toBe('FALHA');
  });

  it('aberto demais alerta uma vez, não a cada tique', () => {
    const m = maquina({ tempoMaximoAbertoMs: 5_000 }, { posicao: 'FECHADO' });
    m.aplicarEntradas({ posicao: 'ABERTO' }, em(0));
    expect(codigos(m.tique(em(6_000)))).toContain('PORTAO_ABERTO_DEMAIS');
    expect(codigos(m.tique(em(7_000)))).not.toContain('PORTAO_ABERTO_DEMAIS');
    m.aplicarEntradas({ posicao: 'FECHADO' }, em(8_000));
    m.aplicarEntradas({ posicao: 'ABERTO' }, em(9_000));
    expect(codigos(m.tique(em(20_000)))).toContain('PORTAO_ABERTO_DEMAIS');
  });

  it('fase anterior à decisão é descartada no prazo', () => {
    const m = maquina({ prazoDaFaseMs: 5_000 }, { posicao: 'FECHADO' });
    m.informarFase('PLACA_EM_PROCESSAMENTO', em(0));
    m.tique(em(6_000));
    expect(m.estado).toBe('FECHADO');
  });
});

describe('operação por pessoa', () => {
  it('falha presa só sai com pessoa e motivo', () => {
    const m = maquina({ tempoMaximoDeTransitoMs: 1_000 }, { posicao: 'FECHADO' });
    m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(0));
    m.tique(em(2_000));
    expect(m.estado).toBe('FALHA');
    m.aplicarEntradas({ posicao: 'FECHADO' }, em(3_000));
    expect(m.estado).toBe('FALHA');
    const oc = m.limparFalha('tecnico', 'trilho desobstruído', em(4_000));
    expect(codigos(oc)).toContain('FALHA_LIMPA');
    expect(m.estado).toBe('FECHADO');
  });

  it('bloquear e liberar ficam registrados com quem fez', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    const b = m.bloquear('sindico', 'pintura', em(0));
    expect(b[0]?.quem).toBe('sindico');
    expect(m.bloqueadoPor).toBe('sindico');
    m.liberar('sindico', em(1_000));
    expect(m.bloqueadoPor).toBeNull();
    expect(m.estado).toBe('FECHADO');
  });
});

describe('toda mudança de estado fica registrada', () => {
  it('a passagem inteira rende uma trilha legível', () => {
    const m = maquina({}, { posicao: 'FECHADO' });
    const trilha: string[] = [];
    const anotar = (oc: readonly { codigo: string; estado: string }[]) => {
      for (const o of oc) if (o.codigo === 'MUDOU_DE_ESTADO') trilha.push(o.estado);
    };
    anotar(m.aplicarEntradas({ laco: true }, em(0)));
    anotar(m.informarFase('VEICULO_DETECTADO', em(10)));
    anotar(m.informarFase('PLACA_EM_PROCESSAMENTO', em(200)));
    anotar(m.informarFase('AGUARDANDO_AUTORIZACAO', em(900)));
    anotar(m.informarFase('AUTORIZADO', em(1_000)));
    anotar(m.pedir(pedido({ criadoEm: em(1_000) }), em(1_010)).ocorrencias);
    anotar(m.aplicarEntradas({ posicao: 'INTERMEDIARIO' }, em(1_800)));
    anotar(m.aplicarEntradas({ posicao: 'ABERTO' }, em(6_000)));
    anotar(m.aplicarEntradas({ laco: false, posicao: 'INTERMEDIARIO' }, em(14_000)));
    anotar(m.aplicarEntradas({ posicao: 'FECHADO' }, em(20_000)));
    expect(trilha).toEqual([
      'VEICULO_DETECTADO',
      'PLACA_EM_PROCESSAMENTO',
      'AGUARDANDO_AUTORIZACAO',
      'AUTORIZADO',
      'COMANDO_ENVIADO',
      'ABRINDO',
      'ABERTO',
      'FECHANDO',
      'FECHADO',
    ]);
  });
});
