// Portage de crypto_fisc/analyses.py : bilan par annee, frais payes, effet des conversions.
import { D, S, mul, div, num, csv, time, taxSummary, year } from "./moteur.js";

const DAY = 86400000, EPS = D("1e-9");
let annee = null;

export function frais(txs, extra, prices) {
  const out = []; let sansPrix = 0;
  const add = (ts, plateforme, type, actif, qty, eur) => {
    if (eur === null) { const p = prices.get(actif, ts); if (p === null) { sansPrix++; return; } eur = mul(qty, p); }
    out.push({ ts, plateforme: plateforme.replace("coinbase_api", "coinbase"), type, eur });
  };
  for (const t of txs) {
    if ((t.kind === "BUY" || t.kind === "SELL") && t.fee > 0n) add(t.ts, t.platform, t.kind === "BUY" ? "Achat" : "Vente", t.asset, 0n, t.fee);
    else if (t.kind === "FEE" && t.qty > 0n) add(t.ts, t.platform, /r[ée]seau/.test(t.note) ? "Réseau (retrait)" : "Conversion", t.asset, t.qty, null);
  }
  for (const r of extra) add(time(r.datetime_utc), r.plateforme, r.type, r.actif, D(r.quantite), r.eur ? D(r.eur) : null);
  return { liste: out, sansPrix };
}

export function bilan(txs, cessions, liste, prices, y, tmi = null) {
  const s = taxSummary(cessions, y, tmi), yc = cessions.filter(c => year(c.ts) === y), an = txs.filter(t => year(t.ts) === y);
  const somme = (l, f) => l.reduce((a, x) => a + f(x), 0n);
  return {
    achats: somme(an.filter(t => t.kind === "BUY"), t => t.eur + t.fee), ventes: s.total, nbVentes: yc.length,
    gains: somme(yc.filter(c => c.pv > 0n), c => c.pv), pertes: somme(yc.filter(c => c.pv < 0n), c => c.pv),
    net: s.net, impot: s.impot, exonere: s.exempt, conversions: an.filter(t => t.kind === "SWAP").length,
    rewards: somme(an.filter(t => t.kind === "INCOME"), t => { const p = t.eur > 0n && t.qty ? div(t.eur, t.qty) : prices.get(t.asset, t.ts); return p ? mul(t.qty, p) : 0n; }),
    frais: somme(liste.filter(f => year(f.ts) === y), f => f.eur),
  };
}

function cumuler(delta, t) {
  delta.set(t.asset, (delta.get(t.asset) || 0n) + t.qty);
  delta.set(t.from, (delta.get(t.from) || 0n) - t.fromQty);
}
export function effetConversions(txs) {
  const d = new Map();
  for (const t of txs) if (t.kind === "SWAP") cumuler(d, t);
  return new Map([...d].filter(([, q]) => q > EPS || q < -EPS).sort((a, b) => a[0].localeCompare(b[0])));
}

export function serieSansConversions(txs, snaps, prices, today) {
  const swaps = txs.filter(t => t.kind === "SWAP").sort((a, b) => a.ts - b.ts), out = [], delta = new Map();
  if (!swaps.length || !snaps.length) return out;
  let i = 0, j = 0;
  for (let d = swaps[0].ts - (swaps[0].ts % DAY); d <= today; d += 7 * DAY) {
    const ts = d + DAY - 60000;
    while (j < swaps.length && swaps[j].ts <= ts) cumuler(delta, swaps[j++]);
    while (i + 1 < snaps.length && snaps[i + 1][0] <= ts) i++;
    const hold = snaps[i][2]; let reel = 0n, sans = 0n;
    for (const a of new Set([...hold.keys(), ...delta.keys()])) {
      const p = prices.get(a, ts, 3650); if (!p) continue;
      const q = hold.get(a) || 0n;
      reel += mul(q > 0n ? q : 0n, p); sans += mul(q - (delta.get(a) || 0n), p);
    }
    out.push({ d, reel, sans });
  }
  return out;
}

// ---------------------------------------------------------------- écran (ajouté sous le « Bilan »)
function courbes(pts, ctx) {
  if (pts.length < 2 || ctx.discret()) return "";
  const v = pts.flatMap(p => [ctx.conv(p.reel), ctx.conv(p.sans)]), min = Math.min(0, ...v), max = Math.max(1, ...v), W = 600, H = 180;
  const path = k => pts.map((p, i) => `${i ? "L" : "M"}${(i / (pts.length - 1) * W).toFixed(1)} ${(H - (ctx.conv(p[k]) - min) / (max - min) * (H - 12) - 6).toFixed(1)}`).join("");
  return `<div class="card"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Valeur réelle et sans conversions"><path d="${path("sans")}" fill="none" stroke="#94a3b8" stroke-width="3" stroke-dasharray="6 5"/><path d="${path("reel")}" fill="none" stroke="#22c55e" stroke-width="3"/></svg>
    <div class="row muted"><span>${ctx.date(pts[0].d)}</span><span>${ctx.date(pts.at(-1).d)}</span></div><p class="muted">Trait vert : réel · pointillés : sans conversions.</p></div>`;
}

