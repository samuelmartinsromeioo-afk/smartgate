/**
 * Fábrica de quadros: monta um `QuadroDeCaptura` completo a partir do pouco
 * que se quer dizer. Usada pelo simulador de câmera e pelos testes, para que
 * os dois descrevam um cenário com uma linha.
 *
 * O padrão é o caso fácil: dia claro, placa grande e nítida, confiança alta.
 * Cada cenário difícil muda só o que importa nele.
 */

import { type QuadroDeCaptura, SEM_METRICAS } from './tipos.js';

export interface QuadroParcial extends Partial<Omit<QuadroDeCaptura, 'metricas'>> {
  readonly metricas?: Partial<QuadroDeCaptura['metricas']>;
}

let sequencia = 0;

export function quadro(parcial: QuadroParcial = {}): QuadroDeCaptura {
  sequencia += 1;
  const { metricas, ...resto } = parcial;
  return {
    id: `q-${sequencia}`,
    camera: 'cam-entrada',
    portaoId: null,
    sentido: 'ENTRADA',
    em: new Date('2026-12-10T12:00:00.000Z'),
    placaBruta: 'ABC1D23',
    confianca: 0.96,
    caracteres: null,
    corBruta: null,
    categoriaBruta: 'carro',
    marcaModelo: null,
    infravermelho: false,
    viaturaDetectada: false,
    imagem: null,
    ...resto,
    metricas: { ...SEM_METRICAS, larguraDaPlacaPx: 180, nitidez: 0.8, luminancia: 0.7, ...metricas },
  };
}
