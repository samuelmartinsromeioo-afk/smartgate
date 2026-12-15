import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { type Socket, connect as conectarTcp } from 'node:net';
import { join } from 'node:path';
import { connect as conectarTls } from 'node:tls';

import { Injectable, Logger } from '@nestjs/common';

/**
 * Envio de e-mail.
 *
 * O SmartGate manda pouquíssimo e-mail, e sempre transacional: recuperação de
 * senha e convite de conta. Não há newsletter, nem campanha, nem anexo.
 *
 * Por isso o transporte é SMTP puro, falado direto no socket, sem dependência
 * nova: o protocolo que estas duas mensagens precisam cabe em cem linhas
 * (EHLO, STARTTLS, AUTH LOGIN, MAIL FROM, RCPT TO, DATA), e qualquer provedor
 * fala SMTP — inclusive os planos gratuitos. Uma biblioteca de e-mail traria
 * MIME multipart, templates, pools e agendamento, nada do que é usado aqui, e
 * mais superfície para manter atualizada.
 *
 * Sem `SMTP_HOST` configurado, o transporte é de ARQUIVO: a mensagem é gravada
 * em `dados-locais/emails/` e o caminho vai para o log. É assim que a
 * recuperação de senha pode ser desenvolvida e testada de ponta a ponta sem
 * contratar nada e sem mandar e-mail para ninguém de verdade.
 *
 * Regra que vale para toda mensagem daqui (§14): **nunca** viaja senha, nem
 * token de acesso, nem placa. O que viaja é um link de uso único e prazo curto.
 */

export interface Mensagem {
  readonly para: string;
  readonly assunto: string;
  /** Corpo em texto puro. Não mandamos HTML: não há nada para formatar. */
  readonly texto: string;
}

export interface ConfigDeEmail {
  readonly host?: string;
  readonly porta: number;
  readonly usuario?: string;
  readonly senha?: string;
  readonly remetente: string;
  /** Pasta do transporte de arquivo, quando não há SMTP. */
  readonly pasta: string;
}

export function lerConfigDeEmail(ambiente: NodeJS.ProcessEnv = process.env): ConfigDeEmail {
  return {
    ...(ambiente.SMTP_HOST ? { host: ambiente.SMTP_HOST } : {}),
    porta: Number(ambiente.SMTP_PORTA ?? '587'),
    ...(ambiente.SMTP_USUARIO ? { usuario: ambiente.SMTP_USUARIO } : {}),
    ...(ambiente.SMTP_SENHA ? { senha: ambiente.SMTP_SENHA } : {}),
    remetente: ambiente.EMAIL_REMETENTE ?? 'SmartGate <nao-responda@smartgate.local>',
    pasta: ambiente.EMAIL_PASTA ?? join(process.cwd(), 'dados-locais', 'emails'),
  };
}

@Injectable()
export class EmailService {
  private readonly log = new Logger('Email');
  private readonly cfg = lerConfigDeEmail();

  /** `true` quando há SMTP de verdade configurado. */
  get entregaDeVerdade(): boolean {
    return this.cfg.host != null;
  }

