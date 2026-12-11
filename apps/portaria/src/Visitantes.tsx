/**
 * Visitantes esperados. §12.3 pede a lista do dia: é o que o porteiro olha
 * quando chega um carro que ele não conhece, antes de ligar para o morador.
 */
import { type Visitante } from './api.js';
import { Selo } from './componentes.js';
import { dataEHora, faltam, placaLegivel } from './dominio.js';

export function Visitantes({ visitantes }: { visitantes: readonly Visitante[] }) {
  return (
    <section aria-labelledby="titulo-visitantes">
      <h2 id="titulo-visitantes">Visitantes esperados</h2>
      {visitantes.length === 0 ? (
        <p className="cartao vazio">
          Nenhum visitante liberado para as próximas horas. Quando um morador liberar alguém pelo aplicativo, a placa
          aparece aqui na hora.
        </p>
      ) : (
        <div className="cartao">
          <table>
            <caption className="fraco" style={{ textAlign: 'left', paddingBottom: '0.6rem' }}>
              A liberação vence sozinha, mesmo sem internet.
            </caption>
            <thead>
              <tr>
                <th scope="col">Placa</th>
                <th scope="col">Carro</th>
                <th scope="col">Vale de</th>
                <th scope="col">Até</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {visitantes.map((v) => (
                <tr key={v.id}>
                  <td style={{ fontWeight: 700, letterSpacing: '0.05em' }}>{placaLegivel(v.placa)}</td>
                  <td>{[v.cor, v.categoria].filter((x) => x != null).join(' · ') || '—'}</td>
                  <td>{dataEHora(v.de)}</td>
                  <td>{dataEHora(v.ate)}</td>
                  <td>
                    {v.valeAgora ? (
                      <Selo icone="OK" gravidade="INFORMACAO">
                        vale agora · {faltam(v.ate)}
                      </Selo>
                    ) : (
                      <Selo icone="!" gravidade="ATENCAO">
                        começa {dataEHora(v.de)}
                      </Selo>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
