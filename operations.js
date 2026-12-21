// Ajouts faits sur le telephone et fusion des coffres. Memes regles que crypto_fisc/coffre.py :
// le Mac fait foi pour les donnees importees ; les ajouts manuels s'additionnent ; les suppressions sont memorisees.
import { csv, D, time } from "./moteur.js";

export const COLONNES = ["datetime_utc", "kind", "asset", "qty", "eur", "fee_eur", "from_asset", "from_qty", "platform", "ref", "note"];

export async function uid(row) {               // identique a _uid() en Python
  const s = COLONNES.map(c => String(row[c] ?? "").trim()).join("|") + "#0";
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...h].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

const cle = r => [time(r.datetime_utc), r.kind, r.asset, D(r.qty), r.ref || ""].join("|");
const champ = v => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// Coffre tel qu'il faut le calculer : transactions du Mac, plus les ajouts pas encore integres, moins les retraits.
export function effectif(P) {
  const lignes = csv(P.fichiers["transactions.csv"] || "");
  for (const r of Object.values(P.retraits || {})) { const i = lignes.findIndex(l => cle(l) === cle(r)); if (i >= 0) lignes.splice(i, 1); }
  const presentes = new Set(lignes.map(cle));
  for (const r of Object.values(P.manuel || {})) if (!presentes.has(cle(r))) lignes.push(r);
  const texte = [COLONNES.join(","), ...lignes.map(l => COLONNES.map(c => champ(String(l[c] ?? ""))).join(","))].join("\n") + "\n";
  return { ...P, fichiers: { ...P.fichiers, "transactions.csv": texte } };
}

export function fusion(a, b) {
  const base = (a.genere_le || "") > (b.genere_le || "") ? a : b;
  const supprimes = { ...a.supprimes, ...b.supprimes }, manuel = { ...a.manuel, ...b.manuel };
  for (const u of Object.keys(supprimes)) delete manuel[u];
  const al = (a.alertes_maj || "") > (b.alertes_maj || "") ? a : b;
  return { ...base, manuel, supprimes, retraits: { ...a.retraits, ...b.retraits }, alertes: al.alertes || {}, alertes_maj: al.alertes_maj || "" };
}

// Vrai si `p` contient quelque chose que `distant` n'a pas encore.
export function aEnvoyer(p, distant) {
  const k = o => Object.keys(o || {}).sort().join();
  return k(p.manuel) !== k(distant.manuel) || k(p.supprimes) !== k(distant.supprimes) || (p.alertes_maj || "") !== (distant.alertes_maj || "");
}

export const maintenant = () => new Date().toISOString().slice(0, 19) + "+00:00";

export async function ajouter(P, row) {
  const u = await uid(row);
  return { ...P, manuel: { ...P.manuel, [u]: row } };
}

export function supprimer(P, u) {
  const manuel = { ...P.manuel }, row = manuel[u];
  delete manuel[u];
  return { ...P, manuel, supprimes: { ...P.supprimes, [u]: maintenant() }, retraits: { ...P.retraits, [u]: row } };
}

// ---------------------------------------------------------------- formulaire
export const TYPES = [["BUY", "Achat en euros"], ["SELL", "Vente en euros"], ["SWAP", "Conversion crypto → crypto"], ["INCOME", "Reward / intérêt reçu"], ["FEE", "Frais payés en crypto"]];
const nombre = s => { const t = String(s ?? "").replace(/\s/g, "").replace(",", "."); return /^\d*\.?\d*$/.test(t) && /\d/.test(t) ? t : ""; };

export function construire(f, now = Date.now()) {
  const kind = f.kind, asset = f.asset.trim().toUpperCase(), from = f.from_asset.trim().toUpperCase();
  const qty = nombre(f.qty), eur = nombre(f.eur), fee = nombre(f.fee), fromQty = nombre(f.from_qty), ts = Date.parse(f.date + "Z");
  if (!/^[A-Z0-9]{2,10}$/.test(asset)) throw new Error("Indique la crypto (ex. BTC).");
  if (!qty || D(qty) <= 0n) throw new Error("Quantité invalide.");
  if (Number.isNaN(ts) || ts > now + 60000) throw new Error("Date invalide ou dans le futur.");
  if ((kind === "BUY" || kind === "SELL") && (!eur || D(eur) <= 0n)) throw new Error("Montant en euros obligatoire.");
  if (kind === "SWAP" && (!/^[A-Z0-9]{2,10}$/.test(from) || from === asset || !fromQty || D(fromQty) <= 0n)) throw new Error("Indique la crypto cédée (différente) et sa quantité.");
  const swap = kind === "SWAP";
  return { datetime_utc: new Date(ts).toISOString().slice(0, 19), kind, asset, qty, eur: kind === "FEE" ? "" : eur, fee_eur: kind === "BUY" || kind === "SELL" ? fee : "",
    from_asset: swap ? from : "", from_qty: swap ? fromQty : "", platform: f.platform.trim() || "manuel", ref: "tel-" + now, note: "ajout telephone" };
}
