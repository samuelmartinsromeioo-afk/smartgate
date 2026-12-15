/**
 * As telas do morador (§12.4).
 *
 * Duas regras guiam tudo aqui:
 *
 *  1. **O aplicativo nunca aciona o portão.** Nem existe botão para isso: o
 *    §12.4 é explícito, e toda abertura passa pela autorização e fica
 *    registrada. O que o morador faz é CADASTRAR (veículo, visitante) e
 *    ACOMPANHAR.
 *  2. **O morador só vê a própria unidade.** Isso é garantido pelo servidor
 *    (o perfil filtra por unidade em cada consulta); aqui não há nenhuma tela
 *    que peça dado de outra unidade.
 */
import { useCallback, useEffect, useState } from 'react';

import {
  type Aviso as AvisoDaCaixa,
  type MeuAcesso,
  type MeuCondominio,
  type MeuVeiculo,
  type MinhaLiberacao,
  type Preferencias,
  type UnidadeDoMorador,
  api,
} from './api.js';
import { type EstadoDoPush, desligar, estado, ligar, reagirATrocaDeInscricao, registrarTrabalhador } from './push.js';
import { Aviso, Botao, Campo, Cartao, Escolha, type Gravidade, Selo, Vazio, dataEHora, placaLegivel } from './comum.js';

