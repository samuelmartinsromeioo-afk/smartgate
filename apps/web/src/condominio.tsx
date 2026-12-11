/**
 * Painel do condomínio (§12.2): painel inicial, cadastros, visitantes,
 * histórico, auditoria, equipamentos e acesso à portaria.
 *
 * Uma regra atravessa todas as telas daqui: **a tela nunca inventa o
 * resultado**. Toda ação espera a resposta da API e mostra o que ela disse,
 * inclusive quando ela recusa. Num sistema que abre portão, uma tela
 * otimista mente para quem administra.
 */
import { useCallback, useEffect, useState } from 'react';

import {
  type Acesso,
  type Equipamentos,
  type Liberacao,
  type Morador,
  type Painel as PainelDados,
  type PessoaDaPortaria,
  type Registro,
  type Unidade,
  type Veiculo,
  api,
} from './api.js';
import { Aviso, Botao, Campo, Cartao, Escolha, type Gravidade, Numero, Selo, Vazio, baixar, dataEHora, idade, placaLegivel } from './comum.js';

/**
 * Carrega algo da API e devolve estado + recarregar. Erro vira texto, nunca
 * tela branca.
 *
 * `carregar` precisa ser estável — `useCallback` no chamador, com as
 * dependências de verdade. A primeira versão disto recebia a lista de
 * dependências como argumento, e aí nenhuma ferramenta conseguia conferir se
 * ela estava completa: uma dependência esquecida congelaria a tela com dados
 * de outro condomínio. Com a função estável, a regra do React confere.
 */
function useDados<T>(carregar: () => Promise<T>): { dados: T | null; erro: string | null; recarregar: () => void } {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const buscar = useCallback(() => {
    carregar()
      .then((d) => {
        setDados(d);
        setErro(null);
      })
      .catch((e: unknown) => setErro(e instanceof Error ? e.message : 'Falha ao carregar.'));
  }, [carregar]);
  useEffect(buscar, [buscar]);
  return { dados, erro, recarregar: buscar };
}

// --- painel inicial ---------------------------------------------------------

