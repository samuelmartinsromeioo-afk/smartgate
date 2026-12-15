/**
 * Ligar e desligar o aviso por push, do lado do aparelho.
 *
 * Três coisas precisam acontecer, nesta ordem, e qualquer uma pode faltar:
 *
 *  1. o servidor precisa ter chave VAPID (se não tiver, nem se pede permissão
 *     — pedir permissão e não entregar nada é a melhor forma de a pessoa
 *     desligar o aviso para sempre);
 *  2. o navegador precisa de um trabalhador de serviço registrado;
 *  3. a pessoa precisa permitir a notificação — e isso só pode ser pedido em
 *     resposta a um toque dela, nunca ao abrir a tela.
 *
 * Em HTTP comum nada disso existe: o navegador exige origem segura para
 * trabalhador de serviço e para push. `localhost` conta como segura; o IP da
 * rede local do condomínio, não. É por isso que `suportado()` devolve falso na
 * rede interna sem HTTPS, e a tela precisa dizer o porquê em vez de só falhar.
 */

import { api } from './api.js';

export type EstadoDoPush = 'INDISPONIVEL' | 'SEM_CHAVE' | 'DESLIGADO' | 'LIGADO' | 'NEGADO';

/** O navegador tem tudo o que o push precisa? */
export function suportado(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    typeof window !== 'undefined' &&
    'PushManager' in window &&
    'Notification' in window &&
    window.isSecureContext
  );
}

/** base64url → bytes, que é o que `applicationServerKey` aceita. */
function deBase64Url(valor: string): Uint8Array<ArrayBuffer> {
  const preenchido = valor.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(valor.length / 4) * 4, '=');
  const bruto = atob(preenchido);
  const bytes = new Uint8Array(new ArrayBuffer(bruto.length));
  for (let i = 0; i < bruto.length; i += 1) bytes[i] = bruto.charCodeAt(i);
  return bytes;
}

function chaveEmBase64Url(chave: ArrayBuffer | null): string {
  if (chave == null) return '';
  const bytes = new Uint8Array(chave);
  let texto = '';
  for (const b of bytes) texto += String.fromCharCode(b);
  return btoa(texto).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let registro: ServiceWorkerRegistration | null = null;

/**
 * Registra o trabalhador de serviço. Também é o que torna o aplicativo
 * instalável de verdade no Android, então roda mesmo que a pessoa nunca ligue
 * o aviso.
 */
export async function registrarTrabalhador(): Promise<ServiceWorkerRegistration | null> {
  if (!suportado()) return null;
  try {
    registro = await navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' });
    return registro;
  } catch {
    return null;
  }
}

/** Em que pé está o push para este aparelho. */
export async function estado(): Promise<EstadoDoPush> {
  if (!suportado()) return 'INDISPONIVEL';
  const { chave } = await api.chaveDePush().catch(() => ({ chave: null }));
  if (chave == null) return 'SEM_CHAVE';
  if (Notification.permission === 'denied') return 'NEGADO';
  const reg = registro ?? (await navigator.serviceWorker.getRegistration('/app/'));
  const inscricao = await reg?.pushManager.getSubscription();
  return inscricao != null ? 'LIGADO' : 'DESLIGADO';
}

/**
 * Liga o aviso neste aparelho. Precisa ser chamado a partir de um toque da
 * pessoa: é exigência do navegador para pedir permissão.
 */
export async function ligar(): Promise<EstadoDoPush> {
  if (!suportado()) return 'INDISPONIVEL';
  const { chave } = await api.chaveDePush();
  if (chave == null) return 'SEM_CHAVE';

  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') return permissao === 'denied' ? 'NEGADO' : 'DESLIGADO';

  const reg = registro ?? (await registrarTrabalhador());
  if (reg == null) return 'INDISPONIVEL';
  await navigator.serviceWorker.ready;

  const inscricao =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      // Obrigatório em todos os navegadores atuais: o servidor não pode mandar
      // push silencioso, toda mensagem vira notificação visível. É o que
      // impede usar push como rastreador.
      userVisibleOnly: true,
      applicationServerKey: deBase64Url(chave),
    }));

  await api.registrarAparelho({
    token: inscricao.endpoint,
    p256dh: chaveEmBase64Url(inscricao.getKey('p256dh')),
    auth: chaveEmBase64Url(inscricao.getKey('auth')),
  });
  return 'LIGADO';
}

/**
 * Desliga neste aparelho: cancela a inscrição no navegador E apaga o registro
 * no servidor. Só cancelar no navegador deixaria o servidor tentando entregar
 * para um endereço morto até esquecê-lo por falha.
 */
export async function desligar(): Promise<EstadoDoPush> {
  if (!suportado()) return 'INDISPONIVEL';
  const reg = registro ?? (await navigator.serviceWorker.getRegistration('/app/'));
  const inscricao = await reg?.pushManager.getSubscription();
  if (inscricao == null) return 'DESLIGADO';
  const endereco = inscricao.endpoint;
  await inscricao.unsubscribe();
  await api.esquecerAparelho(endereco).catch(() => undefined);
  return 'DESLIGADO';
}

/**
 * O navegador troca a inscrição sozinho de vez em quando; o trabalhador avisa
 * por mensagem e aqui ela é registrada de novo, com o token da sessão aberta.
 */
export function reagirATrocaDeInscricao(aoTrocar: () => void): void {
  if (!suportado()) return;
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    if ((e.data as { tipo?: string } | null)?.tipo === 'INSCRICAO_MUDOU') aoTrocar();
  });
}
