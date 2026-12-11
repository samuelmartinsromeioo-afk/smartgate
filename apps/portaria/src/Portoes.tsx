/** Os portões: estado ao vivo e abertura manual com motivo obrigatório. */
import { useState } from 'react';

import { type EstadoDoPortao, type Pessoa, api } from './api.js';
import { BotaoDeAcao, CLASSE, CampoDeMotivo, Resultado, Selo } from './componentes.js';
import { type Gravidade, estadoDoPortao } from './dominio.js';

export function FaixaDosPortoes({ portoes }: { portoes: readonly EstadoDoPortao[] }) {
  if (portoes.length === 0) return <span className="fraco">Portão manual</span>;
  return (
    <>
      {portoes.map((p) => {
        const e = estadoDoPortao(p.estado);
        return (
          <Selo key={p.nome} icone={e.gravidade === 'GRAVE' ? '!!' : e.gravidade === 'ATENCAO' ? '!' : 'OK'} gravidade={e.gravidade}>
            {p.nome}: {e.texto}
            {p.muda ? ' (controladora muda)' : ''}
          </Selo>
        );
      })}
    </>
  );
}

export function Portoes({ portoes, pessoa, aoAgir }: { portoes: readonly EstadoDoPortao[]; pessoa: Pessoa; aoAgir: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [resultado, setResultado] = useState<{ texto: string; gravidade: Gravidade } | null>(null);
  const gestao = pessoa.papel === 'SINDICO' || pessoa.papel === 'ADMIN_CONDOMINIO';
  const semMotivo = motivo.trim().length < 3;

  const agir = async (acao: 'abrir' | 'bloquear' | 'liberar' | 'limpar', chave: string) => {
    try {
      const texto = motivo.trim();
      if (acao === 'abrir') {
        const r = await api.abrirPortao(chave, texto);
        setResultado(
          r.ok === false
            ? { texto: `O portão não abriu: ${String(r.portao?.mensagem ?? '')}`, gravidade: 'GRAVE' }
            : { texto: 'Comando de abrir enviado ao portão.', gravidade: 'INFORMACAO' },
        );
      } else if (acao === 'bloquear') {
        await api.bloquearPortao(chave, texto);
        setResultado({ texto: 'Portão bloqueado. Nenhuma abertura automática até liberar.', gravidade: 'ATENCAO' });
      } else if (acao === 'liberar') {
        await api.liberarPortao(chave, texto);
        setResultado({ texto: 'Portão liberado.', gravidade: 'INFORMACAO' });
      } else {
        await api.limparFalha(chave, texto);
        setResultado({ texto: 'Falha encerrada. Confira o portão na hora.', gravidade: 'ATENCAO' });
      }
      setMotivo('');
      aoAgir();
    } catch (e: unknown) {
      setResultado({ texto: e instanceof Error ? e.message : 'Falha ao comandar o portão.', gravidade: 'GRAVE' });
    }
  };

  return (
    <section aria-labelledby="titulo-portoes">
      <h2 id="titulo-portoes">Portões</h2>
      {portoes.length === 0 ? (
        <p className="cartao vazio">Este servidor não comanda portão. A abertura é manual, na chave.</p>
      ) : null}

      <div className="cartao">
        <p className="fraco">
          Toda abertura pela portaria fica registrada com o seu nome e o motivo. Escreva o motivo antes de clicar.
        </p>
        <div className="linha">
          <CampoDeMotivo valor={motivo} aoMudar={setMotivo} rotuloDoCampo="Motivo" obrigatorio />
        </div>
      </div>

      {portoes.map((p) => {
        const e = estadoDoPortao(p.estado);
        return (
          <article key={p.nome} className={`cartao ${CLASSE[e.gravidade]}`}>
            <h3>{p.nome}</h3>
            <p>
              <Selo icone={e.gravidade === 'GRAVE' ? '!!' : 'OK'} gravidade={e.gravidade}>
                {e.texto}
              </Selo>
            </p>
            <div className="acoes">
              <BotaoDeAcao className="confirmar" desabilitado={semMotivo} aoClicar={() => agir('abrir', p.chave)}>
                Abrir agora
              </BotaoDeAcao>
              {gestao ? (
                <>
                  <BotaoDeAcao desabilitado={semMotivo} aoClicar={() => agir('bloquear', p.chave)}>
                    Bloquear (manutenção)
                  </BotaoDeAcao>
                  <BotaoDeAcao desabilitado={semMotivo} aoClicar={() => agir('liberar', p.chave)}>
                    Liberar
                  </BotaoDeAcao>
                  {p.estado === 'FALHA' ? (
                    <BotaoDeAcao desabilitado={semMotivo} aoClicar={() => agir('limpar', p.chave)}>
                      Encerrar a falha
                    </BotaoDeAcao>
                  ) : null}
                </>
              ) : (
                <p className="fraco">Bloquear e liberar portão é só do síndico ou da administração.</p>
              )}
            </div>
          </article>
        );
      })}
      <Resultado texto={resultado?.texto ?? null} gravidade={resultado?.gravidade ?? 'INFORMACAO'} />
    </section>
  );
}