export function vue(ctx, r) {
  const { M, P, esc, tmi, card, cls, money, nf, spot } = ctx;
  const extra = csv(P.fichiers["frais_extra.csv"] || ""), { liste, sansPrix } = frais(M.txs, extra, M.prices);
  const annees = [...new Set(M.txs.map(t => year(t.ts)))].sort((a, b) => b - a);
  if (!annees.length) return "";
  if (!annees.includes(annee)) annee = annees[0];
  const b = bilan(M.txs, M.res.cessions, liste, M.prices, annee, tmi());
  const ligne = (t, v) => `<div class="row"><span>${t}</span><span>${v}</span></div>`;
  const grouper = champ => { const m = new Map(); for (const f of liste.filter(f => year(f.ts) === annee)) m.set(f[champ], (m.get(f[champ]) || 0n) + f.eur); return [...m].sort((x, y) => (y[1] > x[1] ? 1 : -1)); };
  const joli = s => s.split("_").map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
  const total = liste.reduce((a, f) => a + f.eur, 0n);

  const delta = effetConversions(M.txs), prix = a => (a === "EUR" ? S : spot[a] ?? M.prices.last(a) ?? 0n);
  let ecart = 0n; for (const [a, q] of delta) ecart += mul(q, prix(a));
  const sans = r.valeur - ecart;
  const conversions = !delta.size ? `<p class="muted">Aucune conversion dans tes données.</p>` :
    `<div class="grid">${card("Ton portefeuille", money(r.valeur, 0))}${card("Sans conversions", money(sans, 0))}</div>
    <div class="card" style="margin-top:10px"><div class="t">Effet de tes conversions</div><div class="v ${cls(ecart)}">${money(ecart, 0)}${sans ? ` (${(ecart > 0n ? "+" : "") + nf(100 * num(ecart) / num(sans), 1)} %)` : ""}</div>
    ${[...delta].map(([a, q]) => ligne(`<b>${esc(a)}</b> ${q > 0n ? "gagnés" : "cédés"}`, ctx.discret() ? "••••" : (q > 0n ? "+" : "") + nf(num(q), 6))).join("")}</div>
    ${courbes(serieSansConversions(M.txs, M.res.snaps, M.prices, Date.now()), ctx)}
    <p class="muted">Tes quantités actuelles en annulant les échanges crypto → crypto, le reste inchangé. Constat sur le passé, pas une prévision.</p>`;

  return `<h2>Bilan de l'année</h2><select id="an_annee" aria-label="Année du bilan">${annees.map(y => `<option ${y === annee ? "selected" : ""}>${y}</option>`).join("")}</select>
    <div class="grid" style="margin-top:10px">${card("Ventes", money(b.ventes, 0))}${card("Gains réalisés", money(b.gains, 0), b.gains > 0n ? "pos" : "")}${card("Pertes réalisées", money(b.pertes, 0), b.pertes < 0n ? "neg" : "")}${card("Impôt estimé", money(b.impot, 0))}${card("Achats", money(b.achats, 0))}${card("Rewards reçus", money(b.rewards, 0))}${card("Frais payés", money(b.frais, 0))}${card("Conversions", String(b.conversions))}</div>
    <p class="muted">${b.nbVentes} vente(s) imposable(s)${b.exonere && b.ventes > 0n ? ", sous la franchise : exonéré" : ""}. Les pertes ne se reportent pas d'une année sur l'autre.</p>
    <h2>Frais payés en ${annee}</h2><div class="card">${grouper("plateforme").map(([k, v]) => ligne(esc(joli(k)), money(v))).join("") || `<p class="muted">Aucun frais connu cette année.</p>`}
    ${grouper("type").map(([k, v]) => ligne(`<span class="muted">dont ${esc(k)}</span>`, money(v))).join("")}${ligne("<b>Total depuis le début</b>", `<b>${money(total)}</b>`)}</div>
    <p class="muted">La marge des conversions Binance « Convert » n'apparaît dans aucun export.${sansPrix ? ` ${sansPrix} frais sans prix ne sont pas comptés.` : ""}${extra.length ? "" : " Synchronise depuis le Mac pour inclure la marge des conversions Coinbase."}</p>
    <h2>Conversions ou ne rien faire ?</h2>${conversions}`;
}

export function brancher(ctx) {
  const e = document.getElementById("an_annee");
  if (e) e.onchange = () => { annee = Number(e.value); ctx.redessiner(); };
}
