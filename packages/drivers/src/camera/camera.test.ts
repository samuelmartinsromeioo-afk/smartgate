import { describe, expect, it } from 'vitest';

import { cameraGenerica } from './generico.js';
import { cameraHikvision } from './hikvision.js';
import { driverDeCamera } from './registro.js';
import { type ContextoDaCamera, instante } from './tipos.js';

const CTX: ContextoDaCamera = {
  nome: 'cam-entrada',
  portaoId: '11111111-1111-7111-8111-111111111111',
  sentido: 'ENTRADA',
  recebidoEm: new Date('2026-12-10T15:00:00.000Z'),
};

describe('driverDeCamera', () => {
  it('acha pelo nome, em qualquer caixa', () => {
    expect(driverDeCamera('generico')?.nome).toBe('generico');
    expect(driverDeCamera('HIKVISION')?.nome).toBe('hikvision');
  });

  it('driver desconhecido não vira palpite', () => {
    expect(driverDeCamera('marca-que-nao-temos')).toBeNull();
  });
});

describe('cameraGenerica', () => {
  it('traduz o contrato completo', () => {
    const r = cameraGenerica.traduzir(
      {
        id: 'evt-1024',
        em: '2026-12-10T15:00:01.000Z',
        placa: 'ABC1D23',
        confianca: 0.95,
        caracteres: [{ caractere: 'A', confianca: 0.99 }],
        cor: 'prata',
        categoria: 'carro',
        marcaModelo: 'Fiat Argo',
        larguraDaPlacaPx: 180,
        nitidez: 0.8,
        luminancia: 0.7,
        infravermelho: false,
        viatura: false,
        imagem: 'http://192.168.1.50/snap/1024.jpg',
      },
      CTX,
    );
    expect(r.tipo).toBe('quadro');
    if (r.tipo !== 'quadro') return;
    // O id do quadro carrega a câmera: duas câmeras podem usar o mesmo contador.
    expect(r.quadro.id).toBe('cam-entrada:evt-1024');
    expect(r.quadro.portaoId).toBe(CTX.portaoId);
    expect(r.quadro.em.toISOString()).toBe('2026-12-10T15:00:01.000Z');
    expect(r.quadro.metricas.larguraDaPlacaPx).toBe(180);
  });

  it('o mínimo é o id: o resto fica nulo, não inventado', () => {
    const r = cameraGenerica.traduzir({ id: 'evt-1' }, CTX);
    expect(r.tipo).toBe('quadro');
    if (r.tipo !== 'quadro') return;
    expect(r.quadro.placaBruta).toBeNull();
    expect(r.quadro.confianca).toBeNull();
    expect(r.quadro.metricas).toEqual({ larguraDaPlacaPx: null, nitidez: null, luminancia: null });
    expect(r.quadro.em).toEqual(CTX.recebidoEm);
  });

  it('corpo fora do contrato é erro, não quadro pela metade', () => {
    expect(cameraGenerica.traduzir({ placa: 'ABC1D23' }, CTX).tipo).toBe('erro');
    expect(cameraGenerica.traduzir({ id: 'x', confianca: 95 }, CTX).tipo).toBe('erro');
    expect(cameraGenerica.traduzir('não é objeto', CTX).tipo).toBe('erro');
    expect(cameraGenerica.traduzir(null, CTX).tipo).toBe('erro');
  });

  it('a câmera pode dizer que está com infravermelho', () => {
    const r = cameraGenerica.traduzir({ id: 'evt-2', infravermelho: true }, CTX);
    expect(r.tipo === 'quadro' && r.quadro.infravermelho).toBe(true);
  });

  it('câmera sempre em infravermelho: vale a configuração do servidor', () => {
    const r = cameraGenerica.traduzir({ id: 'evt-3' }, { ...CTX, infravermelhoPadrao: true });
    expect(r.tipo === 'quadro' && r.quadro.infravermelho).toBe(true);
  });
});

describe('cameraHikvision', () => {
  it('traduz o evento ANPR, com a confiança de 0 a 100 virando 0 a 1', () => {
    const r = cameraHikvision.traduzir(
      {
        eventType: 'ANPR',
        dateTime: '2026-12-10T15:00:02.000Z',
        channelID: 1,
        ANPR: { licensePlate: 'ABC1D23', confidenceLevel: 93, vehicleType: 'car', vehicleColor: 'white', plateRect: { width: 150 }, picName: 'pic-9.jpg' },
      },
      CTX,
    );
    expect(r.tipo).toBe('quadro');
    if (r.tipo !== 'quadro') return;
    expect(r.quadro.placaBruta).toBe('ABC1D23');
    expect(r.quadro.confianca).toBeCloseTo(0.93);
    expect(r.quadro.categoriaBruta).toBe('car');
    expect(r.quadro.id).toBe('cam-entrada:pic-9.jpg');
  });

  it('firmware que usa AnprEvent também é entendido', () => {
    const r = cameraHikvision.traduzir({ eventType: 'ANPR', AnprEvent: { licensePlate: 'XYZ9K88' } }, CTX);
    expect(r.tipo === 'quadro' && r.quadro.placaBruta).toBe('XYZ9K88');
  });

  it('sem confiança informada, não inventa: fica nulo', () => {
    const r = cameraHikvision.traduzir({ ANPR: { licensePlate: 'ABC1D23' } }, CTX);
    expect(r.tipo === 'quadro' && r.quadro.confianca).toBeNull();
  });

  it('evento que não é de placa é ignorado, não é erro', () => {
    const r = cameraHikvision.traduzir({ eventType: 'videoloss', dateTime: '2026-12-10T15:00:00Z' }, CTX);
    expect(r.tipo).toBe('ignorado');
  });

  it('corpo de outro mundo é erro', () => {
    expect(cameraHikvision.traduzir({ ANPR: { confidenceLevel: 900 } }, CTX).tipo).toBe('erro');
  });
});

describe('instante', () => {
  it('usa o relógio da câmera quando ele faz sentido', () => {
    expect(instante('2026-12-10T15:00:05.000Z', CTX.recebidoEm).toISOString()).toBe('2026-12-10T15:00:05.000Z');
  });

  it('relógio errado da câmera não entra no histórico', () => {
    expect(instante('2019-01-01T00:00:00.000Z', CTX.recebidoEm)).toEqual(CTX.recebidoEm);
    expect(instante('não é data', CTX.recebidoEm)).toEqual(CTX.recebidoEm);
    expect(instante(undefined, CTX.recebidoEm)).toEqual(CTX.recebidoEm);
  });
});
