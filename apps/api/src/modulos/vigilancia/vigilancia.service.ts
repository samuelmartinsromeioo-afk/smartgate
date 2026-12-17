import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';
import { notificar } from '../condominio/notificacoes.js';

/**
 * Detecção e alerta (§14).
 *
 * O §14 lista o que precisa ser percebido; esta varredura é quem percebe. Ela
 * lê o que o sistema já grava — auditoria, eventos de acesso, liberações — e
 * transforma PADRÃO em alerta. Não inventa coleta nova: se um sinal não estava
 * sendo gravado, o lugar de consertar isso é onde o fato acontece, não aqui.
 *
 * **Três decisões que valem mais que o código:**
 *
 * 1. **Alerta não bloqueia.** O §14 termina com "avalie o impacto antes de
 *    aplicar bloqueios gerais", e num sistema de portão isso é literal: um
 *    bloqueio automático errado tranca moradores do lado de fora às 23h. Então
 *    a vigilância AVISA quem decide — síndico, administração, plataforma — e
 *    para por aí. As únicas travas automáticas do sistema continuam sendo as
 *    que existem por conta própria (bloqueio de conta por erro de senha, limite
 *    por IP), e nenhuma delas toca no portão.
 *
 * 2. **Cada alerta sai uma vez por janela.** O dedutor usa a própria auditoria
 *    como memória (`ALERTA_*` com data), em vez de uma tabela nova. Alerta que
 *    se repete a cada cinco minutos é alerta que a pessoa aprende a ignorar —
 *    e aí o próximo, o de verdade, também passa batido.
 *
 * 3. **Nenhum alerta carrega placa.** Pelo mesmo motivo de sempre (§15): o
 *    texto do aviso é gravado em claro e pode ir para uma tela bloqueada. O
 *    alerta diz quantas e onde; quem precisa da placa abre o histórico.
 */

/** De quanto em quanto tempo a varredura roda. */
const INTERVALO_MS = 300_000;
/** Janela observada em cada passada. */
const JANELA_MIN = 60;
/** Cada alerta sai no máximo uma vez a cada tanto, por assunto. */
const SILENCIO_MIN = 180;

/** Limiares. Acima disso vira alerta; abaixo é rotina de condomínio. */
export const LIMIARES = {
  /** Aberturas negadas no mesmo condomínio dentro da janela. */
  aberturasNegadas: 10,
  /** Leituras de placa bloqueada no mesmo condomínio. */
  placaBloqueada: 1,
  /** Papéis concedidos pelo mesmo autor na janela. */
  papeisConcedidos: 5,
  /** Falhas de login da mesma conta na janela (o bloqueio por conta é de 5). */
  falhasDeLogin: 10,
  /** Tentativas de entrar em condomínio alheio, pela mesma pessoa. */
  travessias: 3,
  /** Liberações de visitante criadas pela mesma unidade na janela. */
  visitantesPorUnidade: 10,
  /** Pedidos de cadastro no mesmo condomínio na janela. */
  pedidosDeCadastro: 15,
  /** Códigos de condomínio errados tentados pela mesma pessoa na janela. */
  codigosErrados: 5,
} as const;

export interface Achado {
  readonly tipo: string;
  readonly condominioId: string | null;
  /** O que diferencia um alerta do outro para efeito de silêncio. */
  readonly assunto: string;
  readonly titulo: string;
  readonly corpo: string;
}

