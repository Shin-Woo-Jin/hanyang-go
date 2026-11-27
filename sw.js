// 한양 GO — 알림용 서비스 워커
// 사자 등장 알림을 누르면 게임 화면으로 돌아가 바로 그 사자를 연다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.id;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all.length) {
      await all[0].focus();
      all[0].postMessage({ openLion: id });
    } else {
      await self.clients.openWindow('./');
    }
  })());
});
