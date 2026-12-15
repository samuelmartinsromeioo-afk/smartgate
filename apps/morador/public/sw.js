/**
 * Trabalhador de serviço do aplicativo do morador.
 *
 * Faz duas coisas, e só:
 *
 * 1. **Recebe o push.** Sem um trabalhador de serviço registrado, o navegador
 *    não entrega notificação nenhuma — é ele quem acorda quando a mensagem
 *    chega, mesmo com o aplicativo fechado. A mensagem chega CIFRADA do
 *    servidor (RFC 8291) e é o navegador que a decifra antes de entregá-la
 *    aqui; o serviço de push no meio nunca leu o conteúdo.
 *
 * 2. **Deixa o aplicativo instalável de verdade.** O Chrome no Android só
 *    oferece "instalar" quando existe um trabalhador de serviço com tratador
 *    de `fetch`. Sem isso o manifesto sozinho rende apenas um atalho.
 *
 * O que ele NÃO faz, de propósito: cache de resposta da API. Guardar a lista
 * de veículos ou o histórico no aparelho criaria uma segunda cópia de dado
 * pessoal fora do controle do servidor, e mostraria informação velha como se
 * fosse atual — num sistema de acesso, "o carro está liberado" desatualizado é
 * pior do que não aparecer nada. Só a casca do aplicativo entra em cache.
 */

const CASCA = 'smartgate-casca-v1';

self.addEventListener('install', (evento) => {
  // Assume o controle já na primeira visita, sem esperar a aba fechar.
  evento.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      const nomes = await caches.keys();
      await Promise.all(nomes.filter((n) => n !== CASCA).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/**
 * Só a navegação é servida do cache, e mesmo assim só quando a rede falha:
 * assim o aplicativo abre offline mostrando a própria casca, e a casca então
 * avisa que está sem conexão. Pedido de API nunca passa por aqui.
 */
self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  if (pedido.method !== 'GET' || pedido.mode !== 'navigate') return;
  evento.respondWith(
    (async () => {
      try {
        const resposta = await fetch(pedido);
        const cache = await caches.open(CASCA);
        cache.put('/app/', resposta.clone());
        return resposta;
      } catch {
        const cache = await caches.open(CASCA);
        const guardada = await cache.match('/app/');
        if (guardada) return guardada;
        throw new Error('sem conexão e sem cópia local');
      }
    })(),
  );
});

self.addEventListener('push', (evento) => {
  let aviso = { titulo: 'SmartGate', corpo: 'Você tem um aviso novo.', tipo: 'DESCONHECIDO', prioridade: 'NORMAL' };
  try {
    if (evento.data) aviso = { ...aviso, ...evento.data.json() };
  } catch {
    // Mensagem fora do formato: mostra o texto genérico em vez de nada.
  }
  evento.waitUntil(
    self.registration.showNotification(aviso.titulo, {
      body: aviso.corpo,
      icon: '/app/icone.svg',
      badge: '/app/icone.svg',
      tag: aviso.tipo,
      // Aviso de emergência e de equipamento não some sozinho; o resto, sim.
      requireInteraction: aviso.prioridade === 'ALTA',
      data: { tipo: aviso.tipo },
    }),
  );
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  evento.waitUntil(
    (async () => {
      const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const aba of abertas) {
        if (aba.url.includes('/app')) return aba.focus();
      }
      return self.clients.openWindow('/app/');
    })(),
  );
});

/**
 * O navegador troca a inscrição sozinho de tempos em tempos. Quando isso
 * acontece o servidor fica com um endereço morto, então o aplicativo precisa
 * registrar o novo — e só a aba logada tem token para isso. Aqui o trabalhador
 * apenas avisa as abas abertas; quem não tiver nenhuma aberta registra de novo
 * no próximo login.
 */
self.addEventListener('pushsubscriptionchange', (evento) => {
  evento.waitUntil(
    (async () => {
      const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const aba of abertas) aba.postMessage({ tipo: 'INSCRICAO_MUDOU' });
    })(),
  );
});
