// Ecran Declaration : formulaire 2086 et 3916-bis. Toujours en euros.
import { csv, num, taxSummary, comptes, year } from "./moteur.js";

let annee = new Date().getUTCFullYear();

export function vue(ctx) {
  const { M, P, esc, tmi, card, cls, nf, date } = ctx, eur = x => (ctx.discret() ? "••••" : nf(num(x), 2) + " €");
  const cy = new Date().getUTCFullYear(), first = Math.min(2020, ...M.res.cessions.map(c => year(c.ts)));
  const s = taxSummary(M.res.cessions, annee, tmi()), liste = M.res.cessions.filter(c => year(c.ts) === annee);
  const ligne = (t, v) => `<div class="row"><span>${t}</span><span>${v}</span></div>`;
  const cessions = liste.map(c => `<details class="card"><summary>${date(c.ts)} · ${esc(c.asset)} · <span class="${cls(c.pv)}">${eur(c.pv)}</span>${c.complete ? "" : " ⚠️"}</summary>
    ${ligne("211 · Date", date(c.ts))}${ligne("212 · Valeur globale du portefeuille", eur(c.valeur))}${ligne("213 · Prix de cession", eur(c.brut))}${ligne("214 · Frais de cession", eur(c.frais))}
    ${ligne("215 · Prix net des frais", eur(c.net))}${ligne("216 · Soulte", eur(0n))}${ligne("217 · Prix net des soultes", eur(c.brut))}${ligne("218 · Prix net des frais et soultes", eur(c.net))}
    ${ligne("220 · Prix total d'acquisition", eur(c.acq + c.deja))}${ligne("221 · Fractions de capital déjà déduites", eur(c.deja))}${ligne("222 · Soultes reçues avant", eur(0n))}${ligne("223 · Prix total d'acquisition net", eur(c.acq))}
    ${ligne("Part utilisée ici = 223 × 217 ÷ 212", eur(c.fraction))}${ligne("<b>Plus ou moins-value = 218 − part utilisée</b>", `<b>${eur(c.pv)}</b>`)}</details>`).join("");
  const accounts = comptes(csv(P.fichiers["ledger.csv"] || ""));
  return `<h1>Déclaration</h1><label class="t" for="annee">Année des cessions</label>
    <select id="annee">${Array.from({ length: cy - first + 1 }, (_, i) => cy - i).map(y => `<option ${y === annee ? "selected" : ""}>${y}</option>`).join("")}</select>
    ${liste.length ? "" : `<p class="pos">Aucune cession imposable en ${annee} : rien au 2086. Les comptes à l'étranger restent à déclarer.</p>`}
    <div class="grid" style="margin-top:12px">${card("Total des cessions", eur(s.total))}${card("Plus-value nette", eur(s.net), cls(s.net))}${card("Base imposable", eur(s.base))}${card("Impôt total", eur(s.impot))}</div>
    ${s.exempt && s.total > 0n ? "<p class='pos'>Total des cessions ≤ 305 € : exonéré.</p>" : ""}
    ${liste.some(c => !c.complete) ? "<p class='neg'>Calcul INCOMPLET pour au moins une cession (prix manquants).</p>" : ""}
    ${liste.length ? `<h2>Formulaire 2086, cession par cession</h2>${cessions}<p class="muted">Report sur la 2042-C : case 3AN (plus-value) ou 3BN (moins-value). Vérifie les numéros de lignes avec la notice de l'année.</p>` : ""}
    <h2>Comptes à l'étranger (3916-bis)</h2><div class="card">${accounts.map(a => ligne(`<b>${esc(a.plateforme)}</b><br><span class="muted">${date(a.premiere)} → ${date(a.derniere)}</span>`,
      a.annees.has(annee) ? `À déclarer (${annee})` : year(a.premiere) < annee ? "À vérifier : clos ?" : "Pas encore ouvert")).join("")}</div>
    <p class="muted">Chaque compte crypto ouvert à l'étranger se déclare pour chaque année où tu l'as détenu, même sans vente. Estimation à vérifier avant de déclarer.</p>
    ${M.res.issues.length ? `<details class="card"><summary>⚠️ ${M.res.issues.length} alerte(s) de calcul</summary>${M.res.issues.map(i => `<p class="muted">${date(i.ts)} : ${esc(i.msg)}</p>`).join("")}</details>` : ""}`;
}

export function brancher(ctx) {
  const e = document.getElementById("annee");
  if (e) e.onchange = () => { annee = Number(e.value); ctx.redessiner(); };
}
