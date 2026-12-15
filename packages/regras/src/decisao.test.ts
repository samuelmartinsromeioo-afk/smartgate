/**
 * Casos funcionais e de emergência da §19 do prompt mestre, um por teste.
 */
import { describe, expect, it } from 'vitest';

import { decidirAcesso, type EntradaDaDecisao, type LiberacaoDeVisitante, type VeiculoCadastrado } from './decisao.js';

const AGORA = new Date('2026-12-10T15:00:00Z'); // 12h em São Paulo, quinta

const veiculo = (o: Partial<VeiculoCadastrado> = {}): VeiculoCadastrado => ({
  id: 'veiculo-1',
  situacao: 'ATIVO',
  bloqueadoAte: null,
  bloqueioPermanente: false,
  cor: 'prata',
  categoria: 'CARRO',
  unidadeAtiva: true,
  moradoresAtivos: 1,
  horarios: [],
  ...o,
});

const liberacao = (o: Partial<LiberacaoDeVisitante> = {}): LiberacaoDeVisitante => ({
  id: 'lib-1',
  de: new Date('2026-12-10T00:00:00Z'),
  ate: new Date('2026-12-11T00:00:00Z'),
  canceladaEm: null,
  unidadeAtiva: true,
  cor: 'preto',
  categoria: 'CARRO',
  ...o,
});

const base = (o: Partial<EntradaDaDecisao> = {}): EntradaDaDecisao => ({
  sentido: 'ENTRADA',
  agora: AGORA,
  horaLocal: { diaDaSemana: 4, minutos: 12 * 60 },
  portaoApto: true,
  leituraDaCamera: { placa: 'ABC1D23', confianca: 0.97 },
  leituraDoServidor: { placa: 'ABC1D23', confianca: 0.95 },
  cor: 'prata',
  corConfiavel: true,
  categoria: 'CARRO',
  viaturaDetectada: false,
  emergenciaAtiva: false,
  cadastrosDesatualizados: false,
  veiculo: veiculo(),
  liberacoes: [],
  ultimoSentido: 'SAIDA',
  visitantesDentro: 0,
  configuracao: {
    limites: { alta: 0.9, media: 0.7 },
    exigirDuasLeituras: true,
    saidaLivre: true,
    visitantesPermitidos: true,
    vagasDeVisitante: 5,
    horariosDeVisitante: [],
  },
  ...o,
});

const codigos = (e: EntradaDaDecisao) => decidirAcesso(e).motivos.map((x) => x.codigo);

describe('morador', () => {
  it('veículo autorizado abre', () => {
    expect(decidirAcesso(base())).toMatchObject({ acao: 'ABRIR', tipo: 'MORADOR', placa: 'ABC1D23', autorizacaoId: 'veiculo-1' });
  });

  it('placa antiga cadastrada abre com a leitura Mercosul da mesma placa', () => {
    const e = base({ leituraDaCamera: { placa: 'ABC1C34', confianca: 0.97 }, leituraDoServidor: { placa: 'ABC1234', confianca: 0.96 } });
    expect(decidirAcesso(e)).toMatchObject({ acao: 'ABRIR', placa: 'ABC1C34' });
  });

  it('não cadastrado é negado', () => {
    expect(decidirAcesso(base({ veiculo: null }))).toMatchObject({ acao: 'NEGAR', tipo: 'DESCONHECIDO' });
    expect(codigos(base({ veiculo: null }))).toContain('PLACA_NAO_CADASTRADA');
  });

  it('bloqueado (temporário ou permanente) é negado', () => {
    expect(codigos(base({ veiculo: veiculo({ bloqueadoAte: new Date('2026-12-20T00:00:00Z') }) }))).toContain('VEICULO_BLOQUEADO');
    expect(codigos(base({ veiculo: veiculo({ bloqueioPermanente: true }) }))).toContain('VEICULO_BLOQUEADO');
    expect(decidirAcesso(base({ veiculo: veiculo({ bloqueadoAte: new Date('2026-12-01T00:00:00Z') }) })).acao).toBe('ABRIR');
  });

  it('veículo inativo, morador inativo e unidade inativa são negados', () => {
    expect(codigos(base({ veiculo: veiculo({ situacao: 'INATIVO' }) }))).toContain('VEICULO_INATIVO');
    expect(codigos(base({ veiculo: veiculo({ situacao: 'PENDENTE' }) }))).toContain('VEICULO_INATIVO');
    expect(codigos(base({ veiculo: veiculo({ moradoresAtivos: 0 }) }))).toContain('SEM_MORADOR_ATIVO');
    expect(codigos(base({ veiculo: veiculo({ unidadeAtiva: false }) }))).toContain('UNIDADE_INATIVA');
  });

  it('fora do horário é negado; janela que atravessa a meia-noite funciona', () => {
    const comercial = veiculo({ horarios: [{ dias: [1, 2, 3, 4, 5], inicio: 8 * 60, fim: 18 * 60 }] });
    expect(decidirAcesso(base({ veiculo: comercial })).acao).toBe('ABRIR');
    expect(codigos(base({ veiculo: comercial, horaLocal: { diaDaSemana: 4, minutos: 19 * 60 } }))).toContain('FORA_DO_HORARIO');
    const noturno = veiculo({ horarios: [{ dias: [4], inicio: 22 * 60, fim: 6 * 60 }] });
    expect(decidirAcesso(base({ veiculo: noturno, horaLocal: { diaDaSemana: 5, minutos: 3 * 60 } })).acao).toBe('ABRIR');
    expect(decidirAcesso(base({ veiculo: noturno, horaLocal: { diaDaSemana: 5, minutos: 7 * 60 } })).acao).toBe('NEGAR');
  });

  it('cor divergente de dia vai para a portaria (possível clone)', () => {
    expect(decidirAcesso(base({ cor: 'vermelho' }))).toMatchObject({ acao: 'CONSULTAR_PORTARIA' });
    expect(codigos(base({ cor: 'vermelho' }))).toContain('COR_DIVERGENTE');
  });

  it('cor não confiável (noite, IR) não decide nem para aprovar nem para barrar', () => {
    expect(decidirAcesso(base({ cor: 'cinza', corConfiavel: false })).acao).toBe('ABRIR');
  });

  it('categoria divergente vai para a portaria', () => {
    expect(codigos(base({ categoria: 'MOTO' }))).toContain('CATEGORIA_DIVERGENTE');
  });

  it('mesma placa entrando de novo sem saída vai para a portaria', () => {
    expect(codigos(base({ ultimoSentido: 'ENTRADA' }))).toContain('ENTRADA_SEM_SAIDA');
  });

  it('cadastros desatualizados não barram morador', () => {
    expect(decidirAcesso(base({ cadastrosDesatualizados: true })).acao).toBe('ABRIR');
  });
});

