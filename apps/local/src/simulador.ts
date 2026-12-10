import { CATEGORIAS } from '@sg/protocolo';
import type { CategoriaDeVeiculo } from '@sg/regras';

import type { LeituraDoPortao } from './decisor.js';

/**
 * Simulador de câmera: transforma argumentos de linha de comando numa
 * leitura, como a câmera e o reconhecimento entregariam. Serve para testar a
 * decisão ponta a ponta sem hardware.
 *
 *   --placa ABC1D23 --confianca 0.95       leitura da câmera
 *   --placa2 ABC1D23 --confianca2 0.93     segunda opinião (padrão: igual à 1ª)
 *   --sem-segunda-leitura                  servidor de reconhecimento fora
 *   --cor prata --cor-noturna              cor lida (noturna = não confiável)
 *   --categoria CARRO --sentido ENTRADA --portao <id>
 *   --viatura                              câmera identificou viatura
 *   --portao-inapto                        portão em falha/manutenção
 */
export function leituraDosArgumentos(args: readonly string[]): LeituraDoPortao {
  const valor = (nome: string) => {
    const i = args.indexOf(`--${nome}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const tem = (nome: string) => args.includes(`--${nome}`);
  const numero = (nome: string, padrao: number) => {
    const v = valor(nome);
    const n = v == null ? padrao : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`--${nome} precisa estar entre 0 e 1.`);
    return n;
  };

  const placa = valor('placa');
  const confianca = numero('confianca', 0.95);
  const camera = placa ? { placa, confianca } : null;
  const servidor = tem('sem-segunda-leitura') || camera == null ? null : { placa: valor('placa2') ?? camera.placa, confianca: numero('confianca2', confianca) };

  const categoria = (valor('categoria') ?? 'CARRO').toUpperCase();
  if (!(CATEGORIAS as readonly string[]).includes(categoria)) throw new Error(`--categoria deve ser uma de: ${CATEGORIAS.join(', ')}`);
  const sentido = (valor('sentido') ?? 'ENTRADA').toUpperCase();
  if (sentido !== 'ENTRADA' && sentido !== 'SAIDA') throw new Error('--sentido deve ser ENTRADA ou SAIDA');

  return {
    portaoId: valor('portao') ?? null,
    sentido,
    camera,
    servidor,
    cor: valor('cor') ?? null,
    corConfiavel: !tem('cor-noturna'),
    categoria: categoria as CategoriaDeVeiculo,
    viaturaDetectada: tem('viatura'),
    portaoApto: !tem('portao-inapto'),
  };
}