export function useDados<T>(carregar: () => Promise<T>): { dados: T | null; erro: string | null; recarregar: () => void } {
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

export function nomeDaUnidade(u: UnidadeDoMorador): string {
  return [u.bloco, u.numero].filter((x) => x != null && x !== '').join(' ');
}

const SITUACAO_DO_VEICULO: Record<string, { texto: string; gravidade: Gravidade }> = {
  ATIVO: { texto: 'liberado', gravidade: 'OK' },
  PENDENTE: { texto: 'esperando aprovação', gravidade: 'ATENCAO' },
  INATIVO: { texto: 'inativo', gravidade: 'ATENCAO' },
  REMOVIDO: { texto: 'removido', gravidade: 'GRAVE' },
};

// --- início -----------------------------------------------------------------

export function Inicio({ condominio, unidade }: { condominio: MeuCondominio; unidade: UnidadeDoMorador | null }) {
  const veiculos = useDados<MeuVeiculo[]>(useCallback(() => api.veiculos(condominio.id), [condominio.id]));
  const liberacoes = useDados<MinhaLiberacao[]>(useCallback(() => api.liberacoes(condominio.id), [condominio.id]));
  const avisos = useDados<AvisoDaCaixa[]>(useCallback(() => api.avisos(), []));

  const pendentes = (veiculos.dados ?? []).filter((v) => v.situacao === 'PENDENTE');
  const naoLidos = (avisos.dados ?? []).filter((a) => a.lidaEm == null);

  return (
    <>
      <Cartao titulo={condominio.nome}>
        <p className="fraco">{unidade != null ? `Unidade ${nomeDaUnidade(unidade)}` : 'Sem unidade ativa'}</p>
        {unidade != null && unidade.situacao !== 'ATIVA' ? (
          <p>
            <Selo gravidade="ATENCAO">a sua unidade está inativa</Selo>
          </p>
        ) : null}
      </Cartao>

      {naoLidos.length > 0 ? (
        <Cartao titulo="Avisos novos" gravidade={naoLidos.some((a) => a.prioridade === 'ALTA') ? 'GRAVE' : 'INFORMACAO'}>
          {naoLidos.slice(0, 3).map((a) => (
            <p key={a.id}>
              <strong>{a.titulo}</strong>
              <br />
              <span className="fraco">{a.corpo}</span>
            </p>
          ))}
        </Cartao>
      ) : null}

      {pendentes.length > 0 ? (
        <Cartao titulo="Veículo esperando aprovação" gravidade="ATENCAO">
          <p>
            {pendentes.length === 1 ? 'Um veículo seu ainda' : `${pendentes.length} veículos seus ainda`} não foi aprovado pela
            administração. Até a aprovação, <strong>ele não abre o portão</strong>.
          </p>
        </Cartao>
      ) : null}

      <Cartao titulo="Meus veículos">
        {veiculos.dados == null ? (
          <p className="fraco">Carregando…</p>
        ) : veiculos.dados.length === 0 ? (
          <Vazio>Você ainda não cadastrou nenhum veículo.</Vazio>
        ) : (
          veiculos.dados.map((v) => {
            const s = SITUACAO_DO_VEICULO[v.situacao] ?? { texto: v.situacao, gravidade: 'ATENCAO' as Gravidade };
            return (
              <p key={v.id} className="cartao-de-item">
                <span>
                  <strong style={{ fontSize: '1.2rem', letterSpacing: '0.05em' }}>{placaLegivel(v.placa)}</strong>
                  <br />
                  <span className="fraco">{[v.marca, v.modelo, v.cor].filter((x) => x != null && x !== '').join(' · ')}</span>
                </span>
                <Selo gravidade={s.gravidade}>{s.texto}</Selo>
              </p>
            );
          })
        )}
      </Cartao>

      <Cartao titulo="Visitantes liberados agora">
        {liberacoes.dados == null ? (
          <p className="fraco">Carregando…</p>
        ) : liberacoes.dados.length === 0 ? (
          <Vazio>Nenhum visitante liberado.</Vazio>
        ) : (
          liberacoes.dados.map((l) => (
            <p key={l.id} className="cartao-de-item">
              <span>
                <strong>{placaLegivel(l.placa)}</strong>
                {l.nome != null && l.nome !== '' ? <span className="fraco"> · {l.nome}</span> : null}
                <br />
                <span className="fraco">até {dataEHora(l.ate)}</span>
              </span>
              {l.naPortaria === true ? <Selo gravidade="OK">na portaria</Selo> : <Selo gravidade="ATENCAO">indo para a portaria</Selo>}
            </p>
          ))
        )}
      </Cartao>
    </>
  );
}

// --- veículos ---------------------------------------------------------------

export function Veiculos({ condominio, unidade }: { condominio: MeuCondominio; unidade: UnidadeDoMorador | null }) {
  const { dados, erro, recarregar } = useDados<MeuVeiculo[]>(useCallback(() => api.veiculos(condominio.id), [condominio.id]));
  const [placa, setPlaca] = useState('');
  const [cor, setCor] = useState('');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [categoria, setCategoria] = useState('CARRO');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const limpa = placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const pronto = limpa.length === 7 && cor.trim() !== '' && unidade != null;

  return (
    <>
      <Cartao titulo="Cadastrar um veículo">
        <p className="fraco">
          O veículo só abre o portão depois de aprovado pela administração. Você recebe um aviso quando isso acontecer.
        </p>
        <Campo
          rotulo="Placa"
          valor={placa}
          aoMudar={(v) => setPlaca(v.toUpperCase())}
          obrigatorio
          dica={limpa.length === 0 ? 'Como está na placa, com ou sem hífen.' : limpa.length === 7 ? placaLegivel(limpa) : `${limpa.length} de 7`}
        />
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
          ]}
        />
        <div className="acoes">
          <Botao
            className="confirmar"
            desabilitado={!pronto}
            aoClicar={async () => {
              if (unidade == null) return;
              try {
                const v = await api.criarVeiculo(condominio.id, {
                  unidadeId: unidade.id,
                  placa: limpa,
                  cor: cor.trim(),
                  categoria,
                  ...(marca.trim() !== '' ? { marca: marca.trim() } : {}),
                  ...(modelo.trim() !== '' ? { modelo: modelo.trim() } : {}),
                });
                setAviso({
                  texto:
                    v.situacao === 'ATIVO'
                      ? 'Veículo cadastrado e já liberado.'
                      : 'Veículo enviado. A administração precisa aprovar antes de ele abrir o portão.',
                  gravidade: v.situacao === 'ATIVO' ? 'OK' : 'ATENCAO',
                });
                setPlaca('');
                setCor('');
                setMarca('');
                setModelo('');
                recarregar();
              } catch (e: unknown) {
                setAviso({ texto: e instanceof Error ? e.message : 'Falha ao cadastrar.', gravidade: 'GRAVE' });
              }
            }}
          >
            Enviar para aprovação
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      {(dados ?? []).map((v) => {
        const s = SITUACAO_DO_VEICULO[v.situacao] ?? { texto: v.situacao, gravidade: 'ATENCAO' as Gravidade };
        const bloqueado = v.bloqueioPermanente || (v.bloqueadoAte != null && new Date(v.bloqueadoAte) > new Date());
        return (
          <Cartao key={v.id} titulo={placaLegivel(v.placa)} gravidade={bloqueado ? 'GRAVE' : undefined}>
            <p className="fraco">{[v.marca, v.modelo, v.cor, v.categoria].filter((x) => x != null && x !== '').join(' · ')}</p>
            <p>
              <Selo gravidade={s.gravidade}>{s.texto}</Selo>
              {bloqueado ? (
                <>
                  {' '}
                  <Selo gravidade="GRAVE">bloqueado pela administração</Selo>
                </>
              ) : null}
            </p>
            <div className="chave">
              <Botao
                aoClicar={async () => {
                  if (v.avisarMe === true) await api.tirarAviso(condominio.id, v.id);
                  else await api.pedirAviso(condominio.id, v.id);
                  recarregar();
                }}
              >
                {v.avisarMe === true ? 'Parar de me avisar' : 'Avisar quando este carro passar'}
              </Botao>
              {v.avisarMe === true ? <Selo gravidade="OK">avisos ligados</Selo> : null}
            </div>
          </Cartao>
        );
      })}
    </>
  );
}

