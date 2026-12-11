/**
 * A fila: os carros esperando uma pessoa decidir. É a razão de existir desta
 * tela, e por isso ela é a primeira coisa, em letra grande.
 */
import { useState } from 'react';

import { type Caso, type RespostaDoPortao, api } from './api.js';
import { BotaoDeAcao, CLASSE, CampoDeMotivo, Motivos, Resultado, Selo } from './componentes.js';
import { type Gravidade, SENTIDOS, TIPOS, faltam, hora, piorGravidade, placaLegivel } from './dominio.js';

/** Traduz a resposta do servidor em uma frase que diz a verdade. */
export function fraseDoDesfecho(r: RespostaDoPortao, confirmou: boolean): { texto: string; gravidade: Gravidade } {
  if (!confirmou) return { texto: 'Registrado: acesso negado.', gravidade: 'INFORMACAO' };
  if (r.portao == null) return { texto: 'Confirmado e registrado. Este servidor não comanda o portão.', gravidade: 'ATENCAO' };
  if (r.portao.ok) return { texto: 'Confirmado. O comando de abrir saiu para o portão.', gravidade: 'INFORMACAO' };
  // O caso saiu da fila, mas o portão NÃO abriu: dizer "aberto" aqui seria
  // mentir para quem está olhando o carro parado.
  return {
    texto: `Confirmado, mas o portão não abriu: ${r.portao.mensagem ?? r.portao.codigo ?? 'recusado'} Abra manualmente se precisar.`,
    gravidade: 'GRAVE',
  };
}

function CartaoDoCaso({ caso, aoResolver }: { caso: Caso; aoResolver: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [resultado, setResultado] = useState<{ texto: string; gravidade: Gravidade } | null>(null);
  const gravidade = piorGravidade(caso.codigos);
  const precisaMotivo = motivo.trim().length < 3;

  const resolver = async (confirmar: boolean) => {
    try {
      const r = confirmar ? await api.confirmar(caso.id, motivo.trim()) : await api.negar(caso.id, motivo.trim());
      setResultado(fraseDoDesfecho(r, confirmar));
      aoResolver();
    } catch (e: unknown) {
      setResultado({ texto: e instanceof Error ? e.message : 'Falha ao registrar.', gravidade: 'GRAVE' });
    }
  };

  return (
    <article className={`cartao caso novo ${CLASSE[gravidade]} ${caso.imagem != null ? 'com-imagem' : ''}`}>
      {caso.imagem != null ? (
        <img src={caso.imagem} alt={`Imagem da câmera ${caso.camera}`} loading="lazy" />
      ) : null}
      <div>
        <p className="placa">{placaLegivel(caso.placa)}</p>
        <p className="fraco">
          {TIPOS[caso.tipo] ?? caso.tipo} · {SENTIDOS[caso.sentido] ?? caso.sentido} · {caso.camera} · {hora(caso.em)} ·{' '}
          {faltam(caso.vencEm)}
        </p>
        <p>
          <Selo icone={gravidade === 'GRAVE' ? '!!' : '!'} gravidade={gravidade}>
            {gravidade === 'GRAVE' ? 'Confira com atenção' : 'Precisa da sua conferência'}
          </Selo>{' '}
          {caso.cor != null ? (
            <span className="fraco">
              Cor lida: {caso.cor}
              {caso.corConfiavel ? '' : ' (à noite a cor não vale)'}
            </span>
          ) : null}
        </p>

        <Motivos codigos={caso.codigos} mensagens={caso.motivos} />

        <CampoDeMotivo valor={motivo} aoMudar={setMotivo} rotuloDoCampo="Por que você está decidindo assim" />

        <div className="acoes">
          <BotaoDeAcao className="confirmar" aoClicar={() => resolver(true)}>
            Confirmar e abrir
          </BotaoDeAcao>
          <BotaoDeAcao className="negar" aoClicar={() => resolver(false)} desabilitado={precisaMotivo}>
            {precisaMotivo ? 'Para negar, escreva o motivo' : 'Negar entrada'}
          </BotaoDeAcao>
        </div>
        <Resultado texto={resultado?.texto ?? null} gravidade={resultado?.gravidade ?? 'INFORMACAO'} />
      </div>
    </article>
  );
}

export function Fila({ casos, aoResolver }: { casos: readonly Caso[]; aoResolver: () => void }) {
  return (
    <section aria-labelledby="titulo-fila">
      <h2 id="titulo-fila">
        {casos.length === 0 ? 'Nada esperando você' : `${casos.length} carro${casos.length === 1 ? '' : 's'} esperando você`}
      </h2>
      {/* Caso novo é anunciado por leitor de tela sem roubar o foco de quem
          está digitando um motivo. */}
      <div role="status" aria-live="polite" className="fraco">
        {casos.length === 0 ? 'A fila está vazia.' : `${casos.length} na fila.`}
      </div>
      {casos.length === 0 ? (
        <p className="cartao vazio">
          Quando o sistema tiver dúvida sobre um carro, ele aparece aqui com o motivo. Você confirma ou nega.
        </p>
      ) : (
        casos.map((c) => <CartaoDoCaso key={c.id} caso={c} aoResolver={aoResolver} />)
      )}
    </section>
  );
}
