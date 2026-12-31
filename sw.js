/* 通知と、電波がないときの案内（ページの保存はしない。いつも最新を読む）
   ・画面を開いているとき：ページから showNotification
   ・画面を閉じているとき：Firebase Cloud Messaging の push を受けて表示 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch (x) { d = { title: 'ACTION U', body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'ACTION U', url = d.url || '/#mini';
  e.waitUntil(self.registration.showNotification(title, { body: d.body || '', tag: d.tag || 'au', icon: 'i/au.png?v=3', badge: 'i/au.png?v=3', data: { url } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/#mini';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(c => c.url.includes(location.host)); if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});

const OFF = '<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>仕事スペース</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;text-align:center;background:#000;color:#fff;font-family:system-ui,sans-serif}h1{font-size:22px;margin:0}p{margin:0;color:#ccc}button{font:inherit;font-weight:700;min-height:48px;border:0;border-radius:999px;background:#0a84ff;color:#fff}</style><h1>電波がつながっていません</h1><p>つながったら、もう一度開いてください。</p><button onclick="location.reload()">もう一度開く</button></html>';
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).catch(() => new Response(OFF, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