// --- visitantes -------------------------------------------------------------

const PRAZOS: readonly { readonly valor: string; readonly texto: string; readonly dias: number }[] = [
  { valor: '1d', texto: '1 dia', dias: 1 },
  { valor: '2d', texto: '2 dias', dias: 2 },
  { valor: '10d', texto: '10 dias', dias: 10 },
  { valor: '1m', texto: '1 mês', dias: 30 },
];

export function Visitantes({ condominio, unidade }: { condominio: MeuCondominio; unidade: UnidadeDoMorador | null }) {
  const { dados, erro, recarregar } = useDados<MinhaLiberacao[]>(useCallback(() => api.liberacoes(condominio.id, 'recentes'), [condominio.id]));
  const config = useDados<Record<string, unknown>>(useCallback(() => api.configuracao(condominio.id), [condominio.id]));
  const [placa, setPlaca] = useState('');
  const [nome, setNome] = useState('');
  const [cor, setCor] = useState('');
  const [marca, setMarca] = useState('');
  const [prazo, setPrazo] = useState<string>('1d');
  const [ate, setAte] = useState('');
  const [avisarMorador, setAvisarMorador] = useState('sim');
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);

  const limpa = placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const maximoDeDias = typeof config.dados?.prazoMaximoDeVisitanteDias === 'number' ? config.dados.prazoMaximoDeVisitanteDias : 30;
  const permitidos = config.dados?.visitantesPermitidos !== false;
  const prazosPossiveis = PRAZOS.filter((p) => p.dias <= maximoDeDias);
  const pronto = limpa.length === 7 && cor.trim() !== '' && unidade != null && (prazo !== 'personalizado' || ate !== '');

  return (
    <>
      {!permitidos ? (
        <Cartao titulo="Visitante de carro" gravidade="ATENCAO">
          <p>O seu condomínio não está aceitando visitante de carro agora. Fale com a administração.</p>
        </Cartao>
      ) : null}

      <Cartao titulo="Liberar um visitante">
        <p className="fraco">
          A portaria é avisada na hora. A liberação vence sozinha, mesmo se a internet do condomínio cair. O visitante
          também passa pela conferência de cor e tipo do veículo.
        </p>
        <Campo
          rotulo="Placa do visitante"
          valor={placa}
          aoMudar={(v) => setPlaca(v.toUpperCase())}
          obrigatorio
          dica={limpa.length === 7 ? placaLegivel(limpa) : `${limpa.length} de 7`}
        />
        <Campo rotulo="Cor do carro" valor={cor} aoMudar={setCor} obrigatorio />
        <Campo rotulo="Nome do visitante" valor={nome} aoMudar={setNome} dica="Opcional. Ajuda a portaria a receber." />
        <Campo rotulo="Marca ou modelo" valor={marca} aoMudar={setMarca} dica="Opcional." />

        <p className="fraco">Por quanto tempo (o seu condomínio permite até {maximoDeDias} dias):</p>
        <div className="prazos">
          {prazosPossiveis.map((p) => (
            <button key={p.valor} type="button" aria-pressed={prazo === p.valor} onClick={() => setPrazo(p.valor)}>
              {p.texto}
            </button>
          ))}
          <button type="button" aria-pressed={prazo === 'personalizado'} onClick={() => setPrazo('personalizado')}>
            Escolher data
          </button>
        </div>
        {prazo === 'personalizado' ? <Campo rotulo="Até quando" valor={ate} aoMudar={setAte} tipo="datetime-local" /> : null}

        <Escolha
          rotulo="Me avisar quando ele entrar e sair"
          valor={avisarMorador}
          aoMudar={setAvisarMorador}
          opcoes={[
            { valor: 'sim', texto: 'Sim' },
            { valor: 'nao', texto: 'Não' },
          ]}
        />

        <div className="acoes">
          <Botao
            className="confirmar"
            desabilitado={!pronto || !permitidos}
            aoClicar={async () => {
              if (unidade == null) return;
              try {
                const l = await api.liberar(condominio.id, {
                  unidadeId: unidade.id,
                  placa: limpa,
                  cor: cor.trim(),
                  ...(nome.trim() !== '' ? { nome: nome.trim() } : {}),
                  ...(marca.trim() !== '' ? { marca: marca.trim() } : {}),
                  ...(prazo === 'personalizado' ? { ate: new Date(ate).toISOString() } : { duracao: prazo }),
                  avisarMorador: avisarMorador === 'sim',
                });
                setAviso({ texto: `Liberado até ${dataEHora(l.ate)}. A portaria já está sabendo.`, gravidade: 'OK' });
                setPlaca('');
                setCor('');
                setNome('');
                setMarca('');
                recarregar();
              } catch (e: unknown) {
                setAviso({ texto: e instanceof Error ? e.message : 'Falha ao liberar.', gravidade: 'GRAVE' });
              }
            }}
          >
            Liberar visitante
          </Botao>
        </div>
        <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      {dados != null && dados.length === 0 ? <Vazio>Você não liberou ninguém nos últimos 30 dias.</Vazio> : null}
      {(dados ?? []).map((l) => {
        const vencida = new Date(l.ate) <= new Date();
        const cancelada = l.canceladaEm != null;
        return (
          <Cartao key={l.id} titulo={placaLegivel(l.placa)} gravidade={cancelada || vencida ? undefined : 'OK'}>
            <p className="fraco">
              {[l.nome, l.cor].filter((x) => x != null && x !== '').join(' · ')}
              <br />
              de {dataEHora(l.de)} até {dataEHora(l.ate)}
            </p>
            <p>
              {cancelada ? (
                <Selo gravidade="ATENCAO">cancelada</Selo>
              ) : vencida ? (
                <Selo gravidade="INFORMACAO">vencida</Selo>
              ) : l.naPortaria === true ? (
                <Selo gravidade="OK">na portaria</Selo>
              ) : (
                <Selo gravidade="ATENCAO">indo para a portaria</Selo>
              )}
            </p>
            {!cancelada && !vencida ? (
              <div className="acoes">
                <Botao
                  aoClicar={async () => {
                    // Encurtar para agora é o que o §12.4 chama de "encurtar":
                    // o visitante já foi embora e a liberação não precisa ficar.
                    await api.encurtarLiberacao(condominio.id, l.id, new Date(Date.now() + 60_000).toISOString());
                    recarregar();
                  }}
                >
                  Encerrar agora
                </Botao>
                <Botao
                  className="negar"
                  aoClicar={async () => {
                    await api.cancelarLiberacao(condominio.id, l.id);
                    recarregar();
                  }}
                >
                  Cancelar
                </Botao>
              </div>
            ) : null}
          </Cartao>
        );
      })}
    </>
  );
}

