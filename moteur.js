// Portage de crypto_fisc/engine.py et prices.py (art. 150 VH bis). Nombres : BigInt a virgule fixe (24 decimales).
export const S = 10n ** 24n;
export const D = s => {
  const m = String(s ?? "").trim().match(/^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!m || (!m[2] && !m[3])) return 0n;
  const frac = m[3] || "";
  let v = BigInt((m[2] || "0") + frac), e = 24 + Number(m[4] || 0) - frac.length;
  v = e >= 0 ? v * 10n ** BigInt(e) : v / 10n ** BigInt(-e);
  return m[1] === "-" ? -v : v;
};
export const mul = (a, b) => a * b / S;
export const div = (a, b) => a * S / b;
export const num = a => Number(a) / 1e24;
const EPS = D("1e-9"), FRANCHISE = D("305"), TAUX_IR = D("0.128"), TAUX_PS = D("0.172"), DAY = 86400000;

export function csv(text) {                       // CSV avec guillemets
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
    else if (c !== "\r") f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1);
  return head ? body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) : [];
}
export const time = s => Date.parse(s.trim().replace(" ", "T") + (s.trim().length > 10 ? "Z" : "T00:00:00Z"));

export class Prices {
  constructor() { this.d = new Map(); }
  _pos(rows, ts, p) { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1, r = rows[m]; if (r[0] < ts || (r[0] === ts && (p === null || r[1] <= p))) lo = m + 1; else hi = m; } return lo; }
  add(a, ts, p) { if (p <= 0n) return; a = a.toUpperCase(); if (!this.d.has(a)) this.d.set(a, []); const r = this.d.get(a); r.splice(this._pos(r, ts, p), 0, [ts, p]); }
  get(a, ts, maxDays = 3) { a = a.toUpperCase(); if (a === "EUR") return S; const r = this.d.get(a); if (!r) return null; const i = this._pos(r, ts, null) - 1; return i < 0 || ts - r[i][0] > maxDays * DAY ? null : r[i][1]; }
  last(a) { const r = this.d.get(a.toUpperCase()); return r ? r[r.length - 1][1] : null; }
}

export function transactions(text) {
  return csv(text).map(r => ({ kind: r.kind.trim().toUpperCase(), ts: time(r.datetime_utc), asset: r.asset.trim().toUpperCase(), qty: D(r.qty), eur: D(r.eur), fee: D(r.fee_eur), from: (r.from_asset || "").trim().toUpperCase(), fromQty: D(r.from_qty), platform: r.platform || "", note: r.note || "" }))
    .sort((a, b) => a.ts - b.ts);
}

export function compute(txs, prices, mode = "zero") {
  const hold = new Map(), cessions = [], issues = [], snaps = []; let acq = 0n, deja = 0n;
  const add = (a, q) => hold.set(a, (hold.get(a) || 0n) + q);
  for (const t of txs) {
    if (t.eur > 0n && t.qty > 0n && ["BUY", "SELL", "SWAP", "INCOME"].includes(t.kind)) {
      prices.add(t.asset, t.ts, div(t.eur, t.qty));
      if (t.kind === "SWAP" && t.fromQty > 0n) prices.add(t.from, t.ts, div(t.eur, t.fromQty));
    }
    const take = (a, q) => { add(a, -q); if (hold.get(a) < -EPS) issues.push({ ts: t.ts, msg: `Solde ${a} négatif : il manque probablement une opération.` }); };
    if (t.kind === "BUY") { add(t.asset, t.qty); acq += t.eur + t.fee; }
    else if (t.kind === "INCOME") {
      add(t.asset, t.qty);
      if (mode === "bnc") { const p = t.eur > 0n && t.qty ? div(t.eur, t.qty) : prices.get(t.asset, t.ts); if (p === null) issues.push({ ts: t.ts, msg: `Prix manquant pour un reward ${t.asset}.` }); else acq += mul(t.qty, p); }
    }
    else if (t.kind === "FEE") take(t.asset, t.qty);
    else if (t.kind === "SWAP") { take(t.from, t.fromQty); add(t.asset, t.qty); }
    else if (t.kind === "SELL") {
      const net = t.eur - t.fee, sale = t.qty ? div(t.eur, t.qty) : null;
      let value = 0n; const missing = [];
      for (const [a, q] of hold) { if (q <= EPS) continue; const p = (a === t.asset && sale) || prices.get(a, t.ts); if (p === null) missing.push(a); else value += mul(q, p); }
      if (missing.length) issues.push({ ts: t.ts, msg: `Prix manquant (${missing.join(", ")}) : plus-value non fiable.` });
      if (value < t.eur) { issues.push({ ts: t.ts, msg: "Valeur du portefeuille inférieure au prix de cession : données incomplètes ?" }); value = t.eur; }
      const fraction = value > 0n ? acq * t.eur / value : 0n;
      cessions.push({ ts: t.ts, asset: t.asset, qty: t.qty, brut: t.eur, frais: t.fee, net, valeur: value, acq, fraction, deja, platform: t.platform, pv: net - fraction, complete: !missing.length });
      acq -= fraction; deja += fraction; take(t.asset, t.qty);
    }
    snaps.push([t.ts, acq, new Map(hold)]);
  }
  return { hold, acq, cessions, issues, snaps };
}

