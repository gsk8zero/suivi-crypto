// Ecran du simulateur. Rien n'est enregistre : tout se calcule sur une copie.
import { D, S, num, held, simuler, quantitePourNet } from "./moteur.js";

const sim = { asset: "", mode: "pct", pct: 50, qte: "", montant: "1000", net: "3000", prix: null, frais: "", ba: "", bq: "", be: "", bf: "", detail: false, achat: false };
export const lire = s => D(String(s).replace(/\s/g, "").replace(",", "."));
const brut = (x, d) => (Math.round(num(x) * 10 ** d) / 10 ** d).toString().replace(".", ",");

export function vue(ctx) {
  const assets = held(ctx.M.res.hold);
  if (!assets.includes(sim.asset)) { sim.asset = assets.includes("BTC") ? "BTC" : assets[0] || ""; sim.prix = null; }
  if (!sim.asset) return "<h1>Simuler une vente</h1><p class='muted'>Aucune crypto en portefeuille.</p>";
  const champ = (id, t, v, ph = "") => `<label class="t" for="${id}">${t}</label><input id="${id}" inputmode="decimal" autocomplete="off" value="${ctx.esc(v)}" placeholder="${ph}">`;
  const modes = [["pct", "Pourcentage de la position"], ["qte", "Quantité"], ["montant", "Montant à encaisser"], ["net", "Net voulu après impôt"]];
  const saisie = sim.mode === "pct"
    ? `<div class="chips">${[10, 25, 50, 75, 100].map(p => `<button data-pct="${p}">${p} %</button>`).join("")}</div><input type="range" id="pct" min="0.1" max="100" step="0.1" value="${sim.pct}" aria-label="Pourcentage vendu">`
    : sim.mode === "qte" ? champ("qte", "Quantité vendue", sim.qte, "0,05")
    : sim.mode === "montant" ? champ("montant", "Montant brut à encaisser (€)", sim.montant)
    : champ("net", "Net voulu en poche après impôt (€)", sim.net);
  return `<h1>Simuler une vente</h1><div class="card">
    <label class="t" for="asset">Crypto à vendre</label><select id="asset">${assets.map(a => `<option ${a === sim.asset ? "selected" : ""}>${ctx.esc(a)}</option>`).join("")}</select>
    <label class="t" for="smode">Mode de saisie</label><select id="smode">${modes.map(([v, t]) => `<option value="${v}" ${v === sim.mode ? "selected" : ""}>${t}</option>`).join("")}</select>
    ${saisie}
    ${champ("prix", "Prix de vente (€ par unité)", sim.prix ?? brut(ctx.spot[sim.asset], 6))}
    <button id="marche">↺ Prix du marché en direct</button><p class="muted" id="marcheMsg" role="status"></p>
    ${champ("frais", "Frais de vente (€, facultatif)", sim.frais, "0")}
    <details id="achat" ${sim.achat ? "open" : ""}><summary class="muted">Ajouter un achat AVANT cette vente</summary>
      <label class="t" for="ba">Crypto achetée</label><input id="ba" autocapitalize="characters" value="${ctx.esc(sim.ba)}" placeholder="BTC">
      ${champ("bq", "Quantité achetée", sim.bq)}${champ("be", "Montant payé (€)", sim.be)}${champ("bf", "Frais d'achat (€)", sim.bf)}</details>
    </div><div id="resultat"></div>`;
}

