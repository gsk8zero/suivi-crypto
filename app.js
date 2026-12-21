import { ouvrirCoffre, fermerCoffre } from "./coffre.js";
import * as operations from "./operations.js";
import * as ecranOps from "./ecran-operations.js";
import * as drive from "./drive.js";
import * as empreinte from "./empreinte.js";
import * as simulateur from "./simulateur.js";
import * as declaration from "./declaration.js";
import * as cours from "./cours.js";
import * as analyses from "./analyses.js";
import { D, S, mul, num, charger, resume, serie, taxSummary, held, alertes } from "./moteur.js";

const app = document.getElementById("app"), nav = document.getElementById("nav");
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } }, del: k => { try { localStorage.removeItem(k); } catch {} } };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let mdp = "", P = null, M = null, spot = {}, usdRate = null, lastFetch = null, timer = null, tab = "pf";
const opt = { usd: store.get("usd") === "1", discret: store.get("discret") === "1", tmi: store.get("tmi") || "", mode: store.get("mode") || "zero", auto: false };

const conv = x => num(x) * (opt.usd && usdRate ? usdRate : 1);
const nf = (v, d) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (x, d = 2) => opt.discret ? "••••" : nf(conv(x), d) + (opt.usd && usdRate ? " $" : " €");
const cls = x => (x >= 0n ? "pos" : "neg");
const date = ts => new Date(ts).toLocaleDateString("fr-FR", { timeZone: "UTC" });
const tmi = () => (opt.tmi ? D(opt.tmi) : null);
const card = (t, v, c = "") => `<div class="card"><div class="t">${t}</div><div class="v ${c}">${v}</div></div>`;

// ---------------------------------------------------------------- ouverture
function ecranOuverture(msg = "") {
  clearInterval(timer); timer = null; opt.auto = false; mdp = ""; P = M = null; nav.hidden = true;
  const saved = store.get("coffre"), bio = saved && empreinte.disponible() && empreinte.active();
  app.innerHTML = `<h1>Suivi Crypto</h1><p class="muted">Tes données sont déchiffrées sur ce téléphone, jamais envoyées ailleurs.</p>
  ${bio ? `<button class="primary" id="bio">👆 Ouvrir avec l'empreinte</button>` : ""}
  <form class="card" id="f">${saved ? "" : `<div class="t">Coffre</div><p class="muted">Choisis suivi-crypto.coffre dans Google Drive (une seule fois).</p>`}
  <input type="file" id="file" aria-label="Fichier coffre" ${saved ? "hidden" : ""}>
  <div class="t" style="margin-top:10px">Phrase de passe</div><input type="password" id="pw" autocomplete="current-password"><button ${bio ? "" : 'class="primary"'}>Ouvrir</button>
  <p class="neg" id="err">${esc(msg)}</p></form>
  ${saved ? `<button id="other">Charger un coffre plus récent</button>` : ""}`;
  let text = saved;
  const err = document.getElementById("err"), file = document.getElementById("file");
  file.onchange = async () => { text = await file.files[0]?.text(); err.textContent = text ? "Nouveau fichier choisi : ouvre-le." : ""; };
  const other = document.getElementById("other");
  if (other) other.onclick = () => file.click();
  const ouvrir = async pw => {
    if (!text) { err.textContent = "Choisis d'abord le fichier coffre."; return; }
    err.textContent = "Déchiffrement…";
    try {
      P = await ouvrirCoffre(text, pw);
      const ancien = store.get("coffre");
      if (ancien && ancien !== text) {          // nouveau fichier : on garde les ajouts faits sur ce telephone
        const avant = await ouvrirCoffre(ancien, pw).catch(() => null);
        if (avant) { P = operations.fusion(avant, P); text = await fermerCoffre(P, pw); }
      }
      M = charger(operations.effectif(P), opt.mode);
    } catch (x) { err.textContent = x.message; return; }
    mdp = pw;
    store.set("coffre", text);             // copie CHIFFREE, pour la prochaine ouverture hors ligne
    for (const a of held(M.res.hold)) spot[a] = M.prices.last(a) ?? 0n;
    tab = "pf"; nav.hidden = false; render(); actualiser();
  };
  document.getElementById("f").onsubmit = e => { e.preventDefault(); ouvrir(document.getElementById("pw").value); };
  const bouton = document.getElementById("bio");
  if (bouton) bouton.onclick = async () => {
    try { await ouvrir(await empreinte.motDePasse()); }
    catch { err.textContent = "Empreinte non reconnue : tape la phrase de passe."; }
  };
}

// ---------------------------------------------------------------- ajouts et synchronisation
async function enregistrer(nouveau) {       // recalcule puis garde une copie CHIFFREE sur le telephone
  const modele = charger(operations.effectif(nouveau), opt.mode);
  const texte = await fermerCoffre(nouveau, mdp);
  if (!store.set("coffre", texte)) throw new Error("Impossible d'enregistrer sur ce téléphone.");
  P = nouveau; M = modele;
  for (const a of held(M.res.hold)) spot[a] ??= M.prices.last(a) ?? 0n;
  return texte;
}
async function synchroniser(source) {
  const distant = await ouvrirCoffre(await source.lire(), mdp).catch(x => { throw x.message.startsWith("Mot de passe") ? new Error("Le fichier sur Drive a une autre phrase de passe (ou il est abîmé).") : x; });
  const uni = operations.fusion(P, distant), envoi = operations.aEnvoyer(uni, distant);
  const texte = await enregistrer(uni);
  if (envoi) await source.ecrire(texte);
  actualiser();
  return envoi ? "Synchronisé : tes ajouts sont sur Drive." : "Synchronisé : à jour.";
}

// ---------------------------------------------------------------- prix en direct
async function getJson(url) { const r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error(r.status); return r.json(); }
let enCours = null;
function actualiser() { return (enCours ??= chercherPrix().finally(() => (enCours = null))); }
async function chercherPrix() {
  if (!M) return;
  const got = await Promise.allSettled([...held(M.res.hold).map(async a => [a, D((await getJson(`https://api.coinbase.com/v2/prices/${encodeURIComponent(a)}-EUR/spot`)).data.amount)]),
    getJson("https://api.coinbase.com/v2/exchange-rates?currency=EUR").then(j => ["_usd", Number(j.data.rates.USD)])]);
  if (!M) return;
  let ok = false;
  for (const g of got) if (g.status === "fulfilled") { const [a, v] = g.value; if (a === "_usd") usdRate = v; else { spot[a] = v; ok = true; } }
  if (ok) { lastFetch = new Date(); if (tab === "sim") simulateur.calculer(contexte()); else if (tab === "px") cours.comparer(contexte()); else if (!["set", "tax", "ops"].includes(tab)) render(true); }   // pas de redessin pendant une saisie
}
function autoRefresh(on) { opt.auto = on; clearInterval(timer); timer = on ? setInterval(() => !document.hidden && actualiser(), 3000) : null; }

