import { RECONHECIMENTO_PADRAO, quadro } from '@sg/reconhecimento';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Agente } from './agente.js';
import type { LeituraDoPortao } from './decisor.js';
import { MotorRemoto } from './motor-remoto.js';
import { Reconhecimento } from './reconhecimento.js';

const T0 = new Date('2026-12-10T12:00:00.000Z');
const mais = (ms: number) => new Date(T0.getTime() + ms);

/** Agente de mentira: guarda o que foi decidido e o que foi para a fila. */
class AgenteFalso {
  readonly leituras: LeituraDoPortao[] = [];
  readonly eventos: { tipo: string; dados: Record<string, unknown> }[] = [];
  acao: 'ABRIR' | 'CONSULTAR_PORTARIA' | 'NEGAR' | 'REGISTRAR' = 'ABRIR';

  async processarLeitura(leitura: LeituraDoPortao) {
    this.leituras.push(leitura);
    const id = `evt-${this.leituras.length}`;
    this.eventos.push({ tipo: 'acesso', dados: { acao: this.acao } });
    return {
      decisao: { acao: this.acao, tipo: 'MORADOR', placa: leitura.camera?.placa ?? null, motivos: [], autorizacaoId: null },
      dados: {} as never,
      eventoId: id,
    };
  }

  async registrarEvento(tipo: string, dados: Record<string, unknown>) {
    this.eventos.push({ tipo, dados });
    return `evt-${this.eventos.length}`;
  }

  comoAgente(): Agente {
    return this as unknown as Agente;
  }
}

const codigos = (l: LeituraDoPortao | undefined) => (l?.alertas ?? []).map((a) => a.codigo);

describe('Reconhecimento', () => {
  let agente: AgenteFalso;

  beforeEach(() => {
    agente = new AgenteFalso();
  });

  it('vários quadros do mesmo carro geram UMA decisão', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    for (const ms of [0, 200, 400]) await r.receber(quadro({ em: mais(ms) }), mais(ms));
    expect(agente.leituras).toHaveLength(0);
    const fechadas = await r.tique(mais(2_500));
    expect(fechadas).toHaveLength(1);
    expect(agente.leituras).toHaveLength(1);
    expect(agente.leituras[0]?.camera?.placa).toBe('ABC1D23');
    expect(agente.leituras[0]?.quadros).toBe(3);
    expect(agente.leituras[0]?.nomeDaCamera).toBe('cam-entrada');
  });

  it('sem serviço de reconhecimento, não há segunda leitura (a regra trata como dúvida)', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    await r.receber(quadro({ em: T0 }), T0);
    await r.tique(mais(2_500));
    expect(agente.leituras[0]?.servidor).toBeNull();
  });

  it('com serviço no ar, a segunda leitura entra na decisão', async () => {
    const motor = new MotorRemoto({
      url: 'http://127.0.0.1:1/',
      buscar: (async () =>
        new Response(JSON.stringify({ placa: 'ABC1D23', confianca: 0.91, motor: 'teste' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as unknown as typeof fetch,
    });
    const r = new Reconhecimento(agente.comoAgente(), motor, RECONHECIMENTO_PADRAO, { log: () => undefined });
    await r.receber(quadro({ em: T0, imagem: 'quadro.jpg' }), T0);
    await r.tique(mais(2_500));
    expect(agente.leituras[0]?.servidor).toEqual({ placa: 'ABC1D23', confianca: 0.91 });
  });

  it('observações de qualidade e de fraude chegam à decisão', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    // Primeiro carro passa; o segundo entra colado nele.
    await r.receber(quadro({ em: T0, placaBruta: 'ABC1D23' }), T0);
    await r.tique(mais(2_000));
    await r.receber(quadro({ em: mais(2_100), placaBruta: 'XYZ9K88', metricas: { nitidez: 0.1 } }), mais(2_100));
    await r.tique(mais(4_000));
    expect(codigos(agente.leituras[1])).toEqual(expect.arrayContaining(['IMAGEM_SEM_NITIDEZ', 'POSSIVEL_CARONA']));
  });

  it('quadro descartado não decide nada, mas fica registrado', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    const q = quadro({ em: T0 });
    await r.receber(q, T0);
    await r.receber(q, mais(100));
    expect(agente.leituras).toHaveLength(0);
    const registrados = agente.eventos.filter((e) => e.tipo === 'reconhecimento');
    expect(registrados).toHaveLength(1);
    expect(registrados[0]?.dados.codigo).toBe('EVENTO_DUPLICADO');
  });

  it('o vigia conta a insistência pelo que a decisão respondeu', async () => {
    agente.acao = 'NEGAR';
    const cfg = { ...RECONHECIMENTO_PADRAO, tentativasAntesDeAlertar: 2, leituraRepetidaMs: 0, caronaMs: 0 };
    const r = new Reconhecimento(agente.comoAgente(), null, cfg, { log: () => undefined });
    for (let i = 0; i < 3; i += 1) {
      const t = mais(i * 5_000);
      await r.receber(quadro({ em: t }), t);
      await r.tique(new Date(t.getTime() + 2_000));
    }
    expect(codigos(agente.leituras[2])).toContain('TENTATIVAS_REPETIDAS');
  });

  it('parar fecha o que estava aberto: nenhum veículo fica sem registro', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    await r.receber(quadro({ em: T0 }), T0);
    await r.parar();
    expect(agente.leituras).toHaveLength(1);
  });

  it('configuração nova só entra quando não há passagem em andamento', async () => {
    const r = new Reconhecimento(agente.comoAgente(), null, RECONHECIMENTO_PADRAO, { log: () => undefined });
    const nova = { ...RECONHECIMENTO_PADRAO, silencioDaPassagemMs: 500 };
    await r.receber(quadro({ em: T0 }), T0);
    expect(r.aplicarConfiguracao(nova)).toBe(false);
    await r.tique(mais(2_500));
    expect(r.aplicarConfiguracao(nova)).toBe(true);
    // Mesma configuração não reinicia nada.
    expect(r.aplicarConfiguracao(nova)).toBe(true);
  });
});
