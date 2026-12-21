// Ecran Cours : conversions crypto -> crypto (avec comparaison) et evolution des cours.
import { D, S, mul, num, conversions, prixMoyens, held } from "./moteur.js";
import { lire } from "./simulateur.js";

const etat = { i: null, jours: 365, prixBtc: "", frais: "", actif: "BTC" };
const DAY = 86400000, W = 600, H = 320;

function courbe(serie, marques, moyen, aria) {
  if (serie.length < 2) return "<p class='muted'>Pas assez de prix sur cette période.</p>";
  const t0 = serie[0][0], t1 = serie.at(-1)[0], vals = [...serie.map(p => p[1]), ...marques.map(m => m.p), ...(moyen ? [moyen] : [])];
  const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || 1;
  const x = t => 14 + ((t - t0) / (t1 - t0 || 1)) * (W - 28), y = p => H - 24 - ((p - lo) / r) * (H - 48);
  const trace = serie.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join("");
  const tri = m => { const X = x(m.t), Y = y(m.p), s = m.choisi ? 20 : 12, d = m.haut ? -1 : 1;
    return `<g ${m.i === undefined ? "" : `data-i="${m.i}"`}><circle cx="${X}" cy="${Y}" r="24" fill="transparent" ${m.choisi ? 'stroke="#ffd60a" stroke-width="5"' : ""}/><path d="M${X} ${Y + d * s}L${X - s} ${Y - d * s * 0.7}L${X + s} ${Y - d * s * 0.7}Z" fill="${m.haut ? "#22c55e" : "#ef4444"}" stroke="#fff" stroke-width="1.5"/></g>`; };
  const jour = t => new Date(t).toLocaleDateString("fr-FR", { timeZone: "UTC" });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${aria}"><path d="${trace}" fill="none" stroke="#94a3b8" stroke-width="3"/>
    ${moyen ? `<line x1="0" x2="${W}" y1="${y(moyen)}" y2="${y(moyen)}" stroke="#e0a030" stroke-width="3" stroke-dasharray="10 6"/>` : ""}${[...marques].sort((a, b) => !!a.choisi - !!b.choisi).map(tri).join("")}</svg>
    <div class="row muted"><span>${jour(t0)}</span><span>${jour(t1)}</span></div>`;
}

export function vue(ctx) {
  const { M, spot, esc, nf, conv, date, devise } = ctx;
  const swaps = conversions(M.txs, M.prices), actuel = a => spot[a] ?? M.prices.last(a) ?? 0n;
  const debut = etat.jours ? Date.now() - etat.jours * DAY : (swaps[0]?.ts ?? 0) - 30 * DAY;
  const points = a => (M.prices.d.get(a) || []).map(([t, p]) => [t, conv(p)]);
  const q = (x, d = 6) => (ctx.discret() ? "••••" : nf(num(x), d));
  let html = "<h1>Conversions</h1>";
  if (!swaps.length) html += "<p class='muted'>Aucune conversion crypto → crypto.</p>";
  else {
    if (etat.i === null || etat.i >= swaps.length) etat.i = swaps.length - 1;
    const btc = points("BTC").filter(p => p[0] >= debut);
    if (actuel("BTC")) btc.push([Date.now(), conv(actuel("BTC"))]);
    const marques = swaps.map((s, i) => ({ s, i })).filter(({ s }) => s.prixBtc && s.ts >= debut && [s.de, s.vers].includes("BTC"))
      .map(({ s, i }) => ({ i, t: s.ts, p: conv(s.prixBtc), haut: s.vers === "BTC", choisi: i === etat.i }));
    const chips = [["3 m", 91], ["6 m", 182], ["1 an", 365], ["2 ans", 730], ["Tout", 0]];
    let reperes = "";
    if (btc.length > 2) {
      const v = btc.map(p => p[1]), cur = v.at(-1), hi = Math.max(...v), lo = Math.min(...v), moy = v.slice(0, -1).reduce((a, b) => a + b, 0) / (v.length - 1);
      const pc = x => (x >= 0 ? "+" : "") + nf(x, 1) + " %";
      reperes = `<div class="grid">${ctx.card("vs moyenne", pc((cur / moy - 1) * 100))}${ctx.card("vs plus haut", pc((cur / hi - 1) * 100))}${ctx.card("vs plus bas", pc((cur / lo - 1) * 100))}${ctx.card("Position", hi > lo ? nf(((cur - lo) / (hi - lo)) * 100, 0) + " %" : "—")}</div>`;
    }
    const s = swaps[etat.i];
    html += `<div class="chips">${chips.map(([t, d]) => `<button data-j="${d}" class="${d === etat.jours ? "on" : ""}">${t}</button>`).join("")}</div>
      <div class="card">${courbe(btc, marques, 0, "Cours du BTC et mes conversions")}<p class="muted">▼ rouge : tu sors du BTC · ▲ vert : tu rentres en BTC. Touche un triangle. Non imposable.</p></div>${reperes}
      <div class="chips"><button id="prec" ${etat.i ? "" : "disabled"}>◀ Précédente</button><button id="suiv" ${etat.i < swaps.length - 1 ? "" : "disabled"}>Suivante ▶</button></div>
      <div class="card"><b>${date(s.ts)} · ${esc(s.de)} → ${esc(s.vers)}</b><br><span class="muted">${q(s.cede)} ${esc(s.de)} → ${q(s.recu)} ${esc(s.vers)} · ${etat.i + 1} / ${swaps.length}</span>
        ${[s.de, s.vers].includes("BTC") ? `<label class="t" for="pbtc">Prix du BTC pour comparer (${devise()})</label><input id="pbtc" inputmode="decimal" value="${esc(etat.prixBtc)}" placeholder="cours actuel : ${nf(conv(actuel("BTC")), 0)}">` : ""}
        <label class="t" for="fpct">Frais de l'opération inverse (%, facultatif)</label><input id="fpct" inputmode="decimal" value="${esc(etat.frais)}" placeholder="0">
        <div id="compare"></div></div>`;
  }
  const actifs = [...M.prices.d.keys()].filter(a => a !== "EUR" && M.prices.d.get(a).length > 1).sort();
  if (!actifs.includes(etat.actif)) etat.actif = actifs[0];
  const moyens = prixMoyens(M.txs);
  if (etat.actif) {
    const achats = M.txs.filter(t => t.asset === etat.actif && ["BUY", "SELL"].includes(t.kind) && t.qty > 0n && t.eur > 0n)
      .map(t => ({ t: t.ts, p: conv(t.eur * S / t.qty), haut: t.kind === "BUY" }));
    const serie = points(etat.actif);
    html += `<h2>Évolution du cours</h2><select id="actif" aria-label="Crypto">${actifs.map(a => `<option ${a === etat.actif ? "selected" : ""}>${esc(a)}</option>`).join("")}</select>
      <div class="card">${courbe(serie, achats.filter(m => m.t >= (serie[0]?.[0] ?? 0)), moyens.has(etat.actif) ? conv(moyens.get(etat.actif).avg) : 0, "Cours de " + esc(etat.actif))}<p class="muted">▲ achats · ▼ ventes en euros · ligne orange : ton prix moyen d'achat.</p></div>`;
  }
  html += `<h2>Prix d'achat moyen</h2><div class="card">${held(M.res.hold).map(a => { const v = moyens.get(a), cur = actuel(a); const ec = v?.avg ? (num(cur) / num(v.avg) - 1) * 100 : null;
    return `<div class="row"><span><b>${esc(a)}</b><br><span class="muted">${v ? "moyen " + nf(conv(v.avg), 2) : "reçu sans achat en €"} · actuel ${nf(conv(cur), 2)}</span></span><span class="${ec === null ? "" : ec >= 0 ? "pos" : "neg"}">${ec === null ? "—" : (ec >= 0 ? "+" : "") + nf(ec, 1) + " %"}</span></div>`; }).join("")}</div>
    <p class="muted">Repères factuels, pas un conseil en investissement.</p>`;
  return html;
}

