/**
 * Painel do superadministrador (§12.1).
 *
 * O objetivo declarado no prompt é "perceber de relance se está tudo
 * funcionando". Então a primeira tela é uma linha por condomínio com um selo
 * de saúde, e o detalhe fica a um clique — não o contrário.
 */
import { useCallback, useEffect, useState } from 'react';

import { type CondominioDaLista, type LinhaDaVisaoGeral, type Portao, type Registro, api } from './api.js';
import { Aviso, Botao, Campo, Cartao, Escolha, type Gravidade, Numero, Selo, Vazio, dataEHora, idade } from './comum.js';
import { Configuracao } from './condominio.js';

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

// --- visão geral ------------------------------------------------------------

export function VisaoGeral() {
  const { dados, erro, recarregar } = useDados<LinhaDaVisaoGeral[]>(useCallback(() => api.visaoGeral(), []));
  const [aberto, setAberto] = useState<string | null>(null);

  // Estado ao vivo: relê sozinho, porque esta tela fica aberta num monitor.
  useEffect(() => {
    const t = setInterval(recarregar, 30_000);
    return () => clearInterval(t);
  }, [recarregar]);

  const linhas = dados ?? [];
  const comProblema = linhas.filter((c) => !c.saudavel);

  return (
    <>
      <div className="numeros">
        <Numero valor={linhas.length} rotulo="condomínios" />
        <Numero valor={linhas.filter((c) => c.saudavel).length} rotulo="tudo em ordem" gravidade="OK" />
        <Numero
          valor={comProblema.length}
          rotulo="precisam de atenção"
          gravidade={comProblema.length > 0 ? 'GRAVE' : undefined}
        />
        <Numero valor={linhas.filter((c) => c.semServidor).length} rotulo="sem servidor instalado" />
      </div>

      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo="Condomínios">
        {linhas.length === 0 ? <Vazio>Nenhum condomínio cadastrado ainda.</Vazio> : null}
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Condomínio</th>
                <th scope="col">Situação</th>
                <th scope="col">Servidor</th>
                <th scope="col">Cadastros</th>
                <th scope="col">Equipamentos</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((c) => {
                const s = c.servidores[0];
                const inv = s?.inventario ?? null;
                return (
                  <tr key={c.id}>
                    <td>
                      <button type="button" className="segredo" style={{ all: 'unset', cursor: 'pointer', fontWeight: 700 }} onClick={() => setAberto(aberto === c.id ? null : c.id)}>
                        {c.nome}
                      </button>
                      {aberto === c.id ? (
                        <div className="fraco">
                          id {c.id}
                          <br />
                          {c.servidores.map((x) => (
                            <span key={x.id}>
                              {x.nome}: versão {x.versaoDoSoftware ?? '—'}, pacote {x.versaoAplicada}, contato {idade(x.ultimoContatoEm)}{' '}
                              {/*
                                Revogar existia só na API, sem botão: é a ação de
                                quando um servidor é trocado ou roubado, e
                                precisar de chamada manual à API justamente
                                nessa hora é o pior momento possível.

                                A confirmação é dupla porque isto DERRUBA O
                                PORTÃO do condomínio até alguém instalar outro
                                servidor — a conexão cai na hora e a chave morre.
                              */}
                              <button
                                type="button"
                                className="ligacao"
                                onClick={async () => {
                                  const certeza = window.confirm(
                                    [
                                      `Revogar "${x.nome}" de ${c.nome}?`,
                                      '',
                                      'A conexão cai NA HORA e a chave deixa de valer. O condomínio fica sem servidor',
                                      'local até alguém instalar outro, e o portão para de ser comandado pelo sistema.',
                                      '',
                                      'Faça isto se o equipamento foi trocado, perdido ou roubado.',
                                    ].join('\n'),
                                  );
                                  if (!certeza) return;
                                  if (window.prompt('Para confirmar, escreva: REVOGAR') !== 'REVOGAR') return;
                                  try {
                                    await api.revogarServidor(x.id);
                                    recarregar();
                                  } catch (e: unknown) {
                                    window.alert(e instanceof Error ? e.message : 'Falha ao revogar.');
                                  }
                                }}
                              >
                                revogar
                              </button>
                              <br />
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {c.situacao === 'ATIVO' ? (
                        <Selo gravidade="OK">ativo</Selo>
                      ) : (
                        <Selo gravidade="GRAVE">{c.situacao.toLowerCase()}</Selo>
                      )}
                    </td>
                    <td>
                      {c.semServidor ? (
                        <Selo gravidade="ATENCAO">não instalado</Selo>
                      ) : s?.online === true ? (
                        <Selo gravidade="OK">no ar</Selo>
                      ) : (
                        <Selo gravidade="GRAVE">sem contato {idade(s?.ultimoContatoEm ?? null)}</Selo>
                      )}
                    </td>
                    <td>
                      {s == null ? '—' : s.atualizado ? <Selo gravidade="OK">em dia</Selo> : <Selo gravidade="ATENCAO">atrás da nuvem</Selo>}
                    </td>
                    <td className="fraco">
                      {inv == null ? (
                        'não relatado'
                      ) : (
                        <>
                          {inv.cameras.length} câmera(s), {inv.controladoras.filter((x) => x.ativo).length} controladora(s)
                          {inv.controladoras.some((x) => !x.verificado && x.ativo) ? (
                            <>
                              {' '}
                              <Selo gravidade="ATENCAO">driver não verificado</Selo>
                            </>
                          ) : null}
                          {inv.segundaLeitura ? '' : ' · sem segunda leitura'}
                        </>
                      )}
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

// --- condomínios ------------------------------------------------------------

export function Condominios({
  aoAbrir,
  temPapelEm,
}: {
  aoAbrir: (id: string, nome: string) => void;
  /** Se quem está olhando tem papel NESTE condomínio. Ver o comentário no botão. */
  temPapelEm: (condominioId: string) => boolean;
}) {
  const { dados, erro, recarregar } = useDados<CondominioDaLista[]>(useCallback(() => api.condominios(), []));
  const [nome, setNome] = useState('');
  const [motivo, setMotivo] = useState('');
  const [escolhido, setEscolhido] = useState<string>('');
  const [email, setEmail] = useState('');
  const [nomeDoUsuario, setNomeDoUsuario] = useState('');
  const [papel, setPapel] = useState('SINDICO');
  const [nomeDoServidor, setNomeDoServidor] = useState('Portaria');
  const [segredo, setSegredo] = useState<{ titulo: string; valor: string } | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const lista = dados ?? [];
  const erroDe = (e: unknown) => setAviso({ texto: e instanceof Error ? e.message : 'Falha.', gravidade: 'GRAVE' });

  return (
    <>
      <Cartao titulo="Novo condomínio">
        <div className="linha">
          <Campo rotulo="Nome" valor={nome} aoMudar={setNome} obrigatorio />
          <Botao
            className="confirmar"
            desabilitado={nome.trim().length < 2}
            aoClicar={async () => {
              try {
                await api.criarCondominio(nome.trim(), 'America/Sao_Paulo');
                setNome('');
                setAviso({ texto: 'Condomínio criado.', gravidade: 'OK' });
                recarregar();
              } catch (e: unknown) {
                erroDe(e);
              }
            }}
          >
            Criar
          </Botao>
        </div>
      </Cartao>

      <Cartao titulo="Instalar e administrar">
        <p className="fraco">
          Escolha o condomínio e faça o que precisa: criar quem administra, gerar o token de instalação do servidor
          local, cadastrar os portões do contrato ou suspender o contrato. Suspender PARA A SINCRONIZAÇÃO, não o portão — ninguém fica preso na rua por
          causa de contrato.
        </p>
        <Escolha
          rotulo="Condomínio"
          valor={escolhido}
          aoMudar={setEscolhido}
          opcoes={[{ valor: '', texto: 'escolha…' }, ...lista.map((c) => ({ valor: c.id, texto: c.nome }))]}
        />
        {escolhido !== '' ? (
          <>
            <div className="linha">
              <Campo rotulo="Nome da pessoa" valor={nomeDoUsuario} aoMudar={setNomeDoUsuario} />
              <Campo rotulo="E-mail" valor={email} aoMudar={setEmail} tipo="email" />
              <Escolha
                rotulo="Papel"
                valor={papel}
                aoMudar={setPapel}
                opcoes={[
                  { valor: 'ADMIN_CONDOMINIO', texto: 'Administração' },
                  { valor: 'SINDICO', texto: 'Síndico' },
                  { valor: 'PORTEIRO', texto: 'Porteiro' },
                  { valor: 'MORADOR', texto: 'Morador' },
                ]}
              />
              <Botao
                className="confirmar"
                desabilitado={email.trim() === '' || nomeDoUsuario.trim() === ''}
                aoClicar={async () => {
                  try {
                    const r = await api.criarUsuario(escolhido, email.trim(), nomeDoUsuario.trim(), papel);
                    if (r.senhaInicial != null) setSegredo({ titulo: `Senha inicial de ${nomeDoUsuario.trim()}`, valor: r.senhaInicial });
                    setAviso({ texto: r.senhaInicial != null ? 'Pessoa criada.' : 'Papel concedido a uma conta que já existia.', gravidade: 'OK' });
                    setEmail('');
                    setNomeDoUsuario('');
                  } catch (e: unknown) {
                    erroDe(e);
                  }
                }}
              >
                Dar acesso
              </Botao>
            </div>

            <div className="linha">
              <Campo rotulo="Nome do servidor local" valor={nomeDoServidor} aoMudar={setNomeDoServidor} />
              <Botao
                aoClicar={async () => {
                  try {
                    const r = await api.criarServidor(escolhido, nomeDoServidor.trim());
                    setSegredo({
                      titulo: 'Token de instalação (uso único, vale 24 h). Rode no servidor do condomínio:',
                      valor: `node dist/main.js inscrever --api <URL-DA-API> --token ${r.token}`,
                    });
                    setAviso({ texto: 'Servidor cadastrado. O token aparece uma vez.', gravidade: 'OK' });
                  } catch (e: unknown) {
                    erroDe(e);
                  }
                }}
              >
                Gerar token de instalação
              </Botao>
            </div>

            <div className="linha">
              <Campo rotulo="Motivo (para suspender ou reativar)" valor={motivo} aoMudar={setMotivo} />
              <Botao
                className="negar"
                desabilitado={motivo.trim().length < 3}
                aoClicar={async () => {
                  try {
                    await api.alterarSituacao(escolhido, 'SUSPENSO', motivo.trim());
                    setAviso({ texto: 'Condomínio suspenso: a sincronização para, o portão continua.', gravidade: 'ATENCAO' });
                    recarregar();
                  } catch (e: unknown) {
                    erroDe(e);
                  }
                }}
              >
                Suspender
              </Botao>
              <Botao
                desabilitado={motivo.trim().length < 3}
                aoClicar={async () => {
                  try {
                    await api.alterarSituacao(escolhido, 'ATIVO', motivo.trim());
                    setAviso({ texto: 'Condomínio reativado.', gravidade: 'OK' });
                    recarregar();
                  } catch (e: unknown) {
                    erroDe(e);
                  }
                }}
              >
                Reativar
              </Botao>
              {/*
                Só aparece para quem tem papel NESTE condomínio. Administrar a
                plataforma não dá acesso ao cadastro de ninguém: as rotas de
                condomínio exigem papel naquele condomínio, e a API responde 403.
                O botão existia para todo mundo e levava a uma tela de erro —
                convite para porta fechada. Quando não há papel, o lugar dele é
                ocupado pela explicação abaixo.
              */}
              {temPapelEm(escolhido) ? (
                <Botao aoClicar={() => aoAbrir(escolhido, lista.find((c) => c.id === escolhido)?.nome ?? '')}>
                  Abrir o painel deste condomínio
                </Botao>
              ) : null}
            </div>
          </>
        ) : null}

        {escolhido !== '' && !temPapelEm(escolhido) ? (
          <p className="fraco">
            Você não tem papel neste condomínio, então o painel dele responderia “sem permissão”. É assim de
            propósito: a plataforma administra os condomínios e <strong>não lê o cadastro deles</strong> — nem morador,
            nem placa, nem quem entrou e a que horas. Para entrar, alguém da gestão precisa lhe dar um papel aqui, e
            essa concessão fica na auditoria.
          </p>
        ) : null}

        {segredo != null ? (
          <>
            <p className="fraco">{segredo.titulo}</p>
            <code className="segredo">{segredo.valor}</code>
          </>
        ) : null}
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>

      {/* key: trocar de condomínio zera o formulário, para não criar portão no condomínio errado. */}
      {escolhido !== '' ? <PortoesDaInstalacao key={escolhido} condominioId={escolhido} /> : null}

      {/*
        A configuração do condomínio é alterada AQUI, pela plataforma, e não pelo
        síndico — decisão de 21/12/2026. Reaproveita a mesma tela do painel do
        condomínio, com `editavel`, para a lista de campos e as explicações não
        existirem em dois lugares e divergirem com o tempo.
      */}
      {escolhido !== '' ? (
        <Cartao titulo="Regras deste condomínio">
          <p className="fraco">
            O síndico <strong>vê</strong> estas regras e não as altera. Mudança se faz aqui, a pedido formal do
            condomínio, e fica registrada com a origem do pedido.
          </p>
          <Configuracao condominioId={escolhido} editavel lerDaPlataforma />
        </Cartao>
      ) : null}

      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo={`Todos os condomínios (${lista.length})`}>
        <table>
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">Situação</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((c) => (
              <tr key={c.id}>
                <td>{c.nome}</td>
                <td>{c.situacao === 'ATIVO' ? <Selo gravidade="OK">ativo</Selo> : <Selo gravidade="GRAVE">{c.situacao.toLowerCase()}</Selo>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Cartao>
    </>
  );
}

// --- portões do condomínio --------------------------------------------------

/**
 * Cadastrar portão é da plataforma, não do síndico: cada portão é câmera,
 * controladora e fiação no local, e entra no contrato. O síndico vê a lista
 * no painel dele, mas não cria.
 *
 * O id aparece aqui porque é ele que vai no `portaoId` do `portoes.json` do
 * servidor local — é o que amarra o relé na parede ao portão do painel.
 */
function PortoesDaInstalacao({ condominioId }: { condominioId: string }) {
  const { dados, erro, recarregar } = useDados<Portao[]>(useCallback(() => api.portoesDaPlataforma(condominioId), [condominioId]));
  const [nome, setNome] = useState('');
  const [sentido, setSentido] = useState('ENTRADA');
  const [laco, setLaco] = useState('nao');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);
  const lista = dados ?? [];

  return (
    <Cartao titulo={`Portões do contrato (${lista.length})`}>
      <p className="fraco">
        Um cadastro para cada portão instalado no local. O síndico vê esta lista, mas não cria nem altera: portão a
        mais no painel seria portão sem câmera nem controladora. Portão não se apaga — confira o nome antes de criar.
      </p>
      <p className="fraco">
        "Abre pelo laço": a central abre sozinha quando o carro chega (típico da saída) e o software só registra a
        passagem. Nos outros, o software lê a placa e só abre para quem está liberado.
      </p>
      <div className="linha">
        <Campo rotulo="Nome do portão" valor={nome} aoMudar={setNome} obrigatorio />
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
              setAviso({ texto: 'Portão cadastrado. O servidor local recebe no próximo pacote.', gravidade: 'OK' });
              setNome('');
              recarregar();
            } catch (e: unknown) {
              setAviso({ texto: e instanceof Error ? e.message : 'Falha ao cadastrar.', gravidade: 'GRAVE' });
            }
          }}
        >
          Cadastrar portão
        </Botao>
      </div>
      <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      <Aviso texto={erro} gravidade="GRAVE" />
      {dados != null && lista.length === 0 ? <Vazio>Nenhum portão cadastrado neste condomínio.</Vazio> : null}
      {lista.length > 0 ? (
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Sentido</th>
                <th scope="col">Comando</th>
                <th scope="col">Id (vai no portoes.json)</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((g) => (
                <tr key={g.id}>
                  <td>{g.nome}</td>
                  <td>{g.sentido === 'ENTRADA' ? 'entrada' : 'saída'}</td>
                  <td>{g.abrePeloLaco ? <Selo gravidade="INFORMACAO">abre pelo laço</Selo> : <Selo gravidade="OK">software comanda</Selo>}</td>
                  <td>
                    <code>{g.id}</code>
                  </td>
                  <td>
                    {g.ativo ? <Selo gravidade="OK">ativo</Selo> : <Selo gravidade="ATENCAO">desligado</Selo>}{' '}
                    {/*
                      Desligar, e não apagar: o histórico de passagens aponta
                      para o portão, e apagá-lo deixaria passagem órfã. Era a
                      lacuna que nome errado na implantação não tinha como sair.
                    */}
                    <Botao
                      aoClicar={async () => {
                        try {
                          await api.alterarPortao(condominioId, g.id, { ativo: !g.ativo });
                          setAviso({
                            texto: g.ativo
                              ? 'Portão desligado. Ele some das telas de operação e para de receber comando.'
                              : 'Portão religado.',
                            gravidade: 'OK',
                          });
                          recarregar();
                        } catch (e: unknown) {
                          setAviso({ texto: e instanceof Error ? e.message : 'Falha.', gravidade: 'GRAVE' });
                        }
                      }}
                    >
                      {g.ativo ? 'Desligar' : 'Religar'}
                    </Botao>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Cartao>
  );
}

// --- auditoria da plataforma ------------------------------------------------

export function AuditoriaDaPlataforma() {
  const { dados, erro } = useDados<Registro[]>(useCallback(() => api.auditoriaDaPlataforma(), []));
  return (
    <>
      <Aviso texto={erro} gravidade="GRAVE" />
      <Cartao titulo="Auditoria da plataforma">
        <p className="fraco">
          Tudo o que a plataforma fez, inclusive todo acesso de suporte aos dados de um condomínio. Não é possível
          alterar nem apagar estes registros.
        </p>
        <div className="rolar">
          <table>
            <thead>
              <tr>
                <th scope="col">Quando</th>
                <th scope="col">Ação</th>
                <th scope="col">Condomínio</th>
                <th scope="col">Entidade</th>
                <th scope="col">De onde</th>
              </tr>
            </thead>
            <tbody>
              {(dados ?? []).map((r) => (
                <tr key={r.id}>
                  <td>{dataEHora(r.criadoEm)}</td>
                  <td>{r.acao.toLowerCase().replace(/_/g, ' ')}</td>
                  <td className="fraco">{r.condominioId?.slice(0, 8) ?? '—'}</td>
                  <td className="fraco">
                    {r.entidade ?? '—'} {r.entidadeId?.slice(0, 8) ?? ''}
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