@Injectable()
export class VigilanciaService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Vigilancia');
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;
  /**
   * Última vez que cada par pessoa+condomínio teve travessia registrada.
   *
   * Em memória de propósito: gravar uma linha de auditoria a cada 403 deixaria
   * um atacante autenticado encher a tabela de auditoria só repetindo o pedido.
   * Um registro por minuto por par basta para a varredura enxergar o padrão.
   */
  private readonly ultimaTravessia = new Map<string, number>();
  /** Mesma ideia da travessia, para quem erra o código do condomínio. */
  private readonly ultimoCodigoErrado = new Map<string, number>();

  constructor(private readonly banco: BancoService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      if (this.rodando) return;
      this.rodando = true;
      void this.varrer().finally(() => (this.rodando = false));
    }, INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Registra que alguém tentou entrar num condomínio onde não tem papel.
   *
   * Chamado de fora da transação do pedido de propósito: a transação é
   * desfeita quando o 403 sobe, e um registro dentro dela sumiria junto.
   */
  async registrarTravessia(usuarioId: string, condominioId: string, ip: string | null): Promise<void> {
    const chave = `${usuarioId}:${condominioId}`;
    const agora = Date.now();
    const ultima = this.ultimaTravessia.get(chave) ?? 0;
    if (agora - ultima < 60_000) return;
    this.ultimaTravessia.set(chave, agora);
    if (this.ultimaTravessia.size > 10_000) {
      for (const [k, v] of this.ultimaTravessia) if (agora - v > 3_600_000) this.ultimaTravessia.delete(k);
    }
    try {
      await this.banco.comPlataforma('registrar tentativa de acesso a outro condomínio', (tx) =>
        auditar(tx, {
          acao: 'ACESSO_A_OUTRO_CONDOMINIO_NEGADO',
          condominioId,
          autorId: usuarioId,
          entidade: 'condominio',
          entidadeId: condominioId,
          ip,
        }),
      );
    } catch (e: unknown) {
      // Falhar aqui não pode mudar a resposta do pedido, que já é 403.
      this.log.error(`não consegui registrar a travessia: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Registra que alguém tentou um código de condomínio que não existe.
   *
   * O código tem 31^8 combinações, então varrer por força bruta é inviável — mas
   * quem tenta mesmo assim é alguém procurando quais condomínios existem, que é
   * a "enumeração de condomínio" do §14. Fora da transação, pelo mesmo motivo da
   * travessia: o 404 desfaz a transação e levaria o registro junto.
   */
  async registrarCodigoErrado(usuarioId: string, ip: string | null): Promise<void> {
    const agora = Date.now();
    const ultima = this.ultimoCodigoErrado.get(usuarioId) ?? 0;
    if (agora - ultima < 60_000) return;
    this.ultimoCodigoErrado.set(usuarioId, agora);
    if (this.ultimoCodigoErrado.size > 10_000) {
      for (const [k, v] of this.ultimoCodigoErrado) if (agora - v > 3_600_000) this.ultimoCodigoErrado.delete(k);
    }
    try {
      await this.banco.comPlataforma('registrar código de condomínio errado', (tx) =>
        auditar(tx, { acao: 'CODIGO_DE_CONDOMINIO_ERRADO', autorId: usuarioId, ip }),
      );
    } catch (e: unknown) {
      this.log.error(`não consegui registrar o código errado: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Roda a varredura agora. Devolve os alertas que saíram. */
  async varrer(agora = new Date()): Promise<readonly Achado[]> {
    try {
      const desde = new Date(agora.getTime() - JANELA_MIN * 60_000);

      // CADA SINAL É ISOLADO. Antes, os sinais eram montados numa lista só, e um
      // deles falhando derrubava a varredura inteira pelo `catch` lá embaixo —
      // ou seja, UM erro de SQL num sinal novo apagava TODOS os alertas de
      // segurança, calado, menos uma linha de log. Foi o que aconteceu: um
      // `autor_id` onde a coluna é `actor_id`.
      //
      // Agora um sinal quebrado perde só a si mesmo, e grita dizendo qual é.
      const sinais: readonly [string, () => Promise<Achado[]>][] = [
        ['aberturas negadas', () => this.aberturasNegadas(desde)],
        ['placas bloqueadas', () => this.placasBloqueadas(desde)],
        ['permissões em lote', () => this.permissoesEmLote(desde)],
        ['força bruta de login', () => this.forcaBrutaDeLogin(desde)],
        ['travessias entre condomínios', () => this.travessiasEntreCondominios(desde)],
        ['visitantes demais', () => this.visitantesDemais(desde)],
        ['relógio suspeito', () => this.relogioSuspeito(desde)],
        ['pedidos de cadastro demais', () => this.pedidosDemais(desde)],
        ['códigos de condomínio errados', () => this.codigosErradosDemais(desde)],
      ];

      const achados: Achado[] = [];
      for (const [nome, rodar] of sinais) {
        try {
          achados.push(...(await rodar()));
        } catch (e: unknown) {
          this.log.error(`o sinal "${nome}" falhou e foi ignorado nesta varredura: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      const saiu: Achado[] = [];
      for (const a of achados) if (await this.emitir(a, agora)) saiu.push(a);
      if (saiu.length > 0) this.log.warn(`${saiu.length} alerta(s) de segurança`);
      return saiu;
    } catch (e: unknown) {
      // Uma varredura que falha não derruba a API: ela tenta de novo em 5 min.
      this.log.error(`falha na varredura: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  /**
   * Publica o alerta, se ele não saiu há pouco.
   *
   * Vai para a auditoria (sempre) e para a caixa de quem decide: a gestão do
   * condomínio quando o alerta é de um condomínio, e o superadministrador
   * quando é da plataforma. Prioridade ALTA, que ninguém pode desligar.
   */
  private async emitir(a: Achado, agora: Date): Promise<boolean> {
    const acao = `ALERTA_${a.tipo}`;
    return this.banco.comPlataforma('emitir alerta de segurança', async (tx) => {
      const recente = await tx.registroDeAuditoria.findFirst({
        where: { acao, entidadeId: a.assunto, criadoEm: { gte: new Date(agora.getTime() - SILENCIO_MIN * 60_000) } },
        select: { id: true },
      });
      if (recente != null) return false;

      await auditar(tx, {
        acao,
        condominioId: a.condominioId,
        entidade: 'alerta',
        entidadeId: a.assunto,
        depois: { titulo: a.titulo, corpo: a.corpo },
      });
      if (a.condominioId != null) {
        await notificar(tx, {
          condominioId: a.condominioId,
          papeis: ['SINDICO', 'ADMIN_CONDOMINIO'],
          prioridade: 'ALTA',
          tipo: `SEGURANCA_${a.tipo}`,
          titulo: a.titulo,
          corpo: a.corpo,
        });
      }
      return true;
    });
  }

  // --- os sinais -------------------------------------------------------------

  /** "Tentativas de abertura não autorizadas" (§14). */
  private async aberturasNegadas(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar aberturas negadas', (tx) =>
      tx.$queryRaw<{ condominium_id: string; quantas: bigint }[]>`
        SELECT condominium_id, COUNT(*) AS quantas
        FROM access_events
        WHERE ocorrido_em >= ${desde} AND acao = 'NEGAR'
        GROUP BY condominium_id
        HAVING COUNT(*) >= ${LIMIARES.aberturasNegadas}`,
    );
    return linhas.map((l) => ({
      tipo: 'ABERTURAS_NEGADAS',
      condominioId: l.condominium_id,
      assunto: `aberturas:${l.condominium_id}`,
      titulo: 'Muitas tentativas de entrada recusadas',
      corpo: `${Number(l.quantas)} tentativas foram recusadas no portão na última hora. Vale olhar o histórico: pode ser um cadastro vencido, uma câmera suja ou alguém testando o portão.`,
    }));
  }

  /** "Uso de placa bloqueada" (§14). */
  private async placasBloqueadas(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar leituras de placa bloqueada', (tx) =>
      tx.$queryRaw<{ condominium_id: string; quantas: bigint }[]>`
        SELECT condominium_id, COUNT(*) AS quantas
        FROM access_events
        WHERE ocorrido_em >= ${desde}
          AND motivos @> '[{"codigo": "VEICULO_BLOQUEADO"}]'::jsonb
        GROUP BY condominium_id
        HAVING COUNT(*) >= ${LIMIARES.placaBloqueada}`,
    );
    return linhas.map((l) => ({
      tipo: 'PLACA_BLOQUEADA_NO_PORTAO',
      condominioId: l.condominium_id,
      assunto: `bloqueada:${l.condominium_id}`,
      titulo: 'Veículo bloqueado apareceu no portão',
      corpo: `Um veículo que está bloqueado foi lido ${Number(l.quantas)} vez(es) na última hora. O portão não abriu. Veja no histórico qual é e decida o que fazer.`,
    }));
  }

  /** "Alterações suspeitas de permissão" (§14). */
  private async permissoesEmLote(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar concessões de papel', (tx) =>
      tx.$queryRaw<{ actor_id: string; condominium_id: string | null; quantas: bigint }[]>`
        SELECT actor_id, condominium_id, COUNT(*) AS quantas
        FROM audit_logs
        WHERE criado_em >= ${desde} AND acao = 'PAPEL_CONCEDIDO' AND actor_id IS NOT NULL
        GROUP BY actor_id, condominium_id
        HAVING COUNT(*) >= ${LIMIARES.papeisConcedidos}`,
    );
    return linhas.map((l) => ({
      tipo: 'PERMISSOES_EM_LOTE',
      condominioId: l.condominium_id,
      assunto: `papeis:${l.actor_id}:${l.condominium_id ?? 'plataforma'}`,
      titulo: 'Muitas permissões concedidas de uma vez',
      corpo: `A mesma pessoa concedeu ${Number(l.quantas)} papéis na última hora. Se isso não foi uma carga de cadastro combinada, confira a auditoria: é assim que uma conta tomada se espalha.`,
    }));
  }

  /** "Logins repetidos" (§14). */
  private async forcaBrutaDeLogin(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar falhas de login', (tx) =>
      tx.$queryRaw<{ actor_id: string; quantas: bigint }[]>`
        SELECT actor_id, COUNT(*) AS quantas
        FROM audit_logs
        WHERE criado_em >= ${desde}
          AND acao IN ('LOGIN_SENHA_INCORRETA', 'LOGIN_MFA_INCORRETO', 'LOGIN_BLOQUEADO')
          AND actor_id IS NOT NULL
        GROUP BY actor_id
        HAVING COUNT(*) >= ${LIMIARES.falhasDeLogin}`,
    );
    // Sem condomínio: é alerta da PLATAFORMA. A conta pode ter papel em vários,
    // e avisar o síndico de que "alguém errou a senha" expõe a conta da pessoa
    // a quem não tem nada com isso.
    return linhas.map((l) => ({
      tipo: 'FORCA_BRUTA_DE_LOGIN',
      condominioId: null,
      assunto: `login:${l.actor_id}`,
      titulo: 'Muitas tentativas de login malsucedidas',
      corpo: `A mesma conta acumulou ${Number(l.quantas)} tentativas erradas na última hora. A conta trava sozinha a cada 5 erros; este alerta é para o caso de ser ataque, e não esquecimento.`,
    }));
  }

  /** "Tentativas de acesso a outro condomínio" (§14). */
  private async travessiasEntreCondominios(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar travessias entre condomínios', (tx) =>
      tx.$queryRaw<{ actor_id: string; quantas: bigint }[]>`
        SELECT actor_id, COUNT(*) AS quantas
        FROM audit_logs
        WHERE criado_em >= ${desde} AND acao = 'ACESSO_A_OUTRO_CONDOMINIO_NEGADO' AND actor_id IS NOT NULL
        GROUP BY actor_id
        HAVING COUNT(*) >= ${LIMIARES.travessias}`,
    );
    return linhas.map((l) => ({
      tipo: 'TRAVESSIA_ENTRE_CONDOMINIOS',
      condominioId: null,
      assunto: `travessia:${l.actor_id}`,
      titulo: 'Alguém tentou abrir um condomínio que não é dele',
      corpo: `A mesma conta bateu ${Number(l.quantas)} vezes em condomínio onde não tem papel. Nenhum dado saiu (o banco não devolve linha de outro condomínio), mas isso não costuma acontecer por engano.`,
    }));
  }

  /** "Volume anormal de visitantes por unidade" (§14). */
  private async visitantesDemais(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar liberações por unidade', (tx) =>
      tx.$queryRaw<{ condominium_id: string; unit_id: string; quantas: bigint }[]>`
        SELECT condominium_id, unit_id, COUNT(*) AS quantas
        FROM visitor_authorizations
        WHERE criado_em >= ${desde}
        GROUP BY condominium_id, unit_id
        HAVING COUNT(*) >= ${LIMIARES.visitantesPorUnidade}`,
    );
    return linhas.map((l) => ({
      tipo: 'VISITANTES_DEMAIS',
      condominioId: l.condominium_id,
      assunto: `visitantes:${l.unit_id}`,
      titulo: 'Uma unidade liberou muitos visitantes de uma vez',
      corpo: `Uma unidade criou ${Number(l.quantas)} liberações de visitante na última hora. Pode ser mudança ou festa — ou uma conta de morador sendo usada por outra pessoa.`,
    }));
  }

  /**
   * Muitos pedidos de cadastro no mesmo condomínio.
   *
   * Pode ser prédio novo entregando as chaves — e por isso **avisa e não
   * bloqueia**, como todo sinal daqui. Também pode ser o código tendo vazado
   * para fora do condomínio, e aí o síndico gira o código.
   */
  private async pedidosDemais(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar pedidos de cadastro', (tx) =>
      tx.$queryRaw<{ condominium_id: string; quantas: bigint }[]>`
        SELECT condominium_id, COUNT(*) AS quantas
        FROM membership_requests
        WHERE criado_em >= ${desde}
        GROUP BY condominium_id
        HAVING COUNT(*) >= ${LIMIARES.pedidosDeCadastro}`,
    );
    return linhas.map((l) => ({
      tipo: 'PEDIDOS_DE_CADASTRO_DEMAIS',
      condominioId: l.condominium_id,
      assunto: `pedidos:${l.condominium_id}`,
      titulo: 'Muitos pedidos de cadastro de uma vez',
      corpo: `Chegaram ${Number(l.quantas)} pedidos de cadastro na última hora. Se não for entrega de chaves, o código do condomínio pode ter saído do grupo — gere um código novo em Moradores.`,
    }));
  }

  /**
   * A mesma pessoa errando o código de vários condomínios: alguém procurando
   * quais existem ("enumeração de condomínio", §14).
   */
  private async codigosErradosDemais(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('contar códigos errados', (tx) =>
      // `actor_id`, e não `autor_id`: a coluna no banco está em inglês, como as
      // outras desta tabela. Escrever o nome do campo do Prisma aqui custou uma
      // varredura inteira (ver o comentário de `varrer`).
      tx.$queryRaw<{ actor_id: string; quantas: bigint }[]>`
        SELECT actor_id, COUNT(*) AS quantas
        FROM audit_logs
        WHERE acao = 'CODIGO_DE_CONDOMINIO_ERRADO' AND criado_em >= ${desde} AND actor_id IS NOT NULL
        GROUP BY actor_id
        HAVING COUNT(*) >= ${LIMIARES.codigosErrados}`,
    );
    return linhas.map((l) => ({
      tipo: 'CODIGOS_DE_CONDOMINIO_ERRADOS',
      // Da plataforma: não se sabe de qual condomínio a pessoa está atrás, e é
      // exatamente isso que torna o sinal interessante.
      condominioId: null,
      assunto: `codigos-errados:${l.actor_id}`,
      titulo: 'Alguém procurando condomínios pelo código',
      corpo: `Uma conta errou o código de condomínio ${Number(l.quantas)} vezes na última hora. Pode ser alguém tentando descobrir quais condomínios existem no sistema.`,
    }));
  }

  /** "Alteração suspeita do relógio" (§14). O servidor local é quem percebe. */
  private async relogioSuspeito(desde: Date): Promise<Achado[]> {
    const linhas = await this.banco.comPlataforma('procurar relógio suspeito', (tx) =>
      tx.$queryRaw<{ condominium_id: string; quantas: bigint }[]>`
        SELECT condominium_id, COUNT(*) AS quantas
        FROM access_events
        WHERE ocorrido_em >= ${desde}
          AND motivos @> '[{"codigo": "RELOGIO_SUSPEITO"}]'::jsonb
        GROUP BY condominium_id`,
    );
    return linhas.map((l) => ({
      tipo: 'RELOGIO_SUSPEITO',
      condominioId: l.condominium_id,
      assunto: `relogio:${l.condominium_id}`,
      titulo: 'O relógio do servidor do condomínio não está confiável',
      corpo: `O servidor local desconfiou do próprio relógio em ${Number(l.quantas)} decisão(ões). Enquanto isso durar, prazo de visitante e janela de horário não valem, e tudo vai para a portaria. Verifique a hora e a internet do servidor.`,
    }));
  }
}
