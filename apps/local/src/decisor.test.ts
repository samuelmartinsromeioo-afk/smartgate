import type { Cadastros } from '@sg/protocolo';
import { LIMITES_DO_PORTAO_PADRAO } from '@sg/portao';
import { RECONHECIMENTO_PADRAO } from '@sg/reconhecimento';
import { describe, expect, it } from 'vitest';

import { type EstadoLocal, type LeituraDoPortao, decidirComPacote } from './decisor.js';

const AGORA = new Date('2026-12-10T15:00:00Z');
const U1 = '00000000-0000-4000-8000-000000000001';
const V1 = '00000000-0000-4000-8000-0000000000a1';
const L1 = '00000000-0000-4000-8000-0000000000b1';

const cadastros = (o: Partial<Cadastros> = {}): Cadastros => ({
  condominio: { id: '00000000-0000-4000-8000-0000000000c1', nome: 'Teste', fuso: 'America/Sao_Paulo' },
  configuracao: {
    diasMaximosSemSincronizar: 7,
    visitantesPermitidos: true,
    vagasDeVisitante: 2,
    horariosDeVisitante: [],
    minutosDoModoEmergencia: 20,
    limitesDeConfianca: { alta: 0.9, media: 0.7 },
    exigirDuasLeituras: true,
    saidaLivre: true,
    reconhecimento: RECONHECIMENTO_PADRAO,
    portao: LIMITES_DO_PORTAO_PADRAO,
  },
  portoes: [],
  veiculos: [
    {
      id: V1,
      unidadeId: U1,
      placa: 'ABC1D23',
      cor: 'prata',
      categoria: 'CARRO',
      situacao: 'ATIVO',
      bloqueadoAte: null,
      bloqueioPermanente: false,
      unidadeAtiva: true,
      moradoresAtivos: 1,
      horarios: [],
    },
  ],
  liberacoesDeVisitante: [
    {
      id: L1,
      unidadeId: U1,
      placa: 'XYZ9A87',
      de: '2026-12-10T00:00:00.000Z',
      ate: '2026-12-11T00:00:00.000Z',
      canceladaEm: null,
      unidadeAtiva: true,
      cor: 'preto',
      categoria: 'CARRO',
    },
  ],
  emergencias: [],
  usuariosDaPortaria: [],
  ...o,
});

const leitura = (o: Partial<LeituraDoPortao> = {}): LeituraDoPortao => ({
  portaoId: null,
  sentido: 'ENTRADA',
  camera: { placa: 'ABC1D23', confianca: 0.97 },
  servidor: { placa: 'ABC1D23', confianca: 0.96 },
  cor: 'prata',
  corConfiavel: true,
  categoria: 'CARRO',
  viaturaDetectada: false,
  portaoApto: true,
  ...o,
});

const estado = (o: Partial<EstadoLocal> = {}): EstadoLocal => ({
  ultimoSentidoDaPlaca: null,
  visitantesDentro: 0,
  ultimaSincronizacaoEm: new Date('2026-12-10T14:00:00Z'),
  ...o,
});

const pacote = (o: Partial<Cadastros> = {}) => ({ versao: 7, cadastros: cadastros(o) });