// --- histórico --------------------------------------------------------------

const RESULTADO: Record<string, { texto: string; gravidade: Gravidade }> = {
  ABRIR: { texto: 'entrou', gravidade: 'OK' },
  REGISTRAR: { texto: 'saiu', gravidade: 'INFORMACAO' },
  CONSULTAR_PORTARIA: { texto: 'passou pela portaria', gravidade: 'ATENCAO' },
  NEGAR: { texto: 'não entrou', gravidade: 'GRAVE' },
};

export function Historico({ condominio, unidade }: { condominio: MeuCondominio; unidade: UnidadeDoMorador | null }) {
  const { dados, erro } = useDados<MeuAcesso[]>(useCallback(() => api.acessos(condominio.id, unidade?.id), [condominio.id, unidade?.id]));
  return (
    <>
      <Cartao titulo="Entradas e saídas da minha unidade">
        <p className="fraco">Só a sua unidade aparece aqui.</p>
      </Cartao>
      <Aviso texto={erro} gravidade="GRAVE" />
      {dados != null && dados.length === 0 ? <Vazio>Nada registrado ainda.</Vazio> : null}
      {(dados ?? []).map((a) => {
        const r = RESULTADO[a.acao] ?? { texto: a.acao, gravidade: 'INFORMACAO' as Gravidade };
        return (
          <Cartao key={a.id}>
            <p className="cartao-de-item">
              <span>
                <strong>{placaLegivel(a.placa)}</strong>
                <br />
                <span className="fraco">{dataEHora(a.ocorridoEm)}</span>
              </span>
              <Selo gravidade={r.gravidade}>{r.texto}</Selo>
            </p>
            {a.motivos.length > 0 && a.acao !== 'ABRIR' ? <p className="fraco">{a.motivos.map((m) => m.mensagem).join(' ')}</p> : null}
          </Cartao>
        );
      })}
    </>
  );
}

