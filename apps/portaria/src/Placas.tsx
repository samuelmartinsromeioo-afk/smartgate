/**
 * Bloquear ou liberar uma placa aqui na portaria (§11: funciona com a
 * internet fora). Toda ordem tem prazo, e o prazo aparece antes de confirmar
 * — permissão sem validade é permissão esquecida.
 */
import { useState } from 'react';

import { api } from './api.js';
import { BotaoDeAcao, CampoDeMotivo, Resultado } from './componentes.js';
import { type Gravidade, placaLegivel } from './dominio.js';

const PRAZOS = [
  { horas: 2, texto: '2 horas' },
  { horas: 12, texto: '12 horas' },
  { horas: 24, texto: '1 dia' },
  { horas: 72, texto: '3 dias (máximo)' },
];

export function Placas() {
  const [placa, setPlaca] = useState('');
  const [motivo, setMotivo] = useState('');
  const [horas, setHoras] = useState(12);
  const [resultado, setResultado] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const limpa = placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const pronto = limpa.length === 7 && motivo.trim().length >= 3;

  const ordenar = async (bloquear: boolean) => {
    try {
      const r = bloquear
        ? await api.bloquearPlaca(limpa, motivo.trim(), horas)
        : await api.liberarPlaca(limpa, motivo.trim(), horas);
      setResultado({
        texto: `${bloquear ? 'Bloqueada' : 'Liberada'} a placa ${placaLegivel(r.placa)} até ${new Date(r.validoAte).toLocaleString('pt-BR')}. Vale já na próxima passagem.`,
        gravidade: bloquear ? 'ATENCAO' : 'INFORMACAO',
      });
      setPlaca('');
      setMotivo('');
    } catch (e: unknown) {
      setResultado({ texto: e instanceof Error ? e.message : 'Falha ao registrar a ordem.', gravidade: 'GRAVE' });
    }
  };

  return (
    <section aria-labelledby="titulo-placas">
      <h2 id="titulo-placas">Bloquear ou liberar uma placa</h2>
      <div className="cartao">
        <p className="fraco">
          Funciona sem internet. A ordem vale só neste condomínio, até o prazo escolhido, e fica registrada com o seu
          nome. Liberar aqui NÃO desfaz bloqueio permanente feito pela administração.
        </p>
        <div className="linha">
          <div className="campo">
            <label htmlFor="placa">Placa</label>
            <input
              id="placa"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="ABC1D23"
              value={placa}
              maxLength={10}
              onChange={(e) => setPlaca(e.target.value.toUpperCase())}
              aria-describedby="ajuda-placa"
            />
            <small id="ajuda-placa" className="fraco">
              {limpa.length === 0 ? 'Sete caracteres, com ou sem hífen.' : limpa.length === 7 ? placaLegivel(limpa) : `${limpa.length} de 7`}
            </small>
          </div>
          <div className="campo">
            <label htmlFor="prazo">Por quanto tempo</label>
            <select id="prazo" value={horas} onChange={(e) => setHoras(Number(e.target.value))}>
              {PRAZOS.map((p) => (
                <option key={p.horas} value={p.horas}>
                  {p.texto}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="linha">
          <CampoDeMotivo valor={motivo} aoMudar={setMotivo} obrigatorio />
        </div>
        <div className="acoes">
          <BotaoDeAcao className="negar" desabilitado={!pronto} aoClicar={() => ordenar(true)}>
            Bloquear esta placa
          </BotaoDeAcao>
          <BotaoDeAcao className="confirmar" desabilitado={!pronto} aoClicar={() => ordenar(false)}>
            Liberar esta placa
          </BotaoDeAcao>
        </div>
        <Resultado texto={resultado?.texto ?? null} gravidade={resultado?.gravidade ?? 'INFORMACAO'} />
      </div>
    </section>
  );
}