describe('decidirComPacote', () => {
  it('morador do pacote abre, com unidade e versão no evento', () => {
    const r = decidirComPacote(pacote(), leitura(), estado(), AGORA);
    expect(r.decisao.acao).toBe('ABRIR');
    expect(r.dados).toMatchObject({ tipo: 'MORADOR', acao: 'ABRIR', unidadeId: U1, autorizacaoId: V1, versaoDoPacote: 7, placa: 'ABC1D23' });
  });

  it('sem pacote nenhum, nada abre sozinho', () => {
    expect(decidirComPacote(null, leitura(), estado(), AGORA).decisao.acao).toBe('NEGAR');
  });

  it('visitante no prazo abre e leva a unidade de quem liberou', () => {
    const r = decidirComPacote(pacote(), leitura({ camera: { placa: 'XYZ9A87', confianca: 0.95 }, servidor: { placa: 'XYZ9A87', confianca: 0.95 }, cor: 'preto' }), estado(), AGORA);
    expect(r.dados).toMatchObject({ tipo: 'VISITANTE', acao: 'ABRIR', unidadeId: U1, autorizacaoId: L1 });
  });

  it('vagas ocupadas mandam o visitante para a portaria', () => {
    const r = decidirComPacote(pacote(), leitura({ camera: { placa: 'XYZ9A87', confianca: 0.95 }, servidor: { placa: 'XYZ9A87', confianca: 0.95 }, cor: 'preto' }), estado({ visitantesDentro: 2 }), AGORA);
    expect(r.decisao.acao).toBe('CONSULTAR_PORTARIA');
  });

  it('cadastros vencidos (sem sincronizar há mais de 7 dias): morador entra, visitante vai à portaria', () => {
    const velho = estado({ ultimaSincronizacaoEm: new Date('2026-12-01T00:00:00Z') });
    expect(decidirComPacote(pacote(), leitura(), velho, AGORA).decisao.acao).toBe('ABRIR');
    const r = decidirComPacote(pacote(), leitura({ camera: { placa: 'XYZ9A87', confianca: 0.95 }, servidor: { placa: 'XYZ9A87', confianca: 0.95 }, cor: 'preto' }), velho, AGORA);
    expect(r.decisao.acao).toBe('CONSULTAR_PORTARIA');
    expect(r.dados.motivos.map((m) => m.codigo)).toContain('CADASTROS_DESATUALIZADOS');
  });

  it('emergência ativa no pacote + viatura: abre', () => {
    const p = pacote({ emergencias: [{ id: L1, unidadeId: U1, de: '2026-12-10T14:50:00.000Z', ate: '2026-12-10T15:10:00.000Z' }] });
    expect(decidirComPacote(p, leitura({ camera: null, servidor: null, viaturaDetectada: true }), estado(), AGORA).dados).toMatchObject({ tipo: 'EMERGENCIA', acao: 'ABRIR' });
  });

  it('emergência já vencida não abre', () => {
    const p = pacote({ emergencias: [{ id: L1, unidadeId: null, de: '2026-12-10T14:00:00.000Z', ate: '2026-12-10T14:20:00.000Z' }] });
    expect(decidirComPacote(p, leitura({ camera: null, servidor: null, viaturaDetectada: true }), estado(), AGORA).decisao.acao).toBe('CONSULTAR_PORTARIA');
  });

  it('horário confere no fuso do condomínio, não em UTC', () => {
    // Seg–sex 8h–18h em São Paulo. 15:00 UTC de quinta = 12:00 local: abre.
    const comHorario = cadastros();
    const v = { ...comHorario.veiculos[0]!, horarios: [{ dias: [1, 2, 3, 4, 5], inicio: 480, fim: 1080 }] };
    expect(decidirComPacote({ versao: 1, cadastros: { ...comHorario, veiculos: [v] } }, leitura(), estado(), AGORA).decisao.acao).toBe('ABRIR');
    // 22:00 UTC = 19:00 local: fora.
    expect(decidirComPacote({ versao: 1, cadastros: { ...comHorario, veiculos: [v] } }, leitura(), estado(), new Date('2026-12-10T22:00:00Z')).decisao.acao).toBe('NEGAR');
  });

  it('veículo ativo vence cadastro antigo inativo da mesma placa', () => {
    const c = cadastros();
    const inativo = { ...c.veiculos[0]!, id: L1, situacao: 'INATIVO' as const };
    expect(decidirComPacote({ versao: 1, cadastros: { ...c, veiculos: [inativo, c.veiculos[0]!] } }, leitura(), estado(), AGORA).dados.autorizacaoId).toBe(V1);
  });
});

describe('saída livre', () => {
  it('registra e identifica o morador que saiu', () => {
    const r = decidirComPacote(pacote(), leitura({ sentido: 'SAIDA' }), estado(), AGORA);
    expect(r.dados).toMatchObject({ acao: 'REGISTRAR', tipo: 'MORADOR', autorizacaoId: V1, unidadeId: U1 });
  });

  it('registra e identifica o visitante que saiu', () => {
    const r = decidirComPacote(pacote(), leitura({ sentido: 'SAIDA', camera: { placa: 'XYZ9A87', confianca: 0.9 } }), estado(), AGORA);
    expect(r.dados).toMatchObject({ acao: 'REGISTRAR', tipo: 'VISITANTE', autorizacaoId: L1, unidadeId: U1 });
  });
});