// --- avisos e conta ---------------------------------------------------------

const NOMES_DOS_AVISOS: Record<string, string> = {
  VEICULO_PASSOU: 'Quando um carro da minha unidade entrar ou sair',
  VISITANTE_PASSOU: 'Quando um visitante meu entrar ou sair',
  VISITANTE_POR_VENCER: 'Quando a liberação de um visitante estiver acabando',
  VEICULO_APROVADO: 'Quando um veículo meu for aprovado ou bloqueado',
  OPERACAO_MANUAL: 'Quando a portaria abrir o portão manualmente',
};

/**
 * Por que o aviso no aparelho tem um cartão só para ele: ligar depende de três
 * coisas fora do nosso controle (origem segura, trabalhador de serviço,
 * permissão do navegador) e cada uma falha de um jeito diferente. Um botão que
 * às vezes não faz nada e não explica o porquê é pior do que não ter botão —
 * então cada estado tem a sua frase.
 */
function AvisoNoAparelho() {
  const [estadoDoPush, setEstadoDoPush] = useState<EstadoDoPush | null>(null);
  const [mexendo, setMexendo] = useState(false);

  const atualizar = useCallback(() => {
    void estado().then(setEstadoDoPush);
  }, []);
  useEffect(() => {
    void registrarTrabalhador().then(atualizar);
    reagirATrocaDeInscricao(() => void ligar().then(setEstadoDoPush));
  }, [atualizar]);

  if (estadoDoPush == null) return null;

  const frases: Record<EstadoDoPush, string> = {
    LIGADO: 'Este aparelho recebe aviso mesmo com o aplicativo fechado.',
    DESLIGADO: 'Ligue para receber aviso neste aparelho mesmo com o aplicativo fechado.',
    NEGADO:
      'Você bloqueou as notificações deste site no navegador. Para voltar a receber, libere nas configurações do navegador e volte aqui.',
    SEM_CHAVE: 'O aviso no aparelho ainda não foi configurado pela administração. Os avisos continuam aparecendo aqui na lista.',
    INDISPONIVEL:
      'Este navegador não entrega aviso no aparelho por uma conexão sem HTTPS. Os avisos continuam aparecendo aqui na lista.',
  };

  return (
    <Cartao titulo="Aviso neste aparelho">
      <p className="fraco">{frases[estadoDoPush]}</p>
      {estadoDoPush === 'LIGADO' || estadoDoPush === 'DESLIGADO' ? (
        <Botao
          desabilitado={mexendo}
          aoClicar={async () => {
            setMexendo(true);
            try {
              setEstadoDoPush(estadoDoPush === 'LIGADO' ? await desligar() : await ligar());
            } finally {
              setMexendo(false);
            }
          }}
        >
          {estadoDoPush === 'LIGADO' ? 'Desligar neste aparelho' : 'Ligar neste aparelho'}
        </Botao>
      ) : null}
    </Cartao>
  );
}

