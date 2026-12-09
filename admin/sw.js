// Necessario per installare il pannello come app. Non salva nulla in cache: i dati sono sempre aggiornati.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
