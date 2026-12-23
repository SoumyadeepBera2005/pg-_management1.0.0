self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch { payload = { body: event.data?.text() || 'There is a new UpKeep update.' }; }
  event.waitUntil(self.registration.showNotification(payload.title || 'UpKeep', {
    body: payload.body || 'There is a new community update.',
    icon: '/upkeep-logo.jpeg',
    badge: '/upkeep-logo.jpeg',
    tag: `upkeep-${Date.now()}`,
    renotify: true,
    data: { url: payload.url || '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) {
      await existing.focus();
      if (existing.navigate) await existing.navigate(target);
    } else {
      await self.clients.openWindow(target);
    }
  })());
});
