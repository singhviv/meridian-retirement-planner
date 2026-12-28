import { esc, fmtCompact, fmtMoney } from '../format.js';
import { buildActionPlan, validatePlan, attributeChanges } from '../../engine/insights.js';
import { listVersions, saveVersion, getVersion, deleteVersion } from '../versions.js';
import { migratePlanSchema } from '../../data/defaults.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';

let compareVersionId = null;
let attributionMetric = 'heirReal';
const METRICS = {
  heirReal: "Heirs' after-tax inheritance (today's $)",
  endingReal: "Ending investable portfolio (today's $)",
  taxReal: "Lifetime taxes + IRMAA (today's $)",
};
const KIND_BADGE = { roth: 'badge-purple', rmd: 'badge-red', harvest: 'badge-green', irmaa: 'badge-amber', aca: 'badge-amber', estimated: 'badge-blue', contrib: 'badge-green', guardrail: 'badge-blue' };

export function renderActionPlanView(root, store) {
  const sc = store.activeScenario;
  const plan = store.activePlan;
  const demo = getDemoVideoForView('action');
  const mc = store.getCachedMc();
  const ap = buildActionPlan(plan, mc.base);
  const warnings = validatePlan(plan);
  const versions = sc ? listVersions(sc.id) : [];
  let attribution = null;
  if (compareVersionId && sc) {
    const v = getVersion(sc.id, compareVersionId);
    if (v) attribution = { version: v, ...attributeChanges(migratePlanSchema(v.plan), plan, attributionMetric) };
  }
  const s = ap?.snapshot || {};
  const pct = (x) => `${Math.round((Number(x) || 0) * 100)}%`;

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">This Year's Action Plan</h1>
        <p class="view-subtitle">Concrete, dated steps for ${ap?.year ?? ''} drawn from your plan — plus input checks, version history and a printable report.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" id="btn-open-blueprint">📋 Execution Blueprint (PDF / Google Doc)</button>
        <button type="button" class="btn btn-secondary" id="btn-print-report">🖨 Print / Save as PDF</button>
        <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" data-demo-key="${esc(demo.key)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
      </div>
    </div>

    ${warnings.length ? `
    <div class="card" data-help="card-validation" style="border-left:4px solid var(--amber, #b7791f)">
      <div class="card-header"><div><h2 class="card-title">Input checks (${warnings.length}) <span class="hh-q">?</span></h2>
      <p class="card-subtitle">Fix errors first — they can make every result wrong.</p></div></div>
      <ul class="muted-list">${warnings.map((w) => `<li><span class="badge ${w.level === 'error' ? 'badge-red' : w.level === 'warn' ? 'badge-amber' : 'badge-blue'}">${esc(w.level)}</span> ${esc(w.msg)}</li>`).join('')}</ul>
    </div>` : ''}

    <div class="grid-2-1">
      <div class="card" data-help="card-action-plan">
        <div class="card-header"><div>
          <h2 class="card-title">To-do for ${ap?.year ?? ''} <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Ordered by urgency. Amounts are this year's dollars from the deterministic projection (${esc(mc.base.summary.projectionBasis || 'median')} path).</p>
        </div></div>
        ${ap && ap.items.length ? `<ol class="action-list">${ap.items.map((i) => `
          <li class="action-item">
            <div><span class="badge ${KIND_BADGE[i.kind] || ''}">${esc(i.kind)}</span>${i.deadline ? ` <span class="muted-sm">by ${esc(i.deadline)}</span>` : ''}</div>
            <div class="action-title">${esc(i.title)}</div>
            <div class="muted-sm">${esc(i.detail)}</div>
          </li>`).join('')}</ol>` : '<p class="muted-sm">Nothing time-sensitive this year — keep saving and revisit after any big change.</p>'}
      </div>

      <div class="card" data-calc="card-tax-snapshot">
        <div class="card-header"><div><h2 class="card-title">${ap?.year ?? ''} tax snapshot</h2>
        <p class="card-subtitle">Projected with the ${esc(String(ap?.taxYear ?? ''))} tables.</p></div></div>
        <table class="data-table compact">
          <tbody>
            <tr><td>AGI</td><td class="num">${esc(fmtMoney(s.agi))}</td></tr>
            <tr><td>MAGI (IRMAA)</td><td class="num">${esc(fmtMoney(s.magi))}</td></tr>
            <tr><td>Federal tax</td><td class="num">${esc(fmtMoney(s.federalTax))}</td></tr>
            <tr><td>State tax</td><td class="num">${esc(fmtMoney(s.stateTax))}</td></tr>
            <tr class="bp-total-row"><td><strong>Total income tax (Fed + State)</strong></td><td class="num"><strong>${esc(fmtMoney((Number(s.federalTax) || 0) + (Number(s.stateTax) || 0)))}</strong></td></tr>
            <tr><td>Marginal rate (fed + state)</td><td class="num">${pct(s.marginalRate)} + ${pct(s.stateMarginalRate)}</td></tr>
            <tr><td>Effective rate</td><td class="num">${pct(s.effectiveRate)}</td></tr>
            <tr><td>Roth conversion</td><td class="num">${esc(fmtMoney(s.rothConversion))}</td></tr>
          </tbody>
        </table>
        <h3 style="font-size:14px;margin:14px 0 6px">Key dates</h3>
        <ul class="muted-list">${(ap?.deadlines || []).map((d) => `<li><strong>${esc(d.date)}</strong> — ${esc(d.label)}</li>`).join('')}</ul>
      </div>
    </div>

    <div class="grid-2">
      <div class="card no-print" data-help="card-versions" data-no-calc>
        <div class="card-header"><div>
          <h2 class="card-title">Plan version history <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Auto-snapshot before edits (every 12 h) plus manual saves, stored in this browser. Compare any version to see what moved your results.</p>
        </div></div>
        <div class="btn-row" style="margin-bottom:10px">
          <input id="version-label" class="input-inline" placeholder="Label, e.g. 'After meeting CPA'" style="flex:1;min-width:180px" />
          <button type="button" class="btn btn-primary btn-xs" id="btn-save-version" ${store.canEdit ? '' : 'disabled'}>Save version</button>
        </div>
        ${versions.length ? `<div class="table-wrap"><table class="data-table compact">
          <thead><tr><th>Saved</th><th>Label</th><th></th></tr></thead>
          <tbody>${versions.map((v) => `<tr ${v.id === compareVersionId ? 'style="background:var(--surface-soft)"' : ''}>
            <td style="white-space:nowrap">${esc(new Date(v.ts).toLocaleString())}</td>
            <td>${esc(v.label)}</td>
            <td style="white-space:nowrap">
              <button type="button" class="btn btn-xs btn-secondary" data-cmp-ver="${esc(v.id)}">Compare</button>
              <button type="button" class="btn btn-xs btn-secondary" data-restore-ver="${esc(v.id)}" ${store.canEdit ? '' : 'disabled'}>Restore</button>
              <button type="button" class="btn btn-xs btn-danger-soft" data-del-ver="${esc(v.id)}">✕</button>
            </td></tr>`).join('')}</tbody></table></div>` : '<p class="muted-sm">No versions yet. Save one now, then come back after you change something.</p>'}
      </div>

      <div class="card" data-help="card-attribution">
        <div class="card-header"><div>
          <h2 class="card-title">What changed my results? <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Applies each changed section of the plan one at a time (in order) and measures its impact.</p>
        </div></div>
        <div class="field" style="max-width:360px"><label>Metric</label><select id="attr-metric">
          ${Object.entries(METRICS).map(([k, l]) => `<option value="${k}" ${k === attributionMetric ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select></div>
        ${attribution ? renderWaterfall(attribution) : '<p class="muted-sm">Pick a version on the left and click <em>Compare</em>.</p>'}
      </div>
    </div>
  `;

  root.querySelector('#btn-open-blueprint')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('meridian:open-blueprint'));
  });
  root.querySelector('#btn-print-report')?.addEventListener('click', () => {
    // The global print stylesheet targets the Snapshot modal; this flag prints the Action Plan page instead.
    document.body.classList.add('print-view');
    const done = () => { document.body.classList.remove('print-view'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  });
  root.querySelector('#btn-save-version')?.addEventListener('click', () => {
    const label = root.querySelector('#version-label').value.trim() || 'Manual save';
    if (sc) saveVersion(sc.id, plan, label);
    renderActionPlanView(root, store);
  });
  root.querySelectorAll('[data-cmp-ver]').forEach((b) => b.addEventListener('click', () => {
    compareVersionId = b.getAttribute('data-cmp-ver');
    renderActionPlanView(root, store);
  }));
  root.querySelectorAll('[data-del-ver]').forEach((b) => b.addEventListener('click', () => {
    deleteVersion(sc.id, b.getAttribute('data-del-ver'));
    if (compareVersionId === b.getAttribute('data-del-ver')) compareVersionId = null;
    renderActionPlanView(root, store);
  }));
  root.querySelectorAll('[data-restore-ver]').forEach((b) => b.addEventListener('click', () => {
    const v = getVersion(sc.id, b.getAttribute('data-restore-ver'));
    if (!v || !confirm(`Restore the version saved ${new Date(v.ts).toLocaleString()}? Your current plan is snapshotted first.`)) return;
    saveVersion(sc.id, plan, 'Before restore');
    const restored = migratePlanSchema(v.plan);
    store.mutateActivePlan((p) => {
      for (const k of Object.keys(p)) delete p[k];
      Object.assign(p, restored);
    }, { immediate: true, skipVersion: true });
  }));
  root.querySelector('#attr-metric')?.addEventListener('change', (e) => {
    attributionMetric = e.target.value;
    renderActionPlanView(root, store);
  });
}

function renderWaterfall(a) {
  const rows = [{ label: `Version: ${a.version.label}`, value: a.start, kind: 'total' }];
  for (const st of a.steps) rows.push({ label: st.label, value: st.delta, kind: 'delta' });
  if (Math.abs(a.residual) > 1) rows.push({ label: 'Interaction / rounding', value: a.residual, kind: 'delta' });
  rows.push({ label: 'Current plan', value: a.end, kind: 'total' });
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const better = (d) => (a.metric === 'taxReal' ? d < 0 : d > 0);
  return `
    <div class="waterfall">
      ${rows.map((r) => {
        const w = Math.max(2, Math.round((Math.abs(r.value) / maxAbs) * 100));
        const cls = r.kind === 'total' ? 'wf-total' : better(r.value) ? 'wf-good' : r.value === 0 ? 'wf-zero' : 'wf-bad';
        const txt = r.kind === 'total' ? fmtCompact(r.value) : `${r.value >= 0 ? '+' : '−'}${fmtCompact(Math.abs(r.value))}`;
        return `<div class="wf-row"><div class="wf-label">${esc(r.label)}</div><div class="wf-bar-wrap"><div class="wf-bar ${cls}" style="width:${w}%"></div></div><div class="wf-val">${esc(txt)}</div></div>`;
      }).join('')}
      ${a.steps.length ? '' : '<p class="muted-sm">No differences between this version and the current plan.</p>'}
    </div>`;
}
