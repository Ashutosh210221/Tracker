// Minimal service worker. Its two jobs:
//  1. Being present at all is what makes the site installable as a PWA.
//  2. Turning an incoming Web Push message into a visible system
//     notification, which is the one path that can reach the watcher even
//     when their tab is backgrounded (support varies by platform — see
//     the README's "What this can and can't do" section).
// It does NOT do offline caching — that's a deliberate scope choice, since
// a location app has nothing useful to say without a live connection.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = { title: 'SafeZone', body: 'Update from your session.' };
  try {
    if (event.data) data = event.data.json();
  } catch {
    // Fall back to the default above if the payload wasn't JSON.
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      vibrate: [400, 150, 400, 150, 400],
      tag: 'safezone-alert',
      renotify: true,
      requireInteraction: true,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      const existing = clientsArr.find((c) => 'focus' in c);
      if (existing) return existing.focus();
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});