export const held = hold => [...hold].filter(([, q]) => q > EPS).map(([a]) => a).sort();
export const year = ts => new Date(ts).getUTCFullYear();

export function taxSummary(cessions, y, tmi = null) {
  const yc = cessions.filter(c => year(c.ts) === y);
  const total = yc.reduce((s, c) => s + c.net, 0n), net = yc.reduce((s, c) => s + c.pv, 0n);
  const exempt = total <= FRANCHISE, base = exempt || net < 0n ? 0n : net;
  const ir = mul(base, tmi ?? TAUX_IR), ps = mul(base, TAUX_PS);
  return { total, net, exempt, base, impot: ir + ps };
}

export function resume(txs, res, spot, tmi = null) {
  const lignes = held(res.hold).map(a => ({ a, qty: res.hold.get(a), prix: spot[a] ?? 0n, val: mul(res.hold.get(a), spot[a] ?? 0n) })).sort((x, y) => (y.val > x.val ? 1 : -1));
  const valeur = lignes.reduce((s, l) => s + l.val, 0n), latente = valeur - res.acq;
  const impot = mul(latente > 0n ? latente : 0n, (tmi ?? TAUX_IR) + TAUX_PS);
  const investi = txs.reduce((s, t) => (t.kind === "BUY" ? s + t.eur + t.fee : s), 0n);
  const encaisse = txs.reduce((s, t) => (t.kind === "SELL" ? s + t.eur - t.fee : s), 0n);
  return { lignes, valeur, latente, impot, netLatente: latente - impot, investi, encaisse, gain: valeur + encaisse - investi };
}

export function serie(txs, res, prices, today) {  // gain total hebdomadaire
  if (!txs.length) return [];
  const out = []; let d = txs[0].ts - (txs[0].ts % DAY), i = 0, k = 0, ti = 0n, ci = 0n;
  for (; d <= today; d += 7 * DAY) {
    const ts = d + DAY - 60000;
    for (; k < txs.length && txs[k].ts <= ts; k++) { const t = txs[k]; if (t.kind === "BUY") ti += t.eur + t.fee; else if (t.kind === "SELL") ci += t.eur - t.fee; }
    while (i + 1 < res.snaps.length && res.snaps[i + 1][0] <= ts) i++;
    if (res.snaps[i][0] > ts) continue;
    let v = 0n; for (const [a, q] of res.snaps[i][2]) if (q > EPS) { const p = prices.get(a, ts, 3650); if (p) v += mul(q, p); }
    out.push({ d, gain: v + ci - ti, investi: ti });
  }
  return out;
}

export function charger(payload, mode = "zero") {
  const prices = new Prices();
  for (const n of ["prices_observed.csv", "prices_history.csv", "prices_manual.csv"])
    for (const r of csv(payload.fichiers[n] || "")) prices.add(r.asset, time(r.date), D(r.eur));
  const txs = transactions(payload.fichiers["transactions.csv"]);
  return { txs, prices, res: compute(txs, prices, mode) };
}

