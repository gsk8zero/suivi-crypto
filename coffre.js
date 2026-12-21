// Lecture / ecriture du coffre chiffre (meme format que crypto_fisc/coffre.py). Tout se passe sur l'appareil.
const FORMAT = "suivi-crypto-coffre";
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function ouvrirCoffre(text, password) {
  const box = JSON.parse(text);
  if (box.format !== FORMAT || box.v !== 1) throw new Error("Ce fichier n'est pas un coffre Suivi Crypto.");
  const key = await deriveKey(password, unb64(box.kdf.salt), box.kdf.iterations);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.data)); }
  catch { throw new Error("Mot de passe incorrect (ou fichier abîmé)."); }
  return JSON.parse(new TextDecoder().decode(await pipe(plain, new DecompressionStream("gzip"))));
}

export async function fermerCoffre(payload, password, iterations = 600000) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = await pipe(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream("gzip"));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await deriveKey(password, salt, iterations), plain));
  return JSON.stringify({ format: FORMAT, v: 1, kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: b64(salt) }, iv: b64(iv), data: b64(data) });
}
