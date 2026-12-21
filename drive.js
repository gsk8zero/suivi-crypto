// Google Drive : lecture et ecriture du SEUL fichier choisi (portee drive.file). Les scripts Google ne sont
// charges que si la synchronisation est configuree.
const store = { get: k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
let jeton = "", expire = 0, pret = null;

export const config = () => ({ client: store.get("g_client"), cle: store.get("g_cle"), fichier: store.get("g_fichier") });
export const configure = () => !!(config().client && config().cle);
export function regler(client, cle) { store.set("g_client", client.trim()); store.set("g_cle", cle.trim()); store.set("g_fichier", ""); jeton = ""; }
export const changerFichier = () => store.set("g_fichier", "");

const script = src => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => ko(new Error("Google injoignable (hors ligne ?).")); document.head.append(s); });
export function preparer() {           // a appeler avant le clic : la fenetre Google doit s'ouvrir sans delai
  pret ??= Promise.all([window.google?.accounts || script("https://accounts.google.com/gsi/client"), window.gapi || script("https://apis.google.com/js/api.js")])
    .then(() => new Promise(ok => window.gapi.load("picker", ok))).catch(e => { pret = null; throw e; });
  return pret;
}

async function connecter() {
  if (jeton && Date.now() < expire) return jeton;
  await preparer();
  return new Promise((ok, ko) => window.google.accounts.oauth2.initTokenClient({
    client_id: config().client, scope: "https://www.googleapis.com/auth/drive.file",
    callback: r => { if (r.error) return ko(new Error("Connexion Google refusée.")); jeton = r.access_token; expire = Date.now() + (Number(r.expires_in) - 60) * 1000; ok(jeton); },
    error_callback: () => ko(new Error("Fenêtre Google fermée ou bloquée.")),
  }).requestAccessToken({ prompt: "" }));
}

async function choisir(t) {
  const g = window.google.picker;
  return new Promise((ok, ko) => new g.PickerBuilder().setOAuthToken(t).setDeveloperKey(config().cle).setAppId(config().client.split("-")[0])
    .addView(new g.DocsView().setIncludeFolders(true).setQuery("suivi-crypto.coffre")).addView(new g.DocsView().setIncludeFolders(true))
    .setTitle("Choisis suivi-crypto.coffre").setCallback(d => {
      if (d.action === g.Action.PICKED) { store.set("g_fichier", d.docs[0].id); ok(d.docs[0].id); }
      else if (d.action === g.Action.CANCEL) ko(new Error("Aucun fichier choisi."));
    }).build().setVisible(true));
}

async function appel(url, options = {}) {
  const r = await fetch(url, { ...options, cache: "no-store", headers: { ...options.headers, Authorization: "Bearer " + jeton } });
  if (r.ok) return r;
  if (r.status === 401) jeton = "";
  if (r.status === 404) store.set("g_fichier", "");
  throw new Error(r.status === 404 ? "Fichier introuvable sur Drive : resynchronise pour le choisir à nouveau." : `Google Drive a refusé (erreur ${r.status}).`);
}

export async function lire() {
  await connecter();
  const id = config().fichier || await choisir(jeton);
  return (await appel(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
}
export async function ecrire(texte) {
  await appel(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(config().fichier)}?uploadType=media`,
    { method: "PATCH", headers: { "Content-Type": "application/octet-stream" }, body: texte });
}