  /**
   * Envia, ou grava em arquivo quando não há SMTP.
   *
   * Nunca lança: um provedor fora do ar não pode derrubar a redefinição de
   * senha nem revelar, pelo erro, se aquele endereço tem conta. O resultado vai
   * para o log e para a auditoria de quem chamou.
   */
  async enviar(m: Mensagem): Promise<boolean> {
    try {
      if (this.cfg.host == null) {
        this.gravarEmArquivo(m);
        return true;
      }
      await this.enviarPorSmtp(this.cfg.host, m);
      this.log.log(`mensagem entregue ao servidor SMTP para ${this.ofuscar(m.para)}`);
      return true;
    } catch (e: unknown) {
      this.log.error(`falha ao enviar para ${this.ofuscar(m.para)}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** `fulano@exemplo.com` → `f****o@exemplo.com`: o log não guarda o endereço inteiro. */
  private ofuscar(endereco: string): string {
    const [local = '', dominio = ''] = endereco.split('@');
    if (local.length <= 2) return `**@${dominio}`;
    return `${local[0]}${'*'.repeat(Math.min(local.length - 2, 6))}${local[local.length - 1]}@${dominio}`;
  }

  private gravarEmArquivo(m: Mensagem): void {
    mkdirSync(this.cfg.pasta, { recursive: true });
    const marca = `${new Date().toISOString().replace(/[:.]/g, '-')}-${createHash('sha256').update(m.para).digest('hex').slice(0, 8)}`;
    const caminho = join(this.cfg.pasta, `${marca}.txt`);
    writeFileSync(caminho, `Para: ${m.para}\nDe: ${this.cfg.remetente}\nAssunto: ${m.assunto}\n\n${m.texto}\n`, { mode: 0o600 });
    this.log.warn(`sem SMTP configurado: mensagem gravada em ${caminho}`);
  }

  /**
   * SMTP mínimo: EHLO, STARTTLS, AUTH LOGIN, envelope, DATA.
   *
   * STARTTLS é obrigatório quando há usuário e senha — mandar credencial em
   * texto claro pela rede seria pior do que não mandar e-mail nenhum. Em porta
   * 465 a conexão já nasce cifrada e o STARTTLS não se aplica.
   */
  private async enviarPorSmtp(host: string, m: Mensagem): Promise<void> {
    const direto = this.cfg.porta === 465;
    const socket: Socket = direto
      ? conectarTls({ host, port: this.cfg.porta, servername: host })
      : conectarTcp({ host, port: this.cfg.porta });

    const conversa = new ConversaSmtp(socket);
    try {
      await conversa.esperar(220);
      await conversa.dizer('EHLO smartgate', 250);

      let canal = conversa;
      if (!direto) {
        await conversa.dizer('STARTTLS', 220);
        const seguro = conectarTls({ socket, servername: host });
        await new Promise<void>((pronto, falhou) => {
          seguro.once('secureConnect', () => pronto());
          seguro.once('error', falhou);
        });
        canal = new ConversaSmtp(seguro);
        await canal.dizer('EHLO smartgate', 250);
      }

      if (this.cfg.usuario != null && this.cfg.senha != null) {
        await canal.dizer('AUTH LOGIN', 334);
        await canal.dizer(Buffer.from(this.cfg.usuario).toString('base64'), 334);
        await canal.dizer(Buffer.from(this.cfg.senha).toString('base64'), 235);
      }

      const de = /<(.+)>/.exec(this.cfg.remetente)?.[1] ?? this.cfg.remetente;
      await canal.dizer(`MAIL FROM:<${de}>`, 250);
      await canal.dizer(`RCPT TO:<${m.para}>`, 250);
      await canal.dizer('DATA', 354);
      await canal.dizer(`${this.corpoDaMensagem(m)}\r\n.`, 250);
      await canal.dizer('QUIT', 221).catch(() => undefined);
    } finally {
      socket.destroy();
    }
  }

  private corpoDaMensagem(m: Mensagem): string {
    const cabecalhos = [
      `From: ${this.cfg.remetente}`,
      `To: ${m.para}`,
      `Subject: ${this.assuntoCodificado(m.assunto)}`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
      'Auto-Submitted: auto-generated',
    ];
    // Ponto sozinho no início da linha encerraria o DATA no meio do texto.
    const texto = m.texto.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    return `${cabecalhos.join('\r\n')}\r\n\r\n${texto}`;
  }

  /** Assunto com acento precisa ir codificado (RFC 2047), senão chega quebrado. */
  private assuntoCodificado(assunto: string): string {
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7F]*$/.test(assunto)) return assunto;
    return `=?UTF-8?B?${Buffer.from(assunto, 'utf8').toString('base64')}?=`;
  }
}

/** Uma conversa SMTP: manda linha, espera o código de resposta. */
class ConversaSmtp {
  private buffer = '';
  private esperando: { codigo: number; pronto: () => void; falhou: (e: Error) => void } | null = null;

  constructor(private readonly socket: Socket) {
    this.socket.on('data', (d: Buffer) => this.receber(d.toString('utf8')));
    this.socket.on('error', (e: Error) => this.esperando?.falhou(e));
  }

  dizer(linha: string, codigo: number): Promise<void> {
    this.socket.write(`${linha}\r\n`);
    return this.esperar(codigo);
  }

  esperar(codigo: number): Promise<void> {
    return new Promise<void>((pronto, falhou) => {
      const prazo = setTimeout(() => falhou(new Error(`o servidor SMTP não respondeu ${codigo} a tempo`)), 15_000);
      this.esperando = {
        codigo,
        pronto: () => {
          clearTimeout(prazo);
          pronto();
        },
        falhou: (e) => {
          clearTimeout(prazo);
          falhou(e);
        },
      };
      this.conferir();
    });
  }

  private receber(pedaco: string): void {
    this.buffer += pedaco;
    this.conferir();
  }

  /** A resposta termina na linha cujo 4º caractere é espaço (e não hífen). */
  private conferir(): void {
    const e = this.esperando;
    if (e == null) return;
    const linhas = this.buffer.split('\r\n').filter((l) => l.length > 0);
    const final = linhas.find((l) => /^\d{3} /.test(l));
    if (final == null) return;
    this.buffer = '';
    this.esperando = null;
    const recebido = Number(final.slice(0, 3));
    if (recebido === e.codigo) e.pronto();
    else e.falhou(new Error(`o servidor SMTP respondeu "${final.slice(0, 80)}" onde se esperava ${e.codigo}`));
  }
}
