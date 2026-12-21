// Ecran Operations : synchronisation Drive, ajouts manuels, alertes.
import * as op from "./operations.js";
import * as drive from "./drive.js";

let message = "", erreur = false;
const form = { kind: "BUY", date: "", asset: "", qty: "", eur: "", fee: "", from_asset: "", from_qty: "", platform: "" };
const localNow = () => new Date().toISOString().slice(0, 16);

export function vue(ctx) {
  const { P, esc, date } = ctx;
  const champ = (id, t, extra = "") => `<label class="t" for="o_${id}">${t}</label><input id="o_${id}" data-f="${id}" value="${esc(form[id])}" autocomplete="off" ${extra}>`;
  const dec = 'inputmode="decimal"', maj = 'autocapitalize="characters"';
  const manuels = Object.entries(P.manuel || {}).sort((a, b) => b[1].datetime_utc.localeCompare(a[1].datetime_utc));
  const al = P.alertes || {}, cfg = drive.config();
  if (drive.configure()) drive.preparer().catch(() => {});
  return `<h1>Ajouts et synchro</h1>
  <div class="card">${drive.configure()
    ? `<button class="primary" id="sync">⇅ Synchroniser avec Google Drive</button>${cfg.fichier ? `<button id="autre">Choisir un autre fichier</button>` : ""}`
    : `<p class="muted">Synchronisation Drive non configurée : voir Réglages.</p>`}
    <p class="${erreur ? "neg" : "pos"}" id="msg">${esc(message)}</p></div>
  <h2>Ajouter une opération</h2><div class="card">
    <label class="t" for="o_kind">Type</label><select id="o_kind" data-f="kind">${op.TYPES.map(([v, t]) => `<option value="${v}" ${v === form.kind ? "selected" : ""}>${t}</option>`).join("")}</select>
    ${champ("date", "Date et heure (UTC)", 'type="datetime-local"')}
    ${form.kind === "SWAP" ? champ("from_asset", "Crypto cédée", maj) + champ("from_qty", "Quantité cédée", dec) : ""}
    ${champ("asset", form.kind === "SWAP" ? "Crypto reçue" : "Crypto", maj)}${champ("qty", form.kind === "SWAP" ? "Quantité reçue" : "Quantité", dec)}
    ${form.kind === "FEE" ? "" : champ("eur", form.kind === "BUY" ? "Montant payé (€, hors frais)" : form.kind === "SELL" ? "Montant de la vente (€, avant frais)" : "Valeur en € (facultatif)", dec)}
    ${["BUY", "SELL"].includes(form.kind) ? champ("fee", "Frais (€, facultatif)", dec) : ""}
    ${champ("platform", "Plateforme (facultatif)")}
    <button class="primary" id="ajouter">Ajouter</button>
    <p class="muted">N'ajoute que ce que l'import Coinbase/Binance ne récupère pas : sinon l'opération comptera deux fois.</p></div>
  <h2>Mes ajouts manuels</h2><div class="card">${manuels.map(([u, r]) => `<div class="row"><span>${date(Date.parse(r.datetime_utc + "Z"))} · ${esc(r.kind)}<br><span class="muted">${ctx.discret() ? "••••" : `${r.from_asset ? esc(r.from_qty + " " + r.from_asset) + " → " : ""}${esc(r.qty + " " + r.asset)}${r.eur ? " · " + esc(r.eur) + " €" : ""}`}</span></span><button class="petit" data-suppr="${u}">Supprimer</button></div>`).join("") || '<span class="muted">Aucun.</span>'}</div>
  <h2>Alertes</h2><div class="card">
    <label class="t" for="a_lat">Plus-value latente au-dessus de (€)</label><input id="a_lat" inputmode="decimal" value="${esc(al.latent_above ?? "")}">
    <label class="t" for="a_val">Valeur du portefeuille sous (€)</label><input id="a_val" inputmode="decimal" value="${esc(al.value_below ?? "")}">
    ${(al.prices || []).map((a, i) => `<div class="row"><span>${esc(a.asset)} ${esc(a.dir)} de ${esc(a.price_eur)} €</span><button class="petit" data-alerte="${i}">Retirer</button></div>`).join("")}
    <label class="t" for="a_actif">Nouvelle alerte de prix (facultatif)</label><input id="a_actif" autocapitalize="characters" placeholder="BTC">
    <select id="a_sens" aria-label="Sens"><option>au-dessus</option><option>en-dessous</option></select><input id="a_prix" inputmode="decimal" placeholder="Seuil en €" aria-label="Seuil">
    <button id="alertes">Enregistrer les alertes</button></div>
  <p class="muted">Tes ajouts restent sur ce téléphone jusqu'à la synchronisation.</p>`;
}

export function brancher(ctx) {
  const redessiner = () => { const y = scrollY; ctx.redessiner(); scrollTo(0, y); };
  const dire = (m, e = false) => { message = m; erreur = e; redessiner(); };
  const on = (id, ev, fn) => { const e = document.getElementById(id); if (e) e[ev] = fn; };
  if (!form.date) { form.date = localNow(); const d = document.getElementById("o_date"); if (d) d.value = form.date; }
  document.querySelectorAll("[data-f]").forEach(e => (e.oninput = () => { form[e.dataset.f] = e.value; if (e.dataset.f === "kind") redessiner(); }));
  on("ajouter", "onclick", async () => {
    try {
      const row = op.construire(form);
      await ctx.enregistrer(await op.ajouter(ctx.P, row));
      Object.assign(form, { date: "", asset: "", qty: "", eur: "", fee: "", from_asset: "", from_qty: "" });
      dire("Opération ajoutée. Pense à synchroniser.");
    } catch (x) { dire(x.message, true); }
  });
  document.querySelectorAll("[data-suppr]").forEach(b => (b.onclick = async () => {
    if (!confirm("Supprimer cet ajout ? Il sera aussi retiré du Mac à la prochaine synchronisation.")) return;
    await ctx.enregistrer(op.supprimer(ctx.P, b.dataset.suppr)); dire("Ajout supprimé.");
  }));
  const alertes = async (a, m) => { await ctx.enregistrer({ ...ctx.P, alertes: a, alertes_maj: op.maintenant() }); dire(m); };
  const nombre = id => { const v = Number(document.getElementById(id).value.replace(/\s/g, "").replace(",", ".")); return v > 0 ? v : null; };
  on("alertes", "onclick", () => {
    const actif = document.getElementById("a_actif").value.trim().toUpperCase(), prix = nombre("a_prix"), liste = [...(ctx.P.alertes?.prices || [])];
    if (actif && prix) liste.push({ asset: actif, dir: document.getElementById("a_sens").value, price_eur: prix });
    alertes({ latent_above: nombre("a_lat"), value_below: nombre("a_val"), prices: liste }, "Alertes enregistrées.");
  });
  document.querySelectorAll("[data-alerte]").forEach(b => (b.onclick = () => alertes({ ...ctx.P.alertes, prices: ctx.P.alertes.prices.filter((_, i) => i !== Number(b.dataset.alerte)) }, "Alerte retirée.")));
  on("autre", "onclick", () => { drive.changerFichier(); dire("Au prochain « Synchroniser », tu choisiras le fichier."); });
  on("sync", "onclick", async () => {
    document.getElementById("msg").textContent = "Synchronisation…";
    try { dire(await ctx.synchroniser(drive)); } catch (x) { dire(x.message, true); }
  });
}