export function Avisos() {
  const { dados, erro, recarregar } = useDados<AvisoDaCaixa[]>(useCallback(() => api.avisos(), []));
  const preferencias = useDados<Preferencias>(useCallback(() => api.preferencias(), []));
  const [mudando, setMudando] = useState(false);

  return (
    <>
      <AvisoNoAparelho />

      <Cartao titulo="O que eu quero receber">
        <p className="fraco">
          Avisos de emergência, de possível placa clonada e de falha de equipamento não aparecem aqui: eles sempre
          chegam.
        </p>
        {preferencias.dados == null ? (
          <p className="fraco">Carregando…</p>
        ) : (
          Object.entries(preferencias.dados).map(([tipo, ligado]) => (
            <div key={tipo} className="chave" style={{ margin: '0.5rem 0' }}>
              <Botao
                desabilitado={mudando}
                aoClicar={async () => {
                  setMudando(true);
                  try {
                    await api.salvarPreferencias({ [tipo]: !ligado });
                    preferencias.recarregar();
                  } finally {
                    setMudando(false);
                  }
                }}
              >
                {ligado ? 'Desligar' : 'Ligar'}
              </Botao>
              <span>
                {NOMES_DOS_AVISOS[tipo] ?? tipo} {ligado ? <Selo gravidade="OK">ligado</Selo> : <Selo gravidade="ATENCAO">desligado</Selo>}
              </span>
            </div>
          ))
        )}
      </Cartao>

      <Aviso texto={erro} gravidade="GRAVE" />
      {dados != null && dados.length === 0 ? <Vazio>Nenhum aviso ainda.</Vazio> : null}
      {(dados ?? []).map((a) => (
        <Cartao key={a.id} gravidade={a.prioridade === 'ALTA' ? 'GRAVE' : a.lidaEm == null ? 'INFORMACAO' : undefined}>
          <p>
            <strong>{a.titulo}</strong>
            <br />
            {a.corpo}
            <br />
            <span className="fraco">{dataEHora(a.criadaEm)}</span>
          </p>
          {a.lidaEm == null ? (
            <div className="acoes">
              <Botao
                aoClicar={async () => {
                  await api.marcarLido(a.id);
                  recarregar();
                }}
              >
                Marcar como lido
              </Botao>
            </div>
          ) : null}
        </Cartao>
      ))}
    </>
  );
}

