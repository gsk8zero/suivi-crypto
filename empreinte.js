// Deverrouillage par empreinte (WebAuthn, extension PRF). La phrase de passe est chiffree avec une cle que seul
// le capteur du telephone peut recalculer : sans l'empreinte (ou le code de l'ecran), elle est illisible.
const KEY = "empreinte";
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const lire = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const aes = secret => crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt", "decrypt"]);

export const disponible = () => !!(window.PublicKeyCredential && navigator.credentials);
export const active = () => !!lire();
export const oublier = () => { try { localStorage.removeItem(KEY); } catch {} };

async function secret(id, salt) {
  const a = await navigator.credentials.get({ publicKey: { challenge: rnd(32), userVerification: "required",
    allowCredentials: [{ type: "public-key", id }], extensions: { prf: { eval: { first: salt } } } } });
  const out = a.getClientExtensionResults().prf?.results?.first;
  if (!out) throw new Error("Ce téléphone ne permet pas le déverrouillage par empreinte ici.");
  return out;
}

export async function activer(motDePasse) {
  const salt = rnd(32);
  const c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: "Suivi Crypto" },
    user: { id: rnd(16), name: "suivi-crypto", displayName: "Suivi Crypto" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
    extensions: { prf: { eval: { first: salt } } } } });
  const prf = c.getClientExtensionResults().prf;
  if (!prf?.enabled && !prf?.results) throw new Error("Ce téléphone ne permet pas le déverrouillage par empreinte ici.");
  const id = new Uint8Array(c.rawId), s = prf.results?.first ?? await secret(id, salt), iv = rnd(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(s), new TextEncoder().encode(motDePasse));
  localStorage.setItem(KEY, JSON.stringify({ id: b64(id), salt: b64(salt), iv: b64(iv), data: b64(data) }));
}

export async function motDePasse() {
  const e = lire(), s = await secret(unb64(e.id), unb64(e.salt));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, await aes(s), unb64(e.data)));
}
