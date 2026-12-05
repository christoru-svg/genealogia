// Service worker : l'app s'ouvre même hors ligne.
// Fichiers de l'app : réseau d'abord (pour recevoir les mises à jour), cache en secours.
// SDK Firebase et polices : cache d'abord. Les appels à Firestore et à l'authentification ne passent pas par ici.
const CACHE = 'albero-v12';
const SHELL = ['./', './index.html', './styles.css', './app.js', './store.js', './model.js', './board.js', './i18n.js', './firebase-config.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const put = (req, res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; };

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    // cache: 'no-cache' : redemande toujours au serveur si le fichier a changé (GitHub Pages garde sinon 10 min de cache).
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => put(req, res)).catch(() =>
      caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('./index.html'))));
    return;
  }
  const cdn = (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com';
  if (cdn) e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => put(req, res))));
});