export function comparer(ctx) {
  const box = document.getElementById("compare");
  if (!box) return;
  const { M, spot, nf, conv, devise, esc } = ctx, s = conversions(M.txs, M.prices)[etat.i];
  const px = a => (a === "BTC" && etat.prixBtc && lire(etat.prixBtc) > 0n ? D(String(num(lire(etat.prixBtc)) / (conv(S) || 1))) : spot[a] ?? M.prices.last(a) ?? 0n);
  const a = px(s.de), b = px(s.vers);
  if (a <= 0n || b <= 0n) { box.innerHTML = "<p class='muted'>Prix indisponible pour cette paire.</p>"; return; }
  const retour = num(s.recu) * num(b) / num(a) * (1 - num(lire(etat.frais)) / 100), ecart = retour - num(s.cede), eurEcart = ecart * conv(a);
  const q = x => (ctx.discret() ? "••••" : nf(x, 6)), signe = ecart >= 0 ? "+" : "";
  let seuil = "";
  if ([s.de, s.vers].includes("BTC") && [s.de, s.vers].includes("USDC")) {
    const epoque = s.de === "BTC" ? num(s.recu) / num(s.cede) : num(s.cede) / num(s.recu);
    seuil = `<p class="muted">Aller-retour gagnant en ${esc(s.de)} si tu ${s.de === "BTC" ? "rachètes quand le BTC est sous" : "revends quand le BTC dépasse"} ~${nf(epoque * conv(px("USDC")), 0)} ${devise()}.</p>`;
  }
  box.innerHTML = `<div class="row"><span>Tu avais cédé</span><span>${q(num(s.cede))} ${esc(s.de)}</span></div><div class="row"><span>Opération inverse</span><span>${q(retour)} ${esc(s.de)}</span></div>
    <div class="row"><span><b>Écart</b></span><span class="${ecart >= 0 ? "pos" : "neg"}">${signe}${q(ecart)} ${esc(s.de)}<br>≈ ${ctx.discret() ? "••••" : signe + nf(eurEcart, 0) + " " + devise()}</span></div>${seuil}`;
}

export function brancher(ctx) {
  const redessiner = () => { const y = scrollY; ctx.redessiner(); scrollTo(0, y); };
  const on = (id, ev, fn) => { const e = document.getElementById(id); if (e) e[ev] = fn; };
  document.querySelectorAll("[data-j]").forEach(b => (b.onclick = () => { etat.jours = Number(b.dataset.j); redessiner(); }));
  document.querySelectorAll("[data-i]").forEach(g => (g.onclick = () => { etat.i = Number(g.dataset.i); etat.prixBtc = ""; redessiner(); }));
  on("prec", "onclick", () => { etat.i--; etat.prixBtc = ""; redessiner(); });
  on("suiv", "onclick", () => { etat.i++; etat.prixBtc = ""; redessiner(); });
  on("pbtc", "oninput", e => { etat.prixBtc = e.target.value; comparer(ctx); });
  on("fpct", "oninput", e => { etat.frais = e.target.value; comparer(ctx); });
  on("actif", "onchange", e => { etat.actif = e.target.value; redessiner(); });
  comparer(ctx);
}
