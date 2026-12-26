// Shows price alerts while the app is closed. It keeps no copies of the app, so updates arrive at once.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'صياد العروض', { body: d.body || 'وصلت لعبة إلى سعرك', icon: 'icon-192.png?v=2', tag: d.tag, dir: 'rtl', lang: 'ar', data: d.url || './' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data, self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async a => {
    if (!a.length) return clients.openWindow(url);
    const w = await a[0].focus();
    w.postMessage({ open: new URL(url).searchParams.get('g') });
  }));
});
