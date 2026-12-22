/* 通知を出すための小さな仕組み（ページの保存はしない）
   ・画面を開いているとき：ページから showNotification
   ・画面を閉じているとき：Firebase Cloud Messaging の push を受けて表示 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch (x) { d = { title: 'ACTION U', body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'ACTION U', url = d.url || '/#mini';
  e.waitUntil(self.registration.showNotification(title, { body: d.body || '', tag: d.tag || 'au', icon: 'i/au.png', badge: 'i/au.png', data: { url } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/#mini';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(c => c.url.includes(location.host)); if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