/**
 * Emergência (§13). É o botão mais sério do aplicativo, então ele:
 *  - diz exatamente o que vai acontecer ANTES de ser apertado;
 *  - exige uma confirmação, para não disparar no bolso;
 *  - mostra a janela aberta e deixa encerrar.
 *
 * Ele NÃO abre o portão. Ele abre uma janela em que a próxima viatura é
 * reconhecida como emergência; o portão ainda confere o resto.
 */
export function Emergencia({ condominio, unidade }: { condominio: MeuCondominio; unidade: UnidadeDoMorador | null }) {
  const { dados, erro, recarregar } = useDados(useCallback(() => api.emergencias(condominio.id), [condominio.id]));
  const [tipo, setTipo] = useState('SAUDE');
  const [confirmando, setConfirmando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; gravidade: Gravidade } | null>(null);
  const abertas = (dados ?? []).filter((e) => e.encerradaEm == null && new Date(e.ate) > new Date());

  return (
    <>
      {abertas.length > 0 ? (
        <Cartao titulo="Emergência acionada" gravidade="GRAVE">
          <p>
            A portaria e o síndico foram avisados. Até {dataEHora(abertas[0]?.ate ?? null)}, uma viatura de emergência é
            reconhecida na entrada.
          </p>
          <div className="acoes">
            <Botao
              aoClicar={async () => {
                await api.encerrarEmergencia(condominio.id, abertas[0]?.id ?? '');
                recarregar();
              }}
            >
              Encerrar: já foi atendido
            </Botao>
          </div>
        </Cartao>
      ) : (
        <Cartao titulo="Chamei uma emergência" gravidade="ATENCAO">
          <p>
            Use quando você chamou SAMU, bombeiros ou polícia. O que acontece: a portaria e o síndico são avisados na
            hora, e a viatura é reconhecida na entrada por alguns minutos.
          </p>
          <p className="fraco">Isto não abre o portão agora, e não substitui ligar para o 192, 193 ou 190.</p>
          <Escolha
            rotulo="Quem você chamou"
            valor={tipo}
            aoMudar={setTipo}
            opcoes={[
              { valor: 'SAUDE', texto: 'SAMU / ambulância' },
              { valor: 'INCENDIO', texto: 'Bombeiros' },
              { valor: 'POLICIA', texto: 'Polícia' },
              { valor: 'GERAL', texto: 'Outro' },
            ]}
          />
          <div className="acoes emergencia">
            {confirmando ? (
              <>
                <Botao
                  className="negar"
                  aoClicar={async () => {
                    if (unidade == null) return;
                    try {
                      const e = await api.acionarEmergencia(condominio.id, { unidadeId: unidade.id, tipo });
                      setAviso({ texto: `Acionado. Vale até ${dataEHora(e.ate)}.`, gravidade: 'GRAVE' });
                      setConfirmando(false);
                      recarregar();
                    } catch (err: unknown) {
                      setAviso({ texto: err instanceof Error ? err.message : 'Falha ao acionar.', gravidade: 'GRAVE' });
                    }
                  }}
                >
                  Confirmar: eu chamei
                </Botao>
                <Botao aoClicar={() => setConfirmando(false)}>Não era isso</Botao>
              </>
            ) : (
              <Botao className="negar" desabilitado={unidade == null} aoClicar={() => setConfirmando(true)}>
                Chamei uma emergência
              </Botao>
            )}
          </div>
          <Aviso texto={aviso?.texto ?? null} gravidade={aviso?.gravidade} />
        </Cartao>
      )}
      <Aviso texto={erro} gravidade="GRAVE" />
    </>
  );
}