describe('leitura e confiança', () => {
  it('placa ilegível ou inválida vai para a portaria, nunca abre', () => {
    expect(decidirAcesso(base({ leituraDaCamera: null })).acao).toBe('CONSULTAR_PORTARIA');
    expect(codigos(base({ leituraDaCamera: { placa: 'ABC1D2O', confianca: 0.99 } }))).toContain('PLACA_ILEGIVEL');
  });

  it('confiança intermediária e baixa vão para a portaria', () => {
    expect(codigos(base({ leituraDaCamera: { placa: 'ABC1D23', confianca: 0.8 } }))).toContain('CONFIANCA_MEDIA');
    expect(codigos(base({ leituraDaCamera: { placa: 'ABC1D23', confianca: 0.5 } }))).toContain('CONFIANCA_BAIXA');
  });

  it('a confiança considerada é a MENOR das duas leituras', () => {
    expect(codigos(base({ leituraDoServidor: { placa: 'ABC1D23', confianca: 0.75 } }))).toContain('CONFIANCA_MEDIA');
  });

  it('leituras divergentes vão para a portaria', () => {
    const e = base({ leituraDoServidor: { placa: 'ABC1D28', confianca: 0.99 } });
    expect(decidirAcesso(e).acao).toBe('CONSULTAR_PORTARIA');
    expect(codigos(e)).toContain('LEITURAS_DIVERGENTES');
  });

  it('sem a segunda leitura, quando exigida, vai para a portaria', () => {
    expect(codigos(base({ leituraDoServidor: null }))).toContain('SEGUNDA_LEITURA_INDISPONIVEL');
    const semExigir = base({ leituraDoServidor: null, configuracao: { ...base().configuracao, exigirDuasLeituras: false } });
    expect(decidirAcesso(semExigir).acao).toBe('ABRIR');
  });

  it('portão inapto nega com motivo', () => {
    expect(decidirAcesso(base({ portaoApto: false }))).toMatchObject({ acao: 'NEGAR' });
    expect(codigos(base({ portaoApto: false }))).toContain('PORTAO_INDISPONIVEL');
  });
});

