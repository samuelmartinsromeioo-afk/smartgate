/**
 * A sessão: tokens, renovação e onde eles ficam guardados.
 *
 * Regras que não se negociam (docs/29-api.md e Fase 7):
 *   - a SENHA nunca é guardada, em lugar nenhum;
 *   - a renovação vai no expo-secure-store (Keystore no Android, Keychain no
 *     iOS), nunca em AsyncStorage;
 *   - a renovação GIRA a cada uso: a resposta traz uma nova, e a antiga morre.
 *     Reusar uma antiga derruba a família inteira de tokens, porque reuso é
 *     sinal de roubo. Por isso a gravação da nova acontece ANTES de a resposta
 *     ser entregue a quem chamou.
 *
 * O token de acesso vale 15 minutos e fica só na memória: perder ao fechar o
 * app é de propósito — a renovação o traz de volta sem pedir senha.
 */
import * as SecureStore from 'expo-secure-store';

const CHAVE_DA_RENOVACAO = 'sg.renovacao';

export interface Guardados {
  ler(): Promise<string | null>;
  gravar(valor: string): Promise<void>;
  apagar(): Promise<void>;
}

/** O cofre do aparelho. Em teste, trocado por um de mentira. */
export const cofreDoAparelho: Guardados = {
  ler: () => SecureStore.getItemAsync(CHAVE_DA_RENOVACAO),
  gravar: (valor) => SecureStore.setItemAsync(CHAVE_DA_RENOVACAO, valor),
  apagar: () => SecureStore.deleteItemAsync(CHAVE_DA_RENOVACAO),
};

export class Sessao {
  private acesso: string | null = null;
  /** Uma renovação de cada vez: duas em paralelo derrubariam a família. */
  private renovando: Promise<string | null> | null = null;

  constructor(
    private readonly cofre: Guardados,
    private readonly pedirRenovacao: (renovacao: string) => Promise<{ acesso: string; renovacao: string } | null>,
  ) {}

  tokenDeAcesso(): string | null {
    return this.acesso;
  }

  async entrou(tokens: { acesso: string; renovacao: string }): Promise<void> {
    this.acesso = tokens.acesso;
    await this.cofre.gravar(tokens.renovacao);
  }

  async temSessaoGuardada(): Promise<boolean> {
    return (await this.cofre.ler()) != null;
  }

  /**
   * Troca a renovação guardada por um acesso novo. Devolve `null` quando não dá
   * mais — e aí a tela manda entrar de novo, sem drama e sem código de erro.
   */
  async renovar(): Promise<string | null> {
    // Chamadas simultâneas esperam a mesma renovação, em vez de gastarem duas.
    this.renovando ??= this.renovarDeVerdade().finally(() => {
      this.renovando = null;
    });
    return this.renovando;
  }

  private async renovarDeVerdade(): Promise<string | null> {
    const guardada = await this.cofre.ler();
    if (guardada == null) return null;
    const novos = await this.pedirRenovacao(guardada);
    if (novos == null) {
      await this.sair();
      return null;
    }
    this.acesso = novos.acesso;
    await this.cofre.gravar(novos.renovacao);
    return novos.acesso;
  }

  async sair(): Promise<void> {
    this.acesso = null;
    await this.cofre.apagar();
  }
}
