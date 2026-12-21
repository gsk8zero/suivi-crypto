// Garde l'application (pas les donnees) disponible hors ligne. Reseau d'abord, copie locale en secours.
const CACHE = "suivi-crypto-v8";
const FILES = ["./", "index.html", "style.css", "app.js", "moteur.js", "coffre.js", "empreinte.js", "simulateur.js", "declaration.js", "cours.js", "analyses.js", "operations.js", "ecran-operations.js", "drive.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request)));
});