describe('visitante', () => {
  const visita = (o: Partial<EntradaDaDecisao> = {}) =>
    base({ veiculo: null, cor: 'preto', liberacoes: [liberacao()], ...o });

  it('no prazo abre', () => {
    expect(decidirAcesso(visita())).toMatchObject({ acao: 'ABRIR', tipo: 'VISITANTE', autorizacaoId: 'lib-1' });
  });

  it('vencido, cancelado e ainda não válido são negados', () => {
    expect(codigos(visita({ agora: new Date('2026-12-11T00:00:00Z') }))).toContain('VISITANTE_VENCIDO');
    expect(codigos(visita({ liberacoes: [liberacao({ canceladaEm: AGORA })] }))).toContain('VISITANTE_CANCELADO');
    expect(codigos(visita({ agora: new Date('2026-12-09T23:00:00Z') }))).toContain('VISITANTE_AINDA_NAO_VALIDO');
  });

  it('sem vaga vai para a portaria', () => {
    expect(codigos(visita({ visitantesDentro: 5 }))).toContain('SEM_VAGA_DE_VISITANTE');
  });

  // §12.2: o condomínio pode restringir o horário em que visitante entra.
  describe('horário permitido para visitante (§12.2)', () => {
    /** Dias úteis, das 8h às 20h. */
    const comercial = [{ dias: [1, 2, 3, 4, 5], inicio: 8 * 60, fim: 20 * 60 }];
    const comHorario = (o: Partial<EntradaDaDecisao> = {}) =>
      visita({ configuracao: { ...base().configuracao, horariosDeVisitante: comercial }, ...o });

    it('vazio é o padrão e não restringe nada', () => {
      // A quinta-feira às 3h da manhã passa, porque ninguém configurou nada.
      expect(decidirAcesso(visita({ horaLocal: { diaDaSemana: 4, minutos: 3 * 60 } })).acao).toBe('ABRIR');
    });

    it('dentro da janela, abre', () => {
      expect(decidirAcesso(comHorario({ horaLocal: { diaDaSemana: 4, minutos: 14 * 60 } })).acao).toBe('ABRIR');
    });

    it('fora da janela, NEGA — não manda para a portaria', () => {
      const r = decidirAcesso(comHorario({ horaLocal: { diaDaSemana: 4, minutos: 23 * 60 } }));
      // Negar, e não consultar: o condomínio que configurou o horário tirou
      // essa decisão da portaria de propósito.
      expect(r.acao).toBe('NEGAR');
      expect(r.motivos.map((m) => m.codigo)).toContain('FORA_DO_HORARIO');
    });

    it('fora do dia da semana também nega', () => {
      // Domingo (0) não está na janela de dias úteis.
      expect(decidirAcesso(comHorario({ horaLocal: { diaDaSemana: 0, minutos: 14 * 60 } })).acao).toBe('NEGAR');
    });

    it('a SAÍDA não é restringida: visitante dentro sai a qualquer hora', () => {
      // Se a saída também fechasse, o portão prenderia gente lá dentro quando
      // a janela terminasse — o pior resultado possível num sistema de acesso.
      const r = decidirAcesso(comHorario({ sentido: 'SAIDA', horaLocal: { diaDaSemana: 0, minutos: 3 * 60 } }));
      expect(r.motivos.map((m) => m.codigo)).not.toContain('FORA_DO_HORARIO');
    });

    it('a mensagem do horário não contém placa', () => {
      const r = decidirAcesso(comHorario({ horaLocal: { diaDaSemana: 0, minutos: 3 * 60 } }));
      for (const motivo of r.motivos) {
        expect(motivo.mensagem).not.toMatch(/[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/);
      }
    });
  });

  it('condomínio sem visitantes de carro nega', () => {
    const e = visita({ configuracao: { ...base().configuracao, visitantesPermitidos: false } });
    expect(codigos(e)).toContain('VISITANTES_NAO_PERMITIDOS');
  });

  it('visitante também passa pela checagem de cor', () => {
    expect(codigos(visita({ cor: 'branco' }))).toContain('COR_DIVERGENTE');
  });

  it('com cadastros desatualizados, visitante passa pela portaria', () => {
    expect(codigos(visita({ cadastrosDesatualizados: true }))).toContain('CADASTROS_DESATUALIZADOS');
  });

  it('unidade inativa invalida a liberação', () => {
    expect(codigos(visita({ liberacoes: [liberacao({ unidadeAtiva: false })] }))).toContain('UNIDADE_INATIVA');
  });
});

describe('emergência', () => {
  it('botão acionado e viatura chegando: abre', () => {
    expect(decidirAcesso(base({ viaturaDetectada: true, emergenciaAtiva: true, veiculo: null }))).toMatchObject({ acao: 'ABRIR', tipo: 'EMERGENCIA' });
  });

  it('viatura chegando SEM emergência acionada: não abre, vai para a portaria', () => {
    const e = base({ viaturaDetectada: true, emergenciaAtiva: false, veiculo: null });
    expect(decidirAcesso(e).acao).toBe('CONSULTAR_PORTARIA');
    expect(codigos(e)).toContain('VIATURA_SEM_EMERGENCIA');
  });

  it('emergência com portão inapto pede abertura manual', () => {
    const e = base({ viaturaDetectada: true, emergenciaAtiva: true, portaoApto: false });
    expect(decidirAcesso(e).acao).toBe('CONSULTAR_PORTARIA');
  });
});

describe('saída', () => {
  it('saída livre só registra', () => {
    expect(decidirAcesso(base({ sentido: 'SAIDA' }))).toMatchObject({ acao: 'REGISTRAR', placa: 'ABC1D23' });
  });

  it('saída controlada segue as regras normais', () => {
    const e = base({ sentido: 'SAIDA', configuracao: { ...base().configuracao, saidaLivre: false } });
    expect(decidirAcesso(e).acao).toBe('ABRIR');
  });
});

/**
 * Contingência (Fase 5): ordem dada por pessoa direto no servidor local, com
 * a internet fora, e relógio local em que não se pode confiar.
 */
describe('ordem local e relógio', () => {
  it('placa bloqueada na portaria é negada, mesmo sendo de morador', () => {
    const d = decidirAcesso(base({ ordemLocal: { acao: 'BLOQUEAR', quem: 'usuario-7' } }));
    expect(d.acao).toBe('NEGAR');
    expect(d.motivos[0]?.codigo).toBe('BLOQUEIO_LOCAL');
  });

  it('placa liberada na portaria abre, mesmo sem cadastro nenhum', () => {
    const d = decidirAcesso(base({ veiculo: null, liberacoes: [], ordemLocal: { acao: 'LIBERAR', quem: 'usuario-7' } }));
    expect(d.acao).toBe('ABRIR');
    expect(d.tipo).toBe('DESCONHECIDO');
    expect(d.motivos.map((x) => x.codigo)).toEqual(['LIBERACAO_LOCAL']);
  });

  it('liberação da portaria não desfaz bloqueio permanente da gestão', () => {
    const d = decidirAcesso(base({
      veiculo: veiculo({ bloqueioPermanente: true }),
      ordemLocal: { acao: 'LIBERAR', quem: 'porteiro-1' },
    }));
    expect(d.acao).toBe('CONSULTAR_PORTARIA');
    expect(d.motivos.map((x) => x.codigo)).toContain('VEICULO_BLOQUEADO');
  });

  it('liberação da portaria com indício de fraude ainda vai para a portaria', () => {
    const d = decidirAcesso(base({
      veiculo: null,
      ordemLocal: { acao: 'LIBERAR', quem: 'porteiro-1' },
      alertas: [{ codigo: 'POSSIVEL_CARONA', mensagem: 'Dois veículos muito próximos no portão.' }],
    }));
    expect(d.acao).toBe('CONSULTAR_PORTARIA');
  });

  it('ordem local não atrapalha emergência confirmada', () => {
    const d = decidirAcesso(base({
      viaturaDetectada: true,
      emergenciaAtiva: true,
      ordemLocal: { acao: 'BLOQUEAR', quem: 'porteiro-1' },
    }));
    expect(d.acao).toBe('ABRIR');
    expect(d.tipo).toBe('EMERGENCIA');
  });

  it('ordem local não prende ninguém dentro: a saída continua livre', () => {
    const d = decidirAcesso(base({ sentido: 'SAIDA', ordemLocal: { acao: 'BLOQUEAR', quem: 'porteiro-1' } }));
    expect(d.acao).toBe('REGISTRAR');
  });

  it('relógio suspeito manda o visitante para a portaria', () => {
    const d = decidirAcesso(base({ veiculo: null, liberacoes: [liberacao()], relogioConfiavel: false }));
    expect(d.acao).toBe('CONSULTAR_PORTARIA');
    expect(d.motivos.map((x) => x.codigo)).toContain('RELOGIO_SUSPEITO');
  });

  it('relógio suspeito não atrapalha morador (ele não depende de prazo)', () => {
    const d = decidirAcesso(base({ relogioConfiavel: false }));
    expect(d.acao).toBe('ABRIR');
  });

  it('nenhuma mensagem de ordem local contém placa', () => {
    const casos = [
      decidirAcesso(base({ ordemLocal: { acao: 'BLOQUEAR', quem: 'u1' } })),
      decidirAcesso(base({ veiculo: null, ordemLocal: { acao: 'LIBERAR', quem: 'u1' } })),
      decidirAcesso(base({ veiculo: null, liberacoes: [liberacao()], relogioConfiavel: false })),
    ];
    for (const d of casos) {
      for (const motivo of d.motivos) expect(motivo.mensagem).not.toMatch(/[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/);
    }
  });
});