export function calculer(ctx) {
  const box = document.getElementById("resultat");
  if (!box) return;
  const { M, spot, money, eur, nf, tmi, cls, card } = ctx;
  if (sim.prix === null) { const f = document.getElementById("prix"); if (f && document.activeElement !== f) f.value = brut(spot[sim.asset], 6); }
  const hold = M.res.hold.get(sim.asset), price = sim.prix === null ? spot[sim.asset] : lire(sim.prix);
  const buy = sim.ba && lire(sim.bq) > 0n ? { asset: sim.ba.toUpperCase().trim(), qty: lire(sim.bq), eur: lire(sim.be), fee: lire(sim.bf) } : null;
  const params = { asset: sim.asset, price, fee: lire(sim.frais), buy, tmi: tmi() };
  const max = hold + (buy && buy.asset === sim.asset ? buy.qty : 0n);
  let qty = 0n, note = "";
  if (price > 0n) {
    if (sim.mode === "pct") qty = hold * BigInt(Math.round(sim.pct * 10)) / 1000n;
    else if (sim.mode === "qte") qty = lire(sim.qte);
    else if (sim.mode === "montant") qty = lire(sim.montant) * S / price;
    else if (lire(sim.net) > 0n) {
      const r = quantitePourNet(M.res, spot, params, max, lire(sim.net)); qty = r.qty;
      if (!r.atteint) note = "Même en vendant toute la position, l'objectif n'est pas atteint : résultat affiché pour une vente totale.";
    }
  }
  if (qty > max) { qty = max; note = "Tu ne détiens pas autant : limité à toute la position."; }
  if (qty <= 0n) { box.innerHTML = `<p class="muted">Détenu : ${ctx.discret() ? "••••" : nf(num(hold), 8)} ${ctx.esc(sim.asset)}. Saisis une valeur.</p>`; return; }
  const r = simuler(M.res, spot, { ...params, qty }), c = r.cession;
  const part = c.brut ? 100 * num(c.pv) / num(c.brut) : 0;
  const q = ctx.discret() ? "••••" : nf(num(qty), 8);
  const ligne = (t, v) => `<div class="row"><span>${t}</span><span>${v}</span></div>`;
  box.innerHTML = `${card("Net après impôt (en poche)", money(r.poche), "pos")}
    <p class="muted">Vente de <b>${q} ${ctx.esc(sim.asset)}</b> sur ${ctx.discret() ? "••••" : nf(num(hold), 8)} détenus.</p>${note ? `<p class="neg">${note}</p>` : ""}
    ${r.missing.length ? `<p class="neg">Prix manquant pour ${ctx.esc(r.missing.join(", "))} : résultat faux.</p>` : ""}
    <div class="grid">${card("Encaissé avant impôt", money(c.net))}${card("Plus-value", money(c.pv), cls(c.pv))}${card("Impôt en plus", money(r.extra))}${card("Plus-value nette d'impôt", money(c.pv - r.extra), cls(c.pv - r.extra))}</div>
    <p class="muted">Part de plus-value : ${nf(part, 1)} % du montant vendu.</p>
    <details class="card" id="detail" ${sim.detail ? "open" : ""}><summary>🧮 Détail du calcul (en euros)</summary>
      ${ligne("Prix de cession avant frais (217)", eur(c.brut))}${ligne("Frais de cession (214)", eur(c.frais))}${ligne("Prix net (218)", eur(c.net))}
      ${ligne("Valeur globale du portefeuille (212)", eur(c.valeur))}${ligne("Prix total d'acquisition (223)", eur(c.acq))}
      ${ligne("Part d'acquisition utilisée = 223 × 217 ÷ 212", eur(c.fraction))}${ligne("<b>Plus-value = 218 − part utilisée</b>", "<b>" + eur(c.pv) + "</b>")}
      ${ligne("Impôt " + new Date().getUTCFullYear() + " sans cette vente", eur(r.avant.impot))}${ligne("Impôt avec cette vente", eur(r.apres.impot))}</details>
    <p class="muted">${r.apres.exempt ? "Total des cessions de l'année ≤ 305 € : exonéré. " : ""}Simulation seulement : ton historique n'est pas modifié. Estimation, pas un conseil fiscal ou en investissement.</p>`;
  document.getElementById("detail").ontoggle = e => (sim.detail = e.target.open);
}

export function brancher(ctx) {
  const redessiner = () => { const y = scrollY; ctx.redessiner(); scrollTo(0, y); };
  const on = (id, ev, fn) => { const e = document.getElementById(id); if (e) e[ev] = fn; };
  on("asset", "onchange", e => { sim.asset = e.target.value; sim.prix = null; sim.qte = ""; redessiner(); });
  on("smode", "onchange", e => { sim.mode = e.target.value; redessiner(); });
  on("pct", "oninput", e => { sim.pct = Number(e.target.value); calculer(ctx); });
  document.querySelectorAll("[data-pct]").forEach(b => (b.onclick = () => { sim.pct = Number(b.dataset.pct); document.getElementById("pct").value = sim.pct; calculer(ctx); }));
  for (const k of ["qte", "montant", "net", "frais", "ba", "bq", "be", "bf"]) on(k, "oninput", e => { sim[k] = e.target.value; calculer(ctx); });
  on("prix", "oninput", e => { sim.prix = e.target.value; calculer(ctx); });
  on("marche", "onclick", async () => {
    const dire = t => { const m = document.getElementById("marcheMsg"); if (m) m.textContent = t; };
    sim.prix = null; dire("Recherche du prix…");
    const avant = ctx.heure();
    await ctx.actualiser();
    const champPrix = document.getElementById("prix");
    if (!champPrix || sim.prix !== null) return;          // ecran quitte, ou prix retape entre-temps
    champPrix.value = brut(ctx.spot[sim.asset], 6); calculer(ctx);
    const h = ctx.heure();
    dire(h && h !== avant ? "✓ Prix reçu à " + h.toLocaleTimeString("fr-FR") : "Prix non reçu (hors ligne ?) : dernier prix connu affiché.");
  });
  on("achat", "ontoggle", e => (sim.achat = e.target.open));
  calculer(ctx);
}
