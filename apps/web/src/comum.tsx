/** Peças repetidas dos painéis. */
import { type ReactNode, useId, useState } from 'react';

export type Gravidade = 'GRAVE' | 'ATENCAO' | 'INFORMACAO' | 'OK';

export const CLASSE: Record<Gravidade, string> = {
  GRAVE: 'grave',
  ATENCAO: 'atencao',
  INFORMACAO: 'informacao',
  OK: 'ok',
};

const ICONE: Record<Gravidade, string> = { GRAVE: '!!', ATENCAO: '!', INFORMACAO: 'i', OK: 'OK' };

/** Ícone + texto, nunca só cor. */
export function Selo({ gravidade, children, icone }: { gravidade: Gravidade; children: ReactNode; icone?: string | undefined }) {
  return (
    <span className={`selo ${CLASSE[gravidade]}`}>
      <span className="icone" aria-hidden="true">
        {icone ?? ICONE[gravidade]}
      </span>
      {children}
    </span>
  );
}

export function Cartao({ titulo, children, gravidade }: { titulo?: string | undefined; children: ReactNode; gravidade?: Gravidade | undefined }) {
  return (
    <section className={`cartao ${gravidade != null ? CLASSE[gravidade] : ''}`}>
      {titulo != null ? <h3>{titulo}</h3> : null}
      {children}
    </section>
  );
}

export function Numero({ valor, rotulo, gravidade }: { valor: number | string; rotulo: string; gravidade?: Gravidade | undefined }) {
  return (
    <div className={`numero ${gravidade != null ? CLASSE[gravidade] : ''}`}>
      <strong>{valor}</strong>
      <span>{rotulo}</span>
    </div>
  );
}

export function Campo({
  rotulo,
  valor,
  aoMudar,
  tipo = 'text',
  dica,
  obrigatorio,
  desabilitado,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: string | undefined;
  dica?: string | undefined;
  obrigatorio?: boolean | undefined;
  /** Campo de consulta: mostra o valor e não deixa mexer. */
  desabilitado?: boolean | undefined;
}) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>
        {rotulo}
        {obrigatorio === true ? ' *' : ''}
      </label>
      <input
        id={id}
        type={tipo}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        disabled={desabilitado === true}
        aria-describedby={dica != null ? `${id}-d` : undefined}
      />
      {dica != null ? (
        <small id={`${id}-d`} className="fraco">
          {dica}
        </small>
      ) : null}
    </div>
  );
}

export function Escolha({
  rotulo,
  valor,
  opcoes,
  aoMudar,
  dica,
  desabilitado,
}: {
  rotulo: string;
  valor: string;
  opcoes: readonly { readonly valor: string; readonly texto: string }[];
  aoMudar: (v: string) => void;
  dica?: string | undefined;
  /** Campo de consulta: mostra o valor e não deixa mexer. */
  desabilitado?: boolean | undefined;
}) {
  const id = useId();
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <select
        id={id}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        disabled={desabilitado === true}
        aria-describedby={dica != null && dica !== '' ? `${id}-d` : undefined}
      >
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      {dica != null && dica !== '' ? (
        <small id={`${id}-d`} className="fraco">
          {dica}
        </small>
      ) : null}
    </div>
  );
}

/** Botão que não dispara duas vezes e mostra que está trabalhando. */
export function Botao({
  children,
  aoClicar,
  className,
  desabilitado,
}: {
  children: ReactNode;
  aoClicar: () => Promise<unknown> | void;
  className?: string | undefined;
  desabilitado?: boolean | undefined;
}) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={ocupado || desabilitado}
      onClick={() => {
        const r = aoClicar();
        if (r instanceof Promise) {
          setOcupado(true);
          void r.finally(() => setOcupado(false));
        }
      }}
    >
      {ocupado ? 'Aguarde…' : children}
    </button>
  );
}

export function Aviso({ texto, gravidade = 'INFORMACAO' }: { texto: string | null; gravidade?: Gravidade | undefined }) {
  return (
    <div role="status" aria-live="polite">
      {texto == null ? null : <p className={`cartao ${CLASSE[gravidade]}`}>{texto}</p>}
    </div>
  );
}

export function Vazio({ children }: { children: ReactNode }) {
  return <p className="cartao vazio">{children}</p>;
}

export function dataEHora(iso: string | null): string {
  if (iso == null) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function placaLegivel(placa: string | null): string {
  if (placa == null || placa.length === 0) return '—';
  return placa.length === 7 ? `${placa.slice(0, 3)} ${placa.slice(3)}` : placa;
}

/** "há 3 min", "há 2 h": o painel mostra idade, não data, para estado ao vivo. */
export function idade(iso: string | null, agora = Date.now()): string {
  if (iso == null) return 'nunca';
  const ms = agora - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '—';
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dia(s)`;
}

/** Baixa um texto como arquivo, sem servidor no meio. */
export function baixar(nome: string, conteudo: string, tipo = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}