// ---------------------------------------------------------------- écrans
function graphe(pts, val, label) {
  if (pts.length < 2) return "";
  const v = pts.map(val), min = Math.min(0, ...v), max = Math.max(0, ...v), H = 180, W = 600, r = max - min || 1;
  const x = i => (i / (v.length - 1)) * W, y = n => H - ((n - min) / r) * (H - 12) - 6;
  const line = v.map((n, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  return `<h2>${label}</h2><div class="card"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><path d="${line}L${W} ${y(0)}L0 ${y(0)}Z" fill="#22c55e30"/><path d="${line}" fill="none" stroke="#22c55e" stroke-width="3"/><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="#64748b" stroke-dasharray="4"/></svg><div class="row muted"><span>${date(pts[0].d)}</span><span>${date(pts.at(-1).d)}</span></div></div>`;
}
const contexte = () => ({ actualiser, heure: () => lastFetch, enregistrer, synchroniser, M, get P() { return P; }, spot, money, nf, tmi, conv, date, devise: () => (opt.usd && usdRate ? "$" : "€"), cls, card, esc, discret: () => opt.discret, redessiner: () => render(),
  eur: x => (opt.discret ? "••••" : nf(num(x), 2) + " €") });
const views = {
  sim: () => simulateur.vue(contexte()),
  px: () => cours.vue(contexte()),
  ops: () => ecranOps.vue(contexte()),
  tax: () => declaration.vue(contexte()),
  pf(r) {
    const msgs = alertes(P.alertes, r.latente, r.valeur, spot);
    return `<h1>Portefeuille</h1>${msgs.map(m => `<div class="card alerte">🔔 ${opt.discret ? "Une alerte est déclenchée" : esc(m)}</div>`).join("")}<button id="versOps">➕ Ajouter / synchroniser</button>${card("Valeur aujourd'hui", money(r.valeur))}
    <div class="grid">${card("Prix d'acquisition restant", money(M.res.acq))}${card("Plus-value latente", money(r.latente), cls(r.latente))}${card("Impôt estimé", money(r.impot))}${card("Net d'impôt", money(r.netLatente), cls(r.netLatente))}</div>
    <h2>Mes cryptos</h2><div class="card">${r.lignes.map(l => `<div class="row"><span><b>${esc(l.a)}</b><br><span class="muted">${opt.discret ? "••••" : nf(num(l.qty), 6)}</span></span><span>${money(l.val)}<br><span class="muted">${nf(conv(l.prix), 4)} · ${r.valeur ? nf(100 * num(l.val) / num(r.valeur), 1) : 0} %</span></span></div>`).join("")}</div>
    <button class="primary" id="refresh">↻ Rafraîchir les prix</button><label class="chk"><input type="checkbox" id="auto" ${opt.auto ? "checked" : ""}>Rafraîchir toutes les 3 s</label>
    <p class="muted">${lastFetch ? "Prix reçus à " + lastFetch.toLocaleTimeString("fr-FR") : "Derniers prix connus (hors ligne)"} · données du ${new Date(P.genere_le).toLocaleString("fr-FR")}</p>`;
  },
  show(r) {
    const pct = r.investi ? 100 * num(r.gain) / num(r.investi) : 0, first = M.txs[0]?.ts ?? Date.now(), top = r.lignes[0];
    const pts = serie(M.txs, M.res, M.prices, Date.now()); if (pts.length) pts.push({ d: Date.now(), gain: r.gain, investi: r.investi });
    return `<div class="hero ${cls(r.gain)}"><div class="t">Mon aventure crypto</div><div class="big">${opt.discret ? (pct > 0 ? "+" : "") + nf(pct, 1) + " %" : money(r.gain, 0)}</div><div>de gain total</div></div>
    <div class="grid">${card("Investi", money(r.investi, 0))}${card("Valeur", money(r.valeur, 0))}${card("Encaissé", money(r.encaisse, 0))}${card("Rendement", (pct > 0 ? "+" : "") + nf(pct, 1) + " %", cls(r.gain))}${card("Multiple", r.investi ? "×" + nf(num(r.valeur + r.encaisse) / num(r.investi), 2) : "—", "pos")}${card("Net d'impôt si je vends", money(r.netLatente, 0))}${card("Depuis", nf((Date.now() - first) / 31557600000, 1) + " ans")}${card("Plus grosse position", top && r.valeur ? esc(top.a) + " " + nf(100 * num(top.val) / num(r.valeur), 0) + " %" : "—")}</div>
    ${graphe(pts, p => opt.discret ? (p.investi ? 100 * num(p.gain) / num(p.investi) : 0) : conv(p.gain), opt.discret ? "Rendement au fil du temps" : "Gain total au fil du temps")}
    <p class="muted">Avant impôt. Information personnelle, pas un conseil en investissement : le passé ne préjuge pas de la suite.</p>${analyses.vue(contexte(), r)}`;
  },
  set() {
    const o = (v, t, cur) => `<option value="${v}" ${v === cur ? "selected" : ""}>${t}</option>`;
    return `<h1>Réglages</h1><div class="card"><label class="chk"><input type="checkbox" id="usd" ${opt.usd ? "checked" : ""}>Afficher en dollars</label>
    <label class="chk"><input type="checkbox" id="discret" ${opt.discret ? "checked" : ""}>Mode discret (masquer les montants)</label>
    <div class="t">Imposition</div><select id="tmi">${o("", "Flat tax 30 %", opt.tmi)}${["0.11", "0.30", "0.41", "0.45"].map(v => o(v, "Barème : TMI " + Math.round(v * 100) + " %", opt.tmi)).join("")}</select>
    <div class="t" style="margin-top:14px">Rewards</div><select id="mode">${o("zero", "Prix d'acquisition nul (défaut)", opt.mode)}${o("bnc", "Imposés à la réception (BNC)", opt.mode)}</select></div>
    ${empreinte.disponible() ? `<button id="bioToggle">${empreinte.active() ? "Désactiver l'empreinte" : "👆 Activer l'ouverture par empreinte"}</button><p class="muted" id="bioMsg">Toute personne pouvant déverrouiller ce téléphone pourra alors ouvrir l'appli.</p>` : ""}
    <h2>Synchronisation Google Drive</h2><div class="card"><label class="t" for="g_client">ID client OAuth</label><input id="g_client" value="${esc(drive.config().client)}" autocomplete="off">
    <label class="t" for="g_cle">Clé API Google (navigateur)</label><input id="g_cle" type="password" value="${esc(drive.config().cle)}" autocomplete="off">
    <button id="g_ok">Enregistrer</button><p class="muted" id="g_msg">Restent sur ce téléphone. Ce ne sont pas tes clés Coinbase.</p></div>
    <button id="lock">Verrouiller</button><button id="forget">Effacer le coffre de ce téléphone</button>
    <p class="muted">Pour mettre à jour : lance « Synchroniser » sur le Mac, puis « Verrouiller » ici et « Charger un coffre plus récent ».</p>`;
  },
};

function render(keep = false) {
  const y = scrollY, open = [...document.querySelectorAll("details")].map(d => d.open);
  app.innerHTML = views[tab](resume(M.txs, M.res, spot, tmi()));
  if (keep) { document.querySelectorAll("details").forEach((d, i) => (d.open = !!open[i])); scrollTo(0, y); }
  nav.innerHTML = [["pf", "Cryptos"], ["sim", "Simuler"], ["px", "Cours"], ["show", "Bilan"], ["tax", "Impôts"], ["set", "Réglages"]].map(([k, t]) => `<button data-k="${k}" class="${k === tab ? "on" : ""}">${t}</button>`).join("");
  if (tab === "sim") simulateur.brancher(contexte());
  if (tab === "px") cours.brancher(contexte());
  if (tab === "show") analyses.brancher(contexte());
  if (tab === "tax") declaration.brancher(contexte());
  if (tab === "ops") ecranOps.brancher(contexte());
  const on = (id, ev, fn) => { const e = document.getElementById(id); if (e) e[ev] = fn; };
  on("refresh", "onclick", actualiser);
  on("auto", "onchange", e => autoRefresh(e.target.checked));
  for (const k of ["usd", "discret"]) on(k, "onchange", e => { opt[k] = e.target.checked; store.set(k, opt[k] ? "1" : "0"); });
  on("tmi", "onchange", e => { opt.tmi = e.target.value; store.set("tmi", opt.tmi); });
  on("mode", "onchange", e => { opt.mode = e.target.value; store.set("mode", opt.mode); M = charger(operations.effectif(P), opt.mode); });
  on("versOps", "onclick", () => { tab = "ops"; render(); scrollTo(0, 0); });
  on("g_ok", "onclick", () => { drive.regler(document.getElementById("g_client").value, document.getElementById("g_cle").value); document.getElementById("g_msg").textContent = "Enregistré."; });
  on("lock", "onclick", () => ecranOuverture());
  on("forget", "onclick", () => { store.del("coffre"); empreinte.oublier(); ecranOuverture(); });
  on("bioToggle", "onclick", async () => {
    try { if (empreinte.active()) empreinte.oublier(); else await empreinte.activer(mdp); render(); }
    catch (x) { document.getElementById("bioMsg").textContent = "Activation impossible : " + x.message; }
  });
}
// Tirer vers le bas sur « Cryptos » : actualise les prix SANS recharger la page (qui verrouillerait l'appli).
let depart = null, tirage = 0;
const bulle = Object.assign(document.createElement("div"), { id: "tirer", hidden: true });
document.body.append(bulle);
addEventListener("touchstart", e => { depart = M && tab === "pf" && scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; tirage = 0; }, { passive: true });
addEventListener("touchmove", e => {
  if (depart === null) return;
  tirage = e.touches[0].clientY - depart;
  bulle.hidden = tirage < 20; bulle.textContent = tirage > 90 ? "↻ Relâche pour actualiser" : "↓ Tire pour actualiser";
}, { passive: true });
addEventListener("touchend", async () => {
  if (depart === null || tirage <= 90) { depart = null; bulle.hidden = true; return; }
  depart = null; bulle.hidden = false; bulle.textContent = "Actualisation…";
  const avant = lastFetch;
  await actualiser();
  bulle.textContent = lastFetch !== avant ? "Prix actualisés ✓" : "Prix non reçus (hors ligne ?)";
  setTimeout(() => (bulle.hidden = true), 1500);
});
addEventListener("touchcancel", () => { depart = null; bulle.hidden = true; });

nav.onclick = e => { const k = e.target.dataset.k; if (k) { tab = k; render(); scrollTo(0, 0); } };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
ecranOuverture();
