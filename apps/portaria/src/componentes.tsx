/** Peças pequenas e repetidas da tela. */
import { type ReactNode, useId, useState } from 'react';

import { type Gravidade, rotulo } from './dominio.js';

export const CLASSE: Record<Gravidade, string> = {
  GRAVE: 'grave',
  ATENCAO: 'atencao',
  INFORMACAO: 'informacao',
};

/** Ícone + texto, nunca só cor (§12.3). O ícone é lido por leitor de tela. */
export function Selo({ icone, children, gravidade }: { icone: string; children: ReactNode; gravidade: Gravidade }) {
  return (
    <span className={`selo ${CLASSE[gravidade]}`}>
      <span className="icone" aria-hidden="true">
        {icone}
      </span>
      {children}
    </span>
  );
}

/**
 * Os motivos do caso. Cada um com ícone e texto; o jargão do servidor fica
 * de fora quando há tradução, e aparece quando não há.
 */
export function Motivos({ codigos, mensagens }: { codigos: readonly string[]; mensagens: readonly string[] }) {
  return (
    <ul className="motivos">
      {codigos.map((codigo, i) => {
        const r = rotulo(codigo, mensagens[i]);
        return (
          <li key={`${codigo}-${i}`} className={CLASSE[r.gravidade]}>
            <span className="icone" aria-hidden="true">
              {r.icone}
            </span>
            <span>{r.texto}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Campo de motivo. Obrigatório quando a ação precisa de justificativa, e com
 * aviso claro de que placa não entra aqui — é o que o servidor recusa, e
 * descobrir isso só depois de clicar irrita quem está com o carro no portão.
 */
export function CampoDeMotivo({
  valor,
  aoMudar,
  rotuloDoCampo = 'Motivo',
  obrigatorio = false,
}: {
  valor: string;
  aoMudar: (v: string) => void;
  rotuloDoCampo?: string;
  obrigatorio?: boolean;
}) {
  const id = useId();
  const temPlaca = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/i.test(valor);
  return (
    <div className="campo">
      <label htmlFor={id}>
        {rotuloDoCampo}
        {obrigatorio ? ' (obrigatório)' : ' (opcional)'}
      </label>
      <input
        id={id}
        type="text"
        value={valor}
        maxLength={300}
        onChange={(e) => aoMudar(e.target.value)}
        aria-describedby={temPlaca ? `${id}-aviso` : undefined}
        aria-invalid={temPlaca || undefined}
      />
      {temPlaca ? (
        <small id={`${id}-aviso`} className="atencao" style={{ padding: '0.3rem 0.5rem', borderRadius: 6 }}>
          Não escreva a placa aqui: este texto vai para o histórico sem cifra. Escreva só o porquê.
        </small>
      ) : null}
    </div>
  );
}

/** Aviso do resultado de uma ação, lido por leitor de tela assim que aparece. */
export function Resultado({ texto, gravidade }: { texto: string | null; gravidade: Gravidade }) {
  return (
    <div role="status" aria-live="polite">
      {texto == null ? null : (
        <p className={`cartao ${CLASSE[gravidade]}`} style={{ marginTop: '0.8rem' }}>
          {texto}
        </p>
      )}
    </div>
  );
}

/** Botão que não dispara duas vezes: na portaria, clique duplo abre o portão duas vezes. */
export function BotaoDeAcao({
  children,
  aoClicar,
  className,
  desabilitado,
}: {
  children: ReactNode;
  aoClicar: () => Promise<void>;
  className?: string;
  desabilitado?: boolean;
}) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={ocupado || desabilitado}
      onClick={() => {
        setOcupado(true);
        void aoClicar().finally(() => setOcupado(false));
      }}
    >
      {ocupado ? 'Aguarde…' : children}
    </button>
  );
}