export function Painel({ condominioId }: { condominioId: string }) {
  const { dados, erro } = useDados<PainelDados>(useCallback(() => api.painel(condominioId), [condominioId]));
  const equip = useDados<Equipamentos>(useCallback(() => api.equipamentos(condominioId), [condominioId]));

  if (erro != null) return <Aviso texto={erro} gravidade="GRAVE" />;
  if (dados == null) return <p className="fraco">Carregando…</p>;

  const atrasados = dados.sincronizacao.servidores.filter((s) => !s.atualizado);
  const problemas = (equip.dados?.equipamentos ?? []).filter((e) => e.situacao !== 'NORMAL');

  return (
    <>
      <div className="numeros">
        <Numero valor={dados.moradoresAtivos} rotulo="moradores ativos" />
        <Numero valor={dados.veiculosAtivos} rotulo="veículos ativos" />
        <Numero
          valor={dados.veiculosAguardandoAprovacao}
          rotulo="veículos esperando aprovação"
          gravidade={dados.veiculosAguardandoAprovacao > 0 ? 'ATENCAO' : undefined}
        />
        <Numero valor={dados.visitantesLiberadosAgora} rotulo="visitantes liberados agora" />
        <Numero
          valor={dados.emergenciasAtivas}
          rotulo="emergências ativas"
          gravidade={dados.emergenciasAtivas > 0 ? 'GRAVE' : undefined}
        />
      </div>

      <div className="lado-a-lado">
        <Cartao titulo="Últimas 24 horas">
          <div className="numeros">
            <Numero valor={dados.ultimas24h.entradas} rotulo="entradas" />
            <Numero valor={dados.ultimas24h.saidas} rotulo="saídas" />
            <Numero valor={dados.ultimas24h.negados} rotulo="negados" gravidade={dados.ultimas24h.negados > 0 ? 'ATENCAO' : undefined} />
            <Numero valor={dados.ultimas24h.paraAPortaria} rotulo="foram à portaria" />
          </div>
        </Cartao>

        <Cartao titulo="Sincronização" gravidade={atrasados.length > 0 ? 'ATENCAO' : undefined}>
          <p className="fraco">Versão dos cadastros na nuvem: {dados.sincronizacao.versaoDosCadastros}</p>
          {dados.sincronizacao.servidores.length === 0 ? (
            <Vazio>Nenhum servidor instalado neste condomínio.</Vazio>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col">Servidor</th>
                  <th scope="col">Último contato</th>
                  <th scope="col">Cadastros</th>
                </tr>
              </thead>
              <tbody>
                {dados.sincronizacao.servidores.map((s) => (
                  <tr key={s.id}>
                    <td>{s.nome}</td>
                    <td>{idade(s.ultimoContatoEm)}</td>
                    <td>
                      {s.atualizado ? (
                        <Selo gravidade="OK">em dia</Selo>
                      ) : (
                        <Selo gravidade="ATENCAO">versão {s.versaoAplicada}, atrás da nuvem</Selo>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Cartao>

        <Cartao titulo="Equipamentos" gravidade={problemas.length > 0 ? 'GRAVE' : undefined}>
          {equip.dados == null ? (
            <p className="fraco">Carregando…</p>
          ) : (
            <>
              {problemas.length === 0 ? (
                <p>
                  <Selo gravidade="OK">Nenhum problema relatado</Selo>
                </p>
              ) : (
                <ul className="motivos">
                  {problemas.map((p) => (
                    <li key={`${p.equipamento}-${p.nome}`} className="grave">
                      <span className="icone" aria-hidden="true">
                        !!
                      </span>
                      <span>
                        {p.nome}: {p.mensagem} ({idade(p.em)})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <table>
                <thead>
                  <tr>
                    <th scope="col">Portão</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Quando</th>
                  </tr>
                </thead>
                <tbody>
                  {equip.dados.portoes.map((g) => (
                    <tr key={g.id}>
                      <td>
                        {g.nome} <span className="fraco">({g.sentido.toLowerCase()})</span>
                      </td>
                      <td>{g.ultimo?.estado ?? <span className="fraco">sem relato</span>}</td>
                      <td>{g.ultimo != null ? idade(g.ultimo.em) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Cartao>
      </div>
    </>
  );
}

// --- unidades e moradores ---------------------------------------------------

export function Unidades({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Unidade[]>(useCallback(() => api.unidades(condominioId), [condominioId]));
  const [bloco, setBloco] = useState('');
  const [numero, setNumero] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const criar = async () => {
    try {
      await api.criarUnidade(condominioId, bloco.trim() === '' ? null : bloco.trim(), numero.trim());
      setAviso({ texto: 'Unidade criada.', gravidade: 'OK' });
      setBloco('');
      setNumero('');
      recarregar();
    } catch (e: unknown) {
      setAviso({ texto: e instanceof Error ? e.message : 'Falha ao criar.', gravidade: 'GRAVE' });
    }
  };

  return (
    <>
      <Cartao titulo="Nova unidade">
        <div className="linha">
          <Campo rotulo="Bloco" valor={bloco} aoMudar={setBloco} dica="Deixe vazio em condomínio sem bloco." />
          <Campo rotulo="Número" valor={numero} aoMudar={setNumero} obrigatorio />
          <Botao className="confirmar" desabilitado={numero.trim().length === 0} aoClicar={criar}>
            Criar
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Unidades (${dados?.length ?? 0})`}>
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Unidade</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((u) => (
                <tr key={u.id}>
                  <td>{[u.bloco, u.numero].filter((x) => x != null && x !== '').join(' ')}</td>
                  <td>{u.situacao === 'ATIVA' ? <Selo gravidade="OK">ativa</Selo> : <Selo gravidade="ATENCAO">inativa</Selo>}</td>
                  <td className="acoes-da-linha">
                    <Botao
                      aoClicar={async () => {
                        await api.alterarUnidade(condominioId, u.id, u.situacao === 'ATIVA' ? 'INATIVA' : 'ATIVA');
                        recarregar();
                      }}
                    >
                      {u.situacao === 'ATIVA' ? 'Desativar' : 'Reativar'}
                    </Botao>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

export function Moradores({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Morador[]>(useCallback(() => api.moradores(condominioId), [condominioId]));
  const unidades = useDados<Unidade[]>(useCallback(() => api.unidades(condominioId), [condominioId]));
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [unidadeId, setUnidadeId] = useState('');
  const [tipo, setTipo] = useState('TITULAR');
  const [senhaInicial, setSenhaInicial] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const lista = unidades.dados ?? [];
  const nomeDaUnidade = (id: string) => {
    const u = lista.find((x) => x.id === id);
    return u == null ? id.slice(0, 8) : [u.bloco, u.numero].filter((x) => x != null && x !== '').join(' ');
  };

  const criar = async () => {
    try {
      const r = await api.criarMorador(condominioId, { unidadeId, nome: nome.trim(), email: email.trim(), tipo });
      setSenhaInicial(r.senhaInicial ?? null);
      setAviso({
        texto: r.senhaInicial != null ? 'Morador criado. A senha inicial aparece uma vez só.' : 'Morador vinculado (a conta já existia).',
        gravidade: 'OK',
      });
      setNome('');
      setEmail('');
      recarregar();
    } catch (e: unknown) {
      setAviso({ texto: e instanceof Error ? e.message : 'Falha ao criar.', gravidade: 'GRAVE' });
    }
  };

  return (
    <>
      <Cartao titulo="Novo morador">
        <div className="linha">
          <Campo rotulo="Nome" valor={nome} aoMudar={setNome} obrigatorio />
          <Campo rotulo="E-mail" valor={email} aoMudar={setEmail} tipo="email" obrigatorio />
          <Escolha
            rotulo="Unidade"
            valor={unidadeId}
            aoMudar={setUnidadeId}
            opcoes={[{ valor: '', texto: 'escolha…' }, ...lista.map((u) => ({ valor: u.id, texto: nomeDaUnidade(u.id) }))]}
          />
          <Escolha
            rotulo="Tipo"
            valor={tipo}
            aoMudar={setTipo}
            opcoes={[
              { valor: 'TITULAR', texto: 'Titular' },
              { valor: 'DEPENDENTE', texto: 'Dependente' },
            ]}
          />
          <Botao className="confirmar" desabilitado={nome.trim() === '' || email.trim() === '' || unidadeId === ''} aoClicar={criar}>
            Criar
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
        {senhaInicial != null ? (
          <>
            <p className="fraco">Senha inicial — entregue à pessoa e ela troca no primeiro acesso:</p>
            <code className="segredo">{senhaInicial}</code>
          </>
        ) : null}
      </Cartao>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Moradores (${dados?.length ?? 0})`}>
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Unidade</th>
                <th scope="col">Tipo</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.usuario?.nome ?? m.nome ?? '—'}
                    <br />
                    <span className="fraco">{m.usuario?.email ?? ''}</span>
                  </td>
                  <td>{nomeDaUnidade(m.unidadeId)}</td>
                  <td>{m.tipo === 'TITULAR' ? 'Titular' : 'Dependente'}</td>
                  <td>{m.situacao === 'ATIVO' ? <Selo gravidade="OK">ativo</Selo> : <Selo gravidade="ATENCAO">inativo</Selo>}</td>
                  <td className="acoes-da-linha">
                    <Botao
                      aoClicar={async () => {
                        await api.alterarMorador(condominioId, m.id, m.situacao === 'ATIVO' ? 'INATIVO' : 'ATIVO');
                        recarregar();
                      }}
                    >
                      {m.situacao === 'ATIVO' ? 'Desativar' : 'Reativar'}
                    </Botao>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

// --- veículos ---------------------------------------------------------------

const SITUACOES: Record<string, { texto: string; gravidade: Gravidade }> = {
  ATIVO: { texto: 'ativo', gravidade: 'OK' },
  PENDENTE: { texto: 'esperando aprovação', gravidade: 'ATENCAO' },
  INATIVO: { texto: 'inativo', gravidade: 'ATENCAO' },
  REMOVIDO: { texto: 'removido', gravidade: 'GRAVE' },
};

export function Veiculos({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Veiculo[]>(useCallback(() => api.veiculos(condominioId), [condominioId]));
  const unidades = useDados<Unidade[]>(useCallback(() => api.unidades(condominioId), [condominioId]));
  const [placa, setPlaca] = useState('');
  const [cor, setCor] = useState('');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [categoria, setCategoria] = useState('CARRO');
  const [unidadeId, setUnidadeId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const lista = unidades.dados ?? [];
  const daUnidade = (id: string) => {
    const u = lista.find((x) => x.id === id);
    return u == null ? id.slice(0, 8) : [u.bloco, u.numero].filter((x) => x != null && x !== '').join(' ');
  };

  const agir = async (f: () => Promise<unknown>, certo: string) => {
    try {
      await f();
      setAviso({ texto: certo, gravidade: 'OK' });
      recarregar();
    } catch (e: unknown) {
      setAviso({ texto: e instanceof Error ? e.message : 'Falha na ação.', gravidade: 'GRAVE' });
    }
  };

  const limpa = placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

  return (
    <>
      <Cartao titulo="Novo veículo">
        <div className="linha">
          <Campo rotulo="Placa" valor={placa} aoMudar={(v) => setPlaca(v.toUpperCase())} obrigatorio dica={limpa.length === 7 ? placaLegivel(limpa) : `${limpa.length} de 7`} />
          <Campo rotulo="Cor" valor={cor} aoMudar={setCor} obrigatorio />
          <Campo rotulo="Marca" valor={marca} aoMudar={setMarca} />
          <Campo rotulo="Modelo" valor={modelo} aoMudar={setModelo} />
          <Escolha
            rotulo="Tipo"
            valor={categoria}
            aoMudar={setCategoria}
            opcoes={[
              { valor: 'CARRO', texto: 'Carro' },
              { valor: 'MOTO', texto: 'Moto' },
              { valor: 'UTILITARIO', texto: 'Utilitário' },
              { valor: 'CAMINHAO', texto: 'Caminhão' },
              { valor: 'ONIBUS', texto: 'Ônibus' },
            ]}
          />
          <Escolha
            rotulo="Unidade"
            valor={unidadeId}
            aoMudar={setUnidadeId}
            opcoes={[{ valor: '', texto: 'escolha…' }, ...lista.map((u) => ({ valor: u.id, texto: daUnidade(u.id) }))]}
          />
          <Botao
            className="confirmar"
            desabilitado={limpa.length !== 7 || cor.trim() === '' || unidadeId === ''}
            aoClicar={() =>
              agir(
                () =>
                  api.criarVeiculo(condominioId, {
                    unidadeId,
                    placa: limpa,
                    cor: cor.trim(),
                    categoria,
                    ...(marca.trim() !== '' ? { marca: marca.trim() } : {}),
                    ...(modelo.trim() !== '' ? { modelo: modelo.trim() } : {}),
                  }),
                'Veículo cadastrado.',
              )
            }
          >
            Cadastrar
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>

      <Cartao titulo="Motivo (para bloquear)">
        <p className="fraco">Bloquear um veículo exige motivo. Ele vai para a auditoria.</p>
        <Campo rotulo="Motivo" valor={motivo} aoMudar={setMotivo} />
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Veículos (${dados?.length ?? 0})`}>
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Placa</th>
                <th scope="col">Veículo</th>
                <th scope="col">Unidade</th>
                <th scope="col">Situação</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((v) => {
                const s = SITUACOES[v.situacao] ?? { texto: v.situacao, gravidade: 'ATENCAO' as Gravidade };
                const bloqueado = v.bloqueioPermanente || (v.bloqueadoAte != null && new Date(v.bloqueadoAte) > new Date());
                return (
                  <tr key={v.id}>
                    <td style={{ fontWeight: 700, letterSpacing: '0.04em' }}>{placaLegivel(v.placa)}</td>
                    <td>
                      {[v.marca, v.modelo].filter((x) => x != null && x !== '').join(' ') || '—'}
                      <br />
                      <span className="fraco">
                        {v.cor ?? '—'} · {v.categoria ?? '—'}
                      </span>
                    </td>
                    <td>{daUnidade(v.unidadeId)}</td>
                    <td>
                      <Selo gravidade={s.gravidade}>{s.texto}</Selo>
                      {bloqueado ? (
                        <>
                          {' '}
                          <Selo gravidade="GRAVE">bloqueado</Selo>
                        </>
                      ) : null}
                    </td>
                    <td className="acoes-da-linha">
                      {v.situacao === 'PENDENTE' ? (
                        <Botao className="confirmar" aoClicar={() => agir(() => api.acaoNoVeiculo(condominioId, v.id, 'aprovar'), 'Veículo aprovado.')}>
                          Aprovar
                        </Botao>
                      ) : null}
                      {bloqueado ? (
                        <Botao aoClicar={() => agir(() => api.acaoNoVeiculo(condominioId, v.id, 'desbloquear', { motivo: motivo.trim() || 'liberado pela gestão' }), 'Veículo desbloqueado.')}>
                          Desbloquear
                        </Botao>
                      ) : (
                        <Botao
                          className="negar"
                          desabilitado={motivo.trim().length < 3}
                          aoClicar={() => agir(() => api.acaoNoVeiculo(condominioId, v.id, 'bloquear', { motivo: motivo.trim() }), 'Veículo bloqueado.')}
                        >
                          Bloquear
                        </Botao>
                      )}
                      {v.situacao === 'ATIVO' ? (
                        <Botao aoClicar={() => agir(() => api.acaoNoVeiculo(condominioId, v.id, 'desativar'), 'Veículo desativado.')}>Desativar</Botao>
                      ) : v.situacao === 'INATIVO' ? (
                        <Botao aoClicar={() => agir(() => api.acaoNoVeiculo(condominioId, v.id, 'reativar'), 'Veículo reativado.')}>Reativar</Botao>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

// --- visitantes -------------------------------------------------------------

export function Visitantes({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Liberacao[]>(useCallback(() => api.visitantes(condominioId), [condominioId]));
  const [aviso, setAviso] = useState<string | null>(null);

  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Aviso texto={aviso} />
      <Cartao titulo={`Liberações de visitante (${dados?.length ?? 0})`}>
        <p className="fraco">
          Quem libera visitante é o morador, pelo aplicativo. A gestão vê e pode cancelar. A liberação vence sozinha,
          inclusive com o servidor do condomínio sem internet.
        </p>
        {dados != null && dados.length === 0 ? <Vazio>Nenhuma liberação vigente.</Vazio> : null}
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Placa</th>
                <th scope="col">Vale de</th>
                <th scope="col">Até</th>
                <th scope="col">Na portaria</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 700 }}>{placaLegivel(l.placa)}</td>
                  <td>{dataEHora(l.de)}</td>
                  <td>{dataEHora(l.ate)}</td>
                  <td>
                    {l.entregueEm != null ? <Selo gravidade="OK">entregue</Selo> : <Selo gravidade="ATENCAO">a caminho</Selo>}
                  </td>
                  <td className="acoes-da-linha">
                    {l.canceladaEm == null ? (
                      <Botao
                        className="negar"
                        aoClicar={async () => {
                          await api.cancelarVisitante(condominioId, l.id);
                          setAviso('Liberação cancelada.');
                          recarregar();
                        }}
                      >
                        Cancelar
                      </Botao>
                    ) : (
                      <span className="fraco">cancelada {dataEHora(l.canceladaEm)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

// --- histórico --------------------------------------------------------------

const ACOES: Record<string, { texto: string; gravidade: Gravidade }> = {
  ABRIR: { texto: 'abriu', gravidade: 'OK' },
  REGISTRAR: { texto: 'registrado', gravidade: 'INFORMACAO' },
  CONSULTAR_PORTARIA: { texto: 'foi à portaria', gravidade: 'ATENCAO' },
  NEGAR: { texto: 'negado', gravidade: 'GRAVE' },
};

export function Historico({ condominioId }: { condominioId: string }) {
  const [filtro, setFiltro] = useState<{ placa: string; acao: string; de: string }>({ placa: '', acao: '', de: '' });
  const [aplicado, setAplicado] = useState(filtro);
  const { dados, erro } = useDados<Acesso[]>(
    useCallback(() =>
      api.acessos(condominioId, {
        ...(aplicado.placa.trim() !== '' ? { placa: aplicado.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase() } : {}),
        ...(aplicado.acao !== '' ? { acao: aplicado.acao } : {}),
        ...(aplicado.de !== '' ? { de: new Date(aplicado.de).toISOString() } : {}),
      }), [condominioId, aplicado]));
  const [aviso, setAviso] = useState<string | null>(null);
  // O nome do portão vem do cadastro; o evento guarda só o id.
  const portoes = useDados<{ id: string; nome: string; sentido: string; ativo: boolean; abrePeloLaco: boolean }[]>(
    useCallback(() => api.portoes(condominioId), [condominioId]),
  );

  return (
    <>
      <Cartao titulo="Filtros">
        <div className="linha">
          <Campo rotulo="Placa" valor={filtro.placa} aoMudar={(v) => setFiltro({ ...filtro, placa: v.toUpperCase() })} />
          <Escolha
            rotulo="Resultado"
            valor={filtro.acao}
            aoMudar={(v) => setFiltro({ ...filtro, acao: v })}
            opcoes={[
              { valor: '', texto: 'todos' },
              { valor: 'ABRIR', texto: 'abriu' },
              { valor: 'CONSULTAR_PORTARIA', texto: 'foi à portaria' },
              { valor: 'NEGAR', texto: 'negado' },
              { valor: 'REGISTRAR', texto: 'registrado (saída)' },
            ]}
          />
          <Campo rotulo="A partir de" valor={filtro.de} aoMudar={(v) => setFiltro({ ...filtro, de: v })} tipo="datetime-local" />
          <Botao className="confirmar" aoClicar={() => setAplicado(filtro)}>
            Aplicar
          </Botao>
          <Botao
            aoClicar={async () => {
              try {
                const csv = await api.acessosCsv(condominioId, {
                  ...(aplicado.placa.trim() !== '' ? { placa: aplicado.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase() } : {}),
                  ...(aplicado.acao !== '' ? { acao: aplicado.acao } : {}),
                });
                baixar(`acessos-${new Date().toISOString().slice(0, 10)}.csv`, csv);
                setAviso('Arquivo gerado. A exportação fica registrada na auditoria.');
              } catch (e: unknown) {
                setAviso(e instanceof Error ? e.message : 'Falha ao exportar.');
              }
            }}
          >
            Exportar CSV
          </Botao>
        </div>
        <Aviso texto={aviso} />
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Acessos (${dados?.length ?? 0})`}>
        {dados != null && dados.length === 0 ? <Vazio>Nenhum acesso com esses filtros.</Vazio> : null}
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Placa</th>
                <th scope="col">Lido</th>
                <th scope="col">Sentido</th>
                <th scope="col">Tipo</th>
                <th scope="col">Resultado</th>
                <th scope="col">Origem</th>
                <th scope="col">Motivos</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((a) => {
                const r = ACOES[a.acao] ?? { texto: a.acao, gravidade: 'INFORMACAO' as Gravidade };
                return (
                  <tr key={a.id}>
                    <td>{dataEHora(a.ocorridoEm)}</td>
                    <td style={{ fontWeight: 700 }}>{placaLegivel(a.placa)}</td>
                    <td className="fraco">
                      {[a.corLida, a.categoriaLida].filter((x) => x != null).join(' · ') || '—'}
                      {a.confianca != null ? ` · ${Math.round(a.confianca * 100)}%` : ''}
                    </td>
                    <td>{a.sentido === 'ENTRADA' ? 'entrada' : 'saída'}</td>
                    <td>{a.tipo.toLowerCase()}</td>
                    <td>
                      <Selo gravidade={r.gravidade}>{r.texto}</Selo>
                    </td>
                    {/* §12.2 pede câmera, estado do portão e id do evento. */}
                    <td className="fraco">
                      {a.camera ?? 'câmera não informada'}
                      {a.estadoDoPortao != null ? ' · portão ' + a.estadoDoPortao : ''}
                      {portoes.dados != null && a.portaoId != null
                        ? ' · ' + (portoes.dados.find((g) => g.id === a.portaoId)?.nome ?? '')
                        : ''}
                      <br />
                      <span title="Id do evento, para procurar no bruto">{a.id.slice(0, 8)}</span>
                    </td>
                    <td className="fraco">{a.motivos.map((m) => m.mensagem).join(' ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

// --- acesso à portaria ------------------------------------------------------

export function AcessoDaPortaria({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<PessoaDaPortaria[]>(useCallback(() => api.pessoasDaPortaria(condominioId), [condominioId]));
  const [gerada, setGerada] = useState<{ nome: string; senha: string } | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  return (
    <>
      <Cartao titulo="Quem entra na tela da portaria">
        <p className="fraco">
          A senha da portaria é <strong>separada</strong> da senha da conta, de propósito: o computador da portaria é a
          máquina mais exposta do condomínio, e o servidor do condomínio guarda o hash dela para funcionar sem internet.
          Assim, o que vaza de lá não abre este painel. Revogar aqui não mexe na conta da pessoa.
        </p>
        {gerada != null ? (
          <>
            <p>
              Senha da portaria de <strong>{gerada.nome}</strong>. Ela aparece <strong>uma vez</strong>:
            </p>
            <code className="segredo">{gerada.senha}</code>
          </>
        ) : null}
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Pessoas com acesso à portaria (${dados?.length ?? 0})`}>
        {dados != null && dados.length === 0 ? (
          <Vazio>Ninguém tem papel de porteiro, síndico ou administração neste condomínio.</Vazio>
        ) : null}
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Pessoa</th>
                <th scope="col">Papéis</th>
                <th scope="col">Senha da portaria</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.nome}
                    <br />
                    <span className="fraco">{p.email}</span>
                  </td>
                  <td className="fraco">{p.papeis.join(', ').toLowerCase()}</td>
                  <td>
                    {p.senhaDefinidaEm == null ? (
                      <Selo gravidade="ATENCAO">sem senha: não entra</Selo>
                    ) : (
                      <Selo gravidade="OK">definida {dataEHora(p.senhaDefinidaEm)}</Selo>
                    )}
                  </td>
                  <td className="acoes-da-linha">
                    <Botao
                      className="confirmar"
                      aoClicar={async () => {
                        try {
                          const r = await api.definirSenhaDaPortaria(condominioId, p.id);
                          if (r.senha != null) setGerada({ nome: r.nome, senha: r.senha });
                          setAviso({ texto: 'Senha definida. Ela vai ao servidor do condomínio no próximo pacote.', gravidade: 'OK' });
                          recarregar();
                        } catch (e: unknown) {
                          setAviso({ texto: e instanceof Error ? e.message : 'Falha.', gravidade: 'GRAVE' });
                        }
                      }}
                    >
                      {p.senhaDefinidaEm == null ? 'Gerar senha' : 'Gerar outra'}
                    </Botao>
                    {p.senhaDefinidaEm != null ? (
                      <Botao
                        className="negar"
                        aoClicar={async () => {
                          try {
                            await api.revogarSenhaDaPortaria(condominioId, p.id);
                            setGerada(null);
                            setAviso({ texto: 'Acesso à portaria revogado. A sessão dela cai no próximo pacote.', gravidade: 'ATENCAO' });
                            recarregar();
                          } catch (e: unknown) {
                            setAviso({ texto: e instanceof Error ? e.message : 'Falha.', gravidade: 'GRAVE' });
                          }
                        }}
                      >
                        Revogar
                      </Botao>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

// --- portões ----------------------------------------------------------------

export function Portoes({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<{ id: string; nome: string; sentido: string; ativo: boolean; abrePeloLaco: boolean }[]>(
    useCallback(() => api.portoes(condominioId), [condominioId]));
  const [nome, setNome] = useState('');
  const [sentido, setSentido] = useState('ENTRADA');
  const [laco, setLaco] = useState('nao');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  return (
    <>
      <Cartao titulo="Novo portão">
        <p className="fraco">
          "Abre pelo laço" significa que a central do portão abre sozinha quando o carro chega — típico da saída. Nesses
          portões o software só registra a passagem; ele não comanda.
        </p>
        <div className="linha">
          <Campo rotulo="Nome" valor={nome} aoMudar={setNome} obrigatorio />
          <Escolha
            rotulo="Sentido"
            valor={sentido}
            aoMudar={setSentido}
            opcoes={[
              { valor: 'ENTRADA', texto: 'Entrada' },
              { valor: 'SAIDA', texto: 'Saída' },
            ]}
          />
          <Escolha
            rotulo="Abre pelo laço"
            valor={laco}
            aoMudar={setLaco}
            opcoes={[
              { valor: 'nao', texto: 'Não: o software comanda' },
              { valor: 'sim', texto: 'Sim: a central abre sozinha' },
            ]}
          />
          <Botao
            className="confirmar"
            desabilitado={nome.trim().length < 2}
            aoClicar={async () => {
              try {
                await api.criarPortao(condominioId, nome.trim(), sentido, laco === 'sim');
                setAviso({ texto: 'Portão criado.', gravidade: 'OK' });
                setNome('');
                recarregar();
              } catch (e: unknown) {
                setAviso({ texto: e instanceof Error ? e.message : 'Falha ao criar.', gravidade: 'GRAVE' });
              }
            }}
          >
            Criar
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Portões (${dados?.length ?? 0})`}>
        {dados != null && dados.length === 0 ? <Vazio>Nenhum portão cadastrado.</Vazio> : null}
        <table>
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">Sentido</th>
              <th scope="col">Comando</th>
            </tr>
          </thead>
          <tbody>
            {(dados ?? []).map((g) => (
              <tr key={g.id}>
                <td>{g.nome}</td>
                <td>{g.sentido === 'ENTRADA' ? 'entrada' : 'saída'}</td>
                <td>{g.abrePeloLaco ? <Selo gravidade="INFORMACAO">abre pelo laço</Selo> : <Selo gravidade="OK">software comanda</Selo>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Cartao>
    </>
  );
}

// --- configuração -----------------------------------------------------------

/** Só os campos que a gestão mexe no dia a dia; o resto é ajuste técnico. */
const CAMPOS_DA_CONFIGURACAO: readonly {
  readonly chave: string;
  readonly rotulo: string;
  readonly tipo: 'numero' | 'sim-nao' | 'escolha';
  readonly ajuda: string;
  readonly opcoes?: readonly { readonly valor: string; readonly texto: string }[];
}[] = [
  {
    chave: 'aprovacaoDeVeiculo',
    rotulo: 'Veículo cadastrado pelo morador',
    tipo: 'escolha',
    ajuda: 'Com aprovação da gestão, o veículo não abre nada antes de alguém conferir.',
    opcoes: [
      { valor: 'GESTAO', texto: 'Passa por aprovação da gestão' },
      { valor: 'AUTOMATICA', texto: 'Fica ativo na hora' },
    ],
  },
  { chave: 'visitantesPermitidos', rotulo: 'Aceitar visitante de carro', tipo: 'sim-nao', ajuda: 'Desligado, nenhum visitante entra de carro.' },
  { chave: 'vagasDeVisitante', rotulo: 'Vagas de visitante', tipo: 'numero', ajuda: 'Quantos visitantes podem estar dentro ao mesmo tempo.' },
  { chave: 'prazoMaximoDeVisitanteDias', rotulo: 'Prazo máximo que o morador pode dar (dias)', tipo: 'numero', ajuda: '' },
  { chave: 'visitantesSimultaneosPorUnidade', rotulo: 'Liberações ao mesmo tempo por unidade', tipo: 'numero', ajuda: '' },
  { chave: 'minutosDoModoEmergencia', rotulo: 'Duração da emergência (minutos)', tipo: 'numero', ajuda: 'Quanto tempo a chamada de emergência vale depois de acionada.' },
  { chave: 'diasMaximosSemSincronizar', rotulo: 'Dias que o condomínio pode ficar sem internet', tipo: 'numero', ajuda: 'Passado o prazo, visitante novo passa pela portaria. Morador continua entrando.' },
  { chave: 'exigirDuasLeituras', rotulo: 'Exigir que câmera e servidor concordem', tipo: 'sim-nao', ajuda: 'Recomendado. Desligar aumenta a chance de abrir para placa lida errado.' },
  { chave: 'saidaLivre', rotulo: 'Saída livre', tipo: 'sim-nao', ajuda: 'A saída abre pelo laço e o sistema só registra.' },
];

export function Configuracao({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Record<string, unknown>>(useCallback(() => api.configuracao(condominioId), [condominioId]));
  const [mudancas, setMudancas] = useState<Record<string, unknown>>({});
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const valor = (chave: string): unknown => (chave in mudancas ? mudancas[chave] : dados?.[chave]);

  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo="Como este condomínio decide">
        <p className="fraco">
          Mudança aqui vai para o servidor do condomínio no próximo pacote, assinada. Enquanto não chegar, vale a
          configuração anterior.
        </p>
        {dados == null ? (
          <p className="fraco">Carregando…</p>
        ) : (
          <>
            {CAMPOS_DA_CONFIGURACAO.map((c) =>
              c.tipo === 'escolha' ? (
                <Escolha
                  key={c.chave}
                  rotulo={c.rotulo}
                  valor={String(valor(c.chave) ?? '')}
                  aoMudar={(v) => setMudancas({ ...mudancas, [c.chave]: v })}
                  opcoes={c.opcoes ?? []}
                  dica={c.ajuda}
                />
              ) : c.tipo === 'sim-nao' ? (
                <Escolha
                  key={c.chave}
                  rotulo={c.rotulo}
                  valor={valor(c.chave) === true ? 'sim' : 'nao'}
                  aoMudar={(v) => setMudancas({ ...mudancas, [c.chave]: v === 'sim' })}
                  opcoes={[
                    { valor: 'sim', texto: 'Sim' },
                    { valor: 'nao', texto: 'Não' },
                  ]}
                  dica={c.ajuda}
                />
              ) : (
                <Campo
                  key={c.chave}
                  rotulo={c.rotulo}
                  valor={String(valor(c.chave) ?? '')}
                  aoMudar={(v) => setMudancas({ ...mudancas, [c.chave]: Number(v) })}
                  tipo="number"
                  dica={c.ajuda}
                />
              ),
            )}
            <div className="acoes">
              <Botao
                className="confirmar"
                desabilitado={Object.keys(mudancas).length === 0}
                aoClicar={async () => {
                  try {
                    await api.salvarConfiguracao(condominioId, mudancas);
                    setMudancas({});
                    setAviso({ texto: 'Configuração salva e enviada ao condomínio.', gravidade: 'OK' });
                    recarregar();
                  } catch (e: unknown) {
                    setAviso({ texto: e instanceof Error ? e.message : 'Falha ao salvar.', gravidade: 'GRAVE' });
                  }
                }}
              >
                Salvar
              </Botao>
              {Object.keys(mudancas).length > 0 ? <Botao aoClicar={() => setMudancas({})}>Descartar mudanças</Botao> : null}
            </div>
            <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
          </>
        )}
      </Cartao>
    </>
  );
}

// --- auditoria --------------------------------------------------------------

export function Auditoria({ condominioId }: { condominioId: string }) {
  const { dados, erro } = useDados<Registro[]>(useCallback(() => api.auditoria(condominioId), [condominioId]));
  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo="Auditoria">
        <p className="fraco">Quem fez, o quê, quando e de onde. Estes registros não podem ser alterados nem apagados.</p>
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Ação</th>
                <th scope="col">Entidade</th>
                <th scope="col">Antes → depois</th>
                <th scope="col">De onde</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((r) => (
                <tr key={r.id}>
                  <td>{dataEHora(r.criadoEm)}</td>
                  <td>{r.acao.toLowerCase().replace(/_/g, ' ')}</td>
                  <td className="fraco">
                    {r.entidade ?? '—'}
                    {r.entidadeId != null ? ` ${r.entidadeId.slice(0, 8)}` : ''}
                  </td>
                  <td className="fraco" style={{ maxWidth: '26rem', wordBreak: 'break-word' }}>
                    {resumo(r.antes)} {r.antes != null && r.depois != null ? '→' : ''} {resumo(r.depois)}
                  </td>
                  <td className="fraco">{r.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Cartao>
    </>
  );
}

function resumo(v: unknown): string {
  if (v == null) return '';
  const texto = JSON.stringify(v);
  return texto.length > 160 ? `${texto.slice(0, 160)}…` : texto;
}