// Portage de crypto_fisc/simulate.py : vente (et achat eventuel avant) sur une COPIE du portefeuille reel.
export function simuler(res, spot, { asset, qty, price, fee = 0n, buy = null, tmi = null, now = Date.now() }) {
  const hold = new Map(res.hold); let acq = res.acq; const px = { ...spot };
  if (buy) { hold.set(buy.asset, (hold.get(buy.asset) || 0n) + buy.qty); acq += buy.eur + buy.fee; if (buy.qty > 0n) px[buy.asset] = div(buy.eur, buy.qty); }
  const brut = mul(qty, price), sale = qty ? div(brut, qty) : null;
  let valeur = 0n; const missing = [];
  for (const [a, q] of hold) { if (q <= EPS) continue; const p = (a === asset && sale) || px[a]; if (!p) missing.push(a); else valeur += mul(q, p); }
  if (valeur < brut) valeur = brut;
  const fraction = valeur > 0n ? acq * brut / valeur : 0n, net = brut - fee;
  const cession = { ts: now, asset, qty, brut, frais: fee, net, valeur, acq, fraction, pv: net - fraction, complete: !missing.length };
  const y = year(now), avant = taxSummary(res.cessions, y, tmi), apres = taxSummary([...res.cessions, cession], y, tmi);
  const extra = apres.impot - avant.impot;
  return { cession, avant, apres, extra, poche: net - extra, missing };
}

// Plus petite quantite dont le net apres impot atteint l'objectif (dichotomie, comme sur le Mac).
export function quantitePourNet(res, spot, params, hold, objectif) {
  const net = q => simuler(res, spot, { ...params, qty: q }).poche;
  if (net(hold) < objectif) return { qty: hold, atteint: false };
  let lo = 0n, hi = hold;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2n; if (net(mid) >= objectif) hi = mid; else lo = mid; }
  return { qty: hi, atteint: true };
}

// Portage de crypto_fisc/tools.py : conversions, prix d'achat moyen, alertes, comptes etrangers.
export function conversions(txs, prices) {
  const g = new Map();
  for (const t of txs) {
    if (t.kind !== "SWAP") continue;
    const k = [t.ts, t.platform, t.from, t.asset].join("|");
    if (!g.has(k)) g.set(k, { ts: t.ts, platform: t.platform, de: t.from, vers: t.asset, cede: 0n, recu: 0n });
    const x = g.get(k); x.cede += t.fromQty; x.recu += t.qty;
  }
  return [...g.values()].sort((a, b) => a.ts - b.ts).map(x => ({ ...x, prixBtc: x.de === "BTC" && x.recu && x.cede ? prices.get("BTC", x.ts, 7) : x.vers === "BTC" ? prices.get("BTC", x.ts, 7) : null }));
}
export function prixMoyens(txs) {
  const m = new Map();
  for (const t of txs) { if (t.kind !== "BUY" || t.qty <= 0n) continue; const a = m.get(t.asset) || { qty: 0n, eur: 0n }; a.qty += t.qty; a.eur += t.eur + t.fee; m.set(t.asset, a); }
  for (const a of m.values()) a.avg = div(a.eur, a.qty);
  return m;
}
export function alertes(cfg, latente, valeur, spot) {
  const out = [], f = (x, d = 0) => num(x).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const seuil = v => D(String(v));
  if (cfg?.latent_above && latente >= seuil(cfg.latent_above)) out.push(`Plus-value latente ${f(latente)} € ≥ seuil ${f(seuil(cfg.latent_above))} €`);
  if (cfg?.value_below && valeur <= seuil(cfg.value_below)) out.push(`Valeur du portefeuille ${f(valeur)} € ≤ seuil ${f(seuil(cfg.value_below))} €`);
  for (const p of cfg?.prices || []) {
    const cur = spot[p.asset]; if (cur === undefined) continue; const s = seuil(p.price_eur);
    if (p.dir === "au-dessus" && cur >= s) out.push(`${p.asset} à ${f(cur, 2)} € ≥ seuil ${f(s, 2)} €`);
    if (p.dir === "en-dessous" && cur <= s) out.push(`${p.asset} à ${f(cur, 2)} € ≤ seuil ${f(s, 2)} €`);
  }
  return out;
}
export function comptes(ledger) {
  const m = new Map();
  for (const r of ledger) { const ts = time(r.datetime_utc || ""); if (!r.plateforme || Number.isNaN(ts)) continue; const c = m.get(r.plateforme) || { premiere: ts, derniere: ts, annees: new Set() }; c.premiere = Math.min(c.premiere, ts); c.derniere = Math.max(c.derniere, ts); c.annees.add(year(ts)); m.set(r.plateforme, c); }
  return [...m].map(([plateforme, c]) => ({ plateforme, ...c })).sort((a, b) => a.plateforme.localeCompare(b.plateforme));
}
