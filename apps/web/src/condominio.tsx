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
  type CodigoDeEntrada,
  type Equipamentos,
  type Liberacao,
  type Morador,
  type Painel as PainelDados,
  type PedidoDeCadastro,
  type PessoaDaPortaria,
  type Portao,
  type Posso,
  type Registro,
  type Unidade,
  type Veiculo,
  api,
} from './api.js';
import { Aviso, Botao, Campo, Cartao, Escolha, type Gravidade, Numero, Selo, Vazio, baixar, dataEHora, idade, placaLegivel } from './comum.js';
import { QUEM_MUDA, frasesDeCarro, frasesDeVisitante, limiteDaUnidadeEmTexto } from './regras.js';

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

/**
 * As regras deste condomínio, na tela em que valem.
 *
 * Existe porque a gestão não tem mais tela de configuração (21/12/2026): sem
 * isto, o síndico não tinha como saber o limite de carros nem para responder
 * ao morador que reclama. A escolha foi mostrar cada regra onde ela é usada, em
 * vez de devolver uma tela de consulta que ninguém abre antes de precisar.
 *
 * O cartão não tem botão de propósito: aqui não se muda nada.
 */
function Regras({ frases }: { frases: readonly string[] }) {
  return (
    <Cartao titulo="As regras deste condomínio">
      <ul className="regras">
        {frases.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <p className="fraco">{QUEM_MUDA}</p>
    </Cartao>
  );
}

/** As regras do condomínio, para a tela que precisa delas. */
function useRegras(condominioId: string): Posso | null {
  // Regra na tela é conforto: se a rota falhar, a tela continua funcionando sem
  // ela. Por isso o erro não aparece — apareceria no lugar errado, e a pessoa
  // veio aqui aprovar um carro, não ler uma regra.
  return useDados<Posso>(useCallback(() => api.posso(condominioId), [condominioId])).dados;
}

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
  const regras = useRegras(condominioId);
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
                <th scope="col">Carros</th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((u) => (
                <tr key={u.id}>
                  <td>{[u.bloco, u.numero].filter((x) => x != null && x !== '').join(' ')}</td>
                  <td>{u.situacao === 'ATIVA' ? <Selo gravidade="OK">ativa</Selo> : <Selo gravidade="ATENCAO">inativa</Selo>}</td>
                  {/*
                    Quantos carros esta unidade pode ter. A exceção substitui o
                    limite do condomínio, e quem a define é a plataforma: aqui é
                    só leitura, para o síndico poder responder ao morador.
                  */}
                  <td>{limiteDaUnidadeEmTexto(u.limiteDeVeiculos ?? null, regras?.veiculosPorUnidade ?? null)}</td>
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

/**
 * O QR do convite.
 *
 * Buscado com o token da sessão e exibido como data URL, em vez de um
 * `<img src="/condominios/.../qr.svg">`: a rota exige autenticação, e `<img>`
 * não manda cabeçalho `authorization`. Fazer a rota pública para o `<img>`
 * funcionar seria publicar o código do condomínio.
 */
function QrDoConvite({ condominioId }: { condominioId: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void api
      .qrDoConvite(condominioId)
      .then((s) => {
        if (vivo) setSvg(s);
      })
      .catch((e: unknown) => {
        if (vivo) setErro(e instanceof Error ? e.message : 'Não foi possível gerar o QR.');
      });
    return () => {
      vivo = false;
    };
  }, [condominioId]);

  if (erro != null) return <p className="fraco">{erro}</p>;
  if (svg == null) return <p className="fraco">Gerando o QR…</p>;

  // `encodeURIComponent` em vez de base64: o SVG é ASCII e isso evita o
  // vai-e-vem de `btoa` com acento, que já quebrou em outro lugar.
  return (
    <img
      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      alt="QR code do convite do condomínio"
      width={240}
      height={240}
    />
  );
}

/**
 * Pedidos de cadastro: quem se cadastrou sozinho pelo aplicativo e espera o
 * síndico. Fica acima da lista de moradores de propósito — é o que precisa de
 * decisão, e decisão vem antes de consulta.
 *
 * O QR code mora aqui, e não no aplicativo: gerar QR no celular pediria uma
 * biblioteca fora do Expo Go, e mural se imprime do computador de qualquer
 * jeito.
 */
export function PedidosDeCadastro({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<PedidoDeCadastro[]>(useCallback(() => api.pedidos(condominioId), [condominioId]));
  const codigo = useDados<CodigoDeEntrada>(useCallback(() => api.codigoDeEntrada(condominioId), [condominioId]));
  const unidades = useDados<Unidade[]>(useCallback(() => api.unidades(condominioId), [condominioId]));
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [destinos, setDestinos] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const lista = dados ?? [];
  const falhou = (e: unknown) => setAviso({ texto: e instanceof Error ? e.message : 'Falha.', gravidade: 'GRAVE' });
  const rotuloDaUnidade = (u: { bloco: string | null; numero: string } | null) =>
    u == null ? '—' : u.bloco != null && u.bloco !== '' ? `${u.bloco}-${u.numero}` : u.numero;


  return (
    <>
      <Cartao titulo="Código para os moradores se cadastrarem">
        <p className="fraco">
          Mande este link no grupo do condomínio. O morador abre, cria a conta e escolhe o apartamento
          {codigo.dados?.entradaAutomatica === true ? ' — e já fica cadastrado, sem passar por você' : ', e você decide'}.{' '}
          <strong>Gerar um convite novo faz o anterior deixar de valer na hora.</strong>
        </p>
        {codigo.dados?.codigo == null ? (
          <Botao
            className="confirmar"
            aoClicar={async () => {
              try {
                await api.girarCodigo(condominioId);
                codigo.recarregar();
              } catch (e: unknown) {
                falhou(e);
              }
            }}
          >
            Gerar o código
          </Botao>
        ) : (
          <>
            <code className="segredo">{codigo.dados.codigo}</code>
            {codigo.dados.link != null ? <code className="segredo">{codigo.dados.link}</code> : null}
            <p className="fraco">
              {!codigo.dados.valendo
                ? 'Este convite NÃO vale mais: venceu, esgotou ou os pedidos estão fechados.'
                : codigo.dados.entradaAutomatica
                  ? 'Quem abrir este link e preencher JÁ ENTRA como morador.'
                  : 'Quem abrir este link manda um pedido para a fila abaixo.'}
              {codigo.dados.expiraEm != null ? ` Vale até ${new Date(codigo.dados.expiraEm).toLocaleDateString('pt-BR')}.` : ' Sem prazo para vencer.'}
              {codigo.dados.usosRestantes != null ? ` Ainda cabem ${codigo.dados.usosRestantes} pessoa(s).` : ''}
            </p>
            {codigo.dados.avisoSobreOLink != null ? <Aviso texto={codigo.dados.avisoSobreOLink} gravidade="GRAVE" /> : null}
            {codigo.dados.mensagemParaCompartilhar != null ? (
              <Botao
                aoClicar={async () => {
                  await navigator.clipboard.writeText(codigo.dados?.mensagemParaCompartilhar ?? '');
                  setAviso({ texto: 'Mensagem copiada. Cole no grupo do condomínio.', gravidade: 'OK' });
                }}
              >
                Copiar a mensagem para o grupo
              </Botao>
            ) : null}
            <QrDoConvite condominioId={condominioId} />
            <div className="linha">
              <Botao
                aoClicar={async () => {
                  try {
                    await api.abrirPedidos(condominioId, codigo.dados?.pedidosAbertos !== true);
                    codigo.recarregar();
                  } catch (e: unknown) {
                    falhou(e);
                  }
                }}
              >
                {codigo.dados.pedidosAbertos ? 'Fechar os pedidos' : 'Abrir os pedidos'}
              </Botao>
              <Botao
                aoClicar={async () => {
                  try {
                    await api.girarCodigo(condominioId);
                    setAviso({ texto: 'Código novo gerado. O anterior não vale mais — avise o condomínio.', gravidade: 'ATENCAO' });
                    codigo.recarregar();
                  } catch (e: unknown) {
                    falhou(e);
                  }
                }}
              >
                Gerar um código novo
              </Botao>
            </div>
          </>
        )}
        <Aviso texto={codigo.erro} gravidade="GRAVE" />
      </Cartao>

      <Cartao titulo={`Pedidos de cadastro (${lista.length})`}>
        {lista.length === 0 ? <Vazio>Nenhum pedido esperando.</Vazio> : null}
        <table>
          <thead>
            <tr>
              <th scope="col">Quem</th>
              <th scope="col">Apartamento</th>
              <th scope="col">Vínculo</th>
              <th scope="col">Pediu em</th>
              <th scope="col">Decidir</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.usuario.nome}</strong>
                  <br />
                  <span className="fraco">{p.usuario.email}</span>
                </td>
                <td>
                  <Escolha
                    rotulo="Apartamento"
                    valor={destinos[p.id] ?? p.unidade?.id ?? p.unidadeId}
                    aoMudar={(v) => setDestinos((d) => ({ ...d, [p.id]: v }))}
                    opcoes={(unidades.dados ?? []).map((u) => ({ valor: u.id, texto: rotuloDaUnidade(u) }))}
                  />
                </td>
                <td>{p.tipo === 'TITULAR' ? 'Titular' : 'Mora junto'}</td>
                <td>{new Date(p.criadoEm).toLocaleString('pt-BR')}</td>
                <td>
                  <Botao
                    className="confirmar"
                    aoClicar={async () => {
                      try {
                        await api.aprovarPedido(condominioId, p.id, destinos[p.id] ?? p.unidade?.id ?? p.unidadeId);
                        setAviso({ texto: `${p.usuario.nome} agora é morador.`, gravidade: 'OK' });
                        recarregar();
                      } catch (e: unknown) {
                        falhou(e);
                      }
                    }}
                  >
                    Aprovar
                  </Botao>
                  <Campo
                    rotulo="Motivo da recusa"
                    valor={motivos[p.id] ?? ''}
                    aoMudar={(v) => setMotivos((m) => ({ ...m, [p.id]: v }))}
                  />
                  <Botao
                    className="negar"
                    desabilitado={(motivos[p.id] ?? '').trim().length < 3}
                    aoClicar={async () => {
                      try {
                        await api.recusarPedido(condominioId, p.id, (motivos[p.id] ?? '').trim());
                        setAviso({ texto: 'Pedido recusado. A pessoa recebeu o motivo.', gravidade: 'ATENCAO' });
                        recarregar();
                      } catch (e: unknown) {
                        falhou(e);
                      }
                    }}
                  >
                    Recusar
                  </Botao>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Aviso texto={aviso?.texto ?? erro} gravidade={aviso?.gravidade ?? 'GRAVE'} />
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
  const regras = useRegras(condominioId);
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
  // Exceções contadas da própria lista de unidades, que a tela já carregou.
  const excecoes = lista.filter((u) => u.limiteDeVeiculos != null).length;

  return (
    <>
      {regras != null ? <Regras frases={frasesDeCarro(regras, excecoes)} /> : null}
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
  const regras = useRegras(condominioId);
  const [aviso, setAviso] = useState<string | null>(null);

  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Aviso texto={aviso} />
      {/*
        As regras vêm antes da lista nesta tela porque são a resposta de "liberei
        o visitante e mesmo assim ele não entrou": vaga ocupada manda para a
        portaria, fora do horário o portão nega. Sem isto, o síndico abria um
        chamado para cada caso.
      */}
      {regras != null ? <Regras frases={frasesDeVisitante(regras)} /> : null}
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
  const portoes = useDados<Portao[]>(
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

/**
 * Só leitura. Portão é instalação física (câmera, controladora, fiação) e entra
 * no contrato: quem cadastra é a plataforma, na implantação. A API também não
 * deixa a gestão criar — esta tela só não oferece o que daria erro.
 */
export function Portoes({ condominioId }: { condominioId: string }) {
  const { dados, erro } = useDados<Portao[]>(useCallback(() => api.portoes(condominioId), [condominioId]));

  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Portões (${dados?.length ?? 0})`}>
        <p className="fraco">
          Os portões são cadastrados pela equipe de instalação, conforme o contrato: cada um tem câmera e controladora
          próprias no local. Para incluir ou mudar um portão, fale com o suporte.
        </p>
        <p className="fraco">
          "Abre pelo laço" quer dizer que a central do portão abre sozinha quando o carro chega — típico da saída. Nesses
          portões o software só registra a passagem; ele não comanda.
        </p>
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
  readonly tipo: 'numero' | 'numero-ou-vazio' | 'sim-nao' | 'escolha';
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
  /*
   * Estes dois faltavam no formulário até 21/12/2026, e isso era um buraco de
   * verdade: a API aceita os dois campos e o limite de carros é imposto a cada
   * cadastro, mas não havia por onde a plataforma defini-lo. O condomínio que
   * pedisse "dois carros por apartamento" não seria atendido.
   */
  {
    chave: 'veiculosPorUnidade',
    rotulo: 'Carros por apartamento',
    tipo: 'numero-ou-vazio',
    ajuda: 'Vazio = sem limite. Um apartamento pode ter exceção, em Unidades.',
  },
  {
    chave: 'aprovacaoDeMorador',
    rotulo: 'Quem abre o link do convite',
    tipo: 'escolha',
    ajuda: 'Morador libera visitante, e visitante abre o portão: entrada na hora depende do link ter prazo e número de usos.',
    opcoes: [
      { valor: 'AUTOMATICA', texto: 'Já vira morador na hora' },
      { valor: 'SINDICO', texto: 'Fica na fila do síndico' },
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

/**
 * A configuração do condomínio — **tela da plataforma**.
 *
 * Mora neste arquivo, junto de `CAMPOS_DA_CONFIGURACAO` e das explicações de
 * cada regra, mas é usada só pelo painel da plataforma: desde 21/12/2026 as
 * regras do condomínio são alteradas pela administração do sistema, a pedido
 * formal. A gestão do condomínio não tem esta tela — nem para consultar, porque
 * uma tela que não deixa mexer em nada é só mais um item de menu para abrir,
 * ler e fechar.
 *
 * O motivo da mudança: a configuração decide com que confiança o portão abre
 * sozinho, se visitante entra e se carro de morador precisa de aprovação. Nas
 * mãos de quem é eleito pelo condomínio e responde a ele, isso é poder de abrir
 * o portão para quem quiser sem deixar de parecer regra do prédio.
 */
export function Configuracao({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Record<string, unknown>>(
    useCallback(() => api.configuracaoDaPlataforma(condominioId).then((r) => r.configuracao), [condominioId]),
  );
  const [mudancas, setMudancas] = useState<Record<string, unknown>>({});
  const [pedidoPor, setPedidoPor] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const valor = (chave: string): unknown => (chave in mudancas ? mudancas[chave] : dados?.[chave]);

  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo="Como este condomínio decide">
        <p className="fraco">
          Mudança aqui vai para o servidor do condomínio no próximo pacote, assinada. Enquanto não chegar, vale a
          configuração anterior. <strong>O síndico é avisado</strong> de que as regras mudaram, e a auditoria guarda
          quem pediu.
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
                  aoMudar={(v) =>
                    setMudancas({
                      ...mudancas,
                      // Campo que aceita vazio manda `null` (= sem limite). Sem
                      // isto, apagar o número virava `Number('')`, ou seja 0 —
                      // e a API recusaria com "mínimo 1", sem a pessoa entender
                      // que o que ela queria era justamente tirar o limite.
                      [c.chave]: c.tipo === 'numero-ou-vazio' && v.trim() === '' ? null : Number(v),
                    })
                  }
                  tipo="number"
                  dica={c.ajuda}
                />
              ),
            )}
            <>
              {/*
                  A origem do pedido é OBRIGATÓRIA, e a API recusa sem ela: se a
                  plataforma pudesse alterar sem dizer a mando de quem, o poder
                  teria só mudado de mãos.
                */}
                <Campo
                  rotulo="Quem pediu esta mudança"
                  valor={pedidoPor}
                  aoMudar={setPedidoPor}
                  dica="Por exemplo: e-mail da síndica Marta em 20/12/2026, ata da assembleia de 15/12."
                  obrigatorio
                />
                <div className="acoes">
                  <Botao
                    className="confirmar"
                    desabilitado={Object.keys(mudancas).length === 0 || pedidoPor.trim().length < 5}
                    aoClicar={async () => {
                      try {
                        await api.salvarConfiguracaoDaPlataforma(condominioId, mudancas, pedidoPor.trim());
                        setMudancas({});
                        setPedidoPor('');
                        setAviso({ texto: 'Configuração alterada. O síndico foi avisado e o condomínio recebe no próximo pacote.', gravidade: 'OK' });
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
            </>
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
