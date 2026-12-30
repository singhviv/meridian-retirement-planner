import { esc, fmtCompact } from '../format.js';
import { buildSensitivityTornado, optimizeRothConversions, analyzeWidowPenalty, compareTaxLawScenarios } from '../../engine/insights.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { termInfoBtn } from '../termGlossary.js';

let tornadoMetric = 'heirReal';
let optimizerResult = null;
let optimizerKey = '';
let optimizerObjective = 'heir';
let widowDeceased = 'spouse';
let widowCustomAge = null;
const memo = new Map();
function cached(tag, plan, fn) {
  const k = tag + JSON.stringify(plan);
  if (!memo.has(k)) {
    if (memo.size > 20) memo.clear();
    memo.set(k, fn());
  }
  return memo.get(k);
}

const SRC_LABEL = { brokerage: 'taxes paid from Brokerage', ira: 'taxes withheld from IRA' };

export function renderInsightsView(root, store) {
  const plan = store.activePlan;
  const demo = getDemoVideoForView('insights');
  const planKey = JSON.stringify(plan);
  if (optimizerKey !== planKey) optimizerResult = null;
  const tor = cached(`tor:${tornadoMetric}`, plan, () => buildSensitivityTornado(plan, tornadoMetric));
  const widow = cached(`widow:${widowDeceased}:${widowCustomAge ?? 'auto'}`, plan, () =>
    analyzeWidowPenalty(plan, { deathAge: widowCustomAge, deceased: widowDeceased })
  );
  const taxLaw = cached('taxlaw', plan, () => compareTaxLawScenarios(plan));
  const maxAbs = Math.max(1, ...tor.bars.flatMap((b) => [Math.abs(b.low), Math.abs(b.high)]));
  const metricLabel = { heirReal: "heirs' after-tax inheritance", endingReal: 'ending portfolio', taxReal: 'lifetime taxes' }[tornadoMetric];
  const curPolicy = plan.strategy?.rothPolicy || 'none';

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Insights: Sensitivity, Roth Optimizer &amp; Survivor Risk</h1>
        <p class="view-subtitle">Find out which assumptions matter most, search hundreds of Roth conversion strategies, and see what happens to the survivor's taxes.</p>
      </div>
      <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" data-demo-key="${esc(demo.key)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
    </div>

    <div class="card" data-help="card-tornado">
      <div class="card-header"><div>
        <h2 class="card-title">Sensitivity tornado <span class="hh-q">?</span></h2>
        <p class="card-subtitle">Change in ${esc(metricLabel)} (today's $) when one assumption moves while everything else stays put. Base: <strong>${esc(fmtCompact(tor.base))}</strong>.</p>
      </div>
      <select id="tornado-metric" class="input-inline">
        <option value="heirReal" ${tornadoMetric === 'heirReal' ? 'selected' : ''}>Heir inheritance</option>
        <option value="endingReal" ${tornadoMetric === 'endingReal' ? 'selected' : ''}>Ending portfolio</option>
        <option value="taxReal" ${tornadoMetric === 'taxReal' ? 'selected' : ''}>Lifetime taxes</option>
      </select></div>
      <div class="tornado">
        <div class="tornado-legend muted-sm"><span>◀ downside case</span><span>upside case ▶</span></div>
        ${tor.bars.map((b) => {
          const lw = Math.round((Math.abs(Math.min(b.low, b.high, 0)) / maxAbs) * 50);
          const rw = Math.round((Math.max(b.low, b.high, 0) / maxAbs) * 50);
          const worse = tornadoMetric === 'taxReal' ? Math.max(b.low, b.high) : Math.min(b.low, b.high);
          const better = tornadoMetric === 'taxReal' ? Math.min(b.low, b.high) : Math.max(b.low, b.high);
          return `<div class="tornado-row">
            <div class="tornado-label">${esc(b.label)}${!b.lowSurvived || !b.highSurvived ? ' <span class="badge badge-red">runs out</span>' : ''}</div>
            <div class="tornado-track">
              <div class="tornado-neg" style="width:${lw}%"></div><div class="tornado-axis"></div><div class="tornado-pos" style="width:${rw}%"></div>
            </div>
            <div class="tornado-val muted-sm">${esc(`${worse >= 0 ? '+' : '−'}${fmtCompact(Math.abs(worse))} / ${better >= 0 ? '+' : '−'}${fmtCompact(Math.abs(better))}`)}</div>
          </div>`;
        }).join('')}
      </div>
      <p class="muted-sm">Bars are sorted by impact. Focus planning energy (and safety margin) on the top 2–3 drivers.</p>
    </div>

    <div class="card" data-help="card-roth-optimizer">
      <div class="card-header"><div>
        <h2 class="card-title">Roth conversion optimizer <span class="hh-q">?</span></h2>
        <p class="card-subtitle">Searches every conversion policy × start age × end age × tax-payment source with the full tax engine, then confirms the top 3 with Monte Carlo.</p>
      </div>
      <div class="btn-row">
        <select id="opt-objective" class="input-inline">
          <option value="heir" ${optimizerObjective === 'heir' ? 'selected' : ''}>Maximize heirs' after-tax inheritance</option>
          <option value="tax" ${optimizerObjective === 'tax' ? 'selected' : ''}>Minimize lifetime taxes + IRMAA</option>
        </select>
        <button type="button" class="btn btn-primary btn-xs" id="btn-run-optimizer">Run optimizer</button>
      </div></div>
      ${optimizerResult ? `
        <p>Evaluated <strong>${optimizerResult.evaluated}</strong> strategies. Your current setting (${esc(optimizerResult.current.policy)}, ages ${esc(String(optimizerResult.current.startAge))}–${esc(String(optimizerResult.current.endAge))}) leaves heirs <strong>${esc(fmtCompact(optimizerResult.current.heirReal))}</strong> with lifetime taxes of <strong>${esc(fmtCompact(optimizerResult.current.taxReal))}</strong>.</p>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>#</th><th>Strategy</th><th class="num">Heirs (after tax)</th><th class="num">Lifetime tax + IRMAA</th><th class="num">MC success</th><th></th></tr></thead>
          <tbody>${optimizerResult.top.map((r, i) => `<tr>
            <td>${i + 1}</td>
            <td><strong>${esc(r.policyName)}</strong><div class="muted-sm">Ages ${r.startAge}–${r.endAge}, ${esc(SRC_LABEL[r.taxSource] || r.taxSource)}</div></td>
            <td class="num">${esc(fmtCompact(r.heirReal))} <span class="muted-sm">(${r.heirReal - optimizerResult.current.heirReal >= 0 ? '+' : '−'}${esc(fmtCompact(Math.abs(r.heirReal - optimizerResult.current.heirReal)))})</span></td>
            <td class="num">${esc(fmtCompact(r.taxReal))}</td>
            <td class="num">${r.mcSuccess}%</td>
            <td><button type="button" class="btn btn-xs btn-secondary" data-apply-opt="${i}" ${store.canEdit ? '' : 'disabled'}>Apply</button></td>
          </tr>`).join('')}</tbody>
        </table></div>
        <p class="muted-sm">Deterministic ranking on the ${esc(plan.portfolio?.projectionBasis || 'median')} path; differences under ~2% are within modeling noise. Conversions are irreversible — sanity-check this year's amount on the Action Plan page.</p>`
        : '<p class="muted-sm">Click <em>Run optimizer</em> (takes about a second).</p>'}
    </div>

    <div class="grid-2">
      <div class="card" data-help="card-widow-penalty">
        <div class="card-header"><div>
          <h2 class="card-title">Widow(er)'s tax penalty ${termInfoBtn('term-widow-trap', "Explain Widow's Tax Trap")} <span class="hh-q">?</span></h2>
          <p class="card-subtitle">${widow.applicable ? `If ${esc(widow.deceasedName)} dies at ${esc(plan.household.primary?.name || 'Primary')} age ${widow.deathAge}, ${esc(widow.survivorName)} shifts to Single brackets &amp; half the IRMAA threshold.` : 'Applies to married households.'}</p>
        </div></div>
        ${widow.applicable ? `
        <div class="v2-slider-row">
          <div class="field" style="min-width:140px;flex:0 0 auto">
            <label for="widow-deceased">Early Death Test</label>
            <select id="widow-deceased" class="input-inline">
              <option value="spouse" ${widow.deceased === 'spouse' ? 'selected' : ''}>${esc(plan.household.spouse?.name || 'Spouse')} passes early</option>
              <option value="primary" ${widow.deceased === 'primary' ? 'selected' : ''}>${esc(plan.household.primary?.name || 'Primary')} passes early</option>
            </select>
          </div>
          <div class="field" style="flex:1;min-width:190px">
            <label for="widow-age-slider">Test Death Age (${esc(plan.household.primary?.name || 'Primary')} Age: <strong>${widow.deathAge}</strong>)</label>
            <input id="widow-age-slider" type="range" min="55" max="90" step="1" value="${widow.deathAge}" />
          </div>
        </div>
        <div class="table-wrap"><table class="data-table compact">
          <thead><tr><th>Conversion policy</th><th class="num">Survivor avg. marginal</th><th class="num">IRMAA years</th><th class="num">Heirs (widow case)</th></tr></thead>
          <tbody>${widow.rows.map((r) => `<tr ${r.policy === curPolicy ? 'style="font-weight:600"' : ''}>
            <td>${esc(r.policyName)}${r.policy === curPolicy ? ' <span class="badge">current</span>' : ''}${r.policy === widow.best.policy ? ' <span class="badge badge-green">best</span>' : ''}</td>
            <td class="num">${r.survivorAvgMarginalPct}%</td><td class="num">${r.survivorIrmaaYears}</td><td class="num">${esc(fmtCompact(r.widowHeirReal))}</td></tr>`).join('')}</tbody>
        </table></div>
        <p class="muted-sm">Drag the slider to test early spouse loss (e.g. Age 62 vs. 75). Converting more pre-tax IRA dollars while both file jointly protects the survivor from Single-filer bracket compression.</p>` : ''}
      </div>

      <div class="card" data-help="card-tax-law">
        <div class="card-header"><div>
          <h2 class="card-title">Tax-law risk: what if rates rise in 2030? ${termInfoBtn('term-obbba-senior', 'Explain OBBBA & 2029/2030 tax-law risk')} <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Heirs' inheritance under current law vs. every bracket above 10% rising 3 points from 2030.</p>
        </div></div>
        <div class="table-wrap"><table class="data-table compact">
          <thead><tr><th>Conversion policy</th><th class="num">Current law</th><th class="num">Higher rates</th><th class="num">Loss</th></tr></thead>
          <tbody>${taxLaw.map((r) => `<tr ${r.policy === curPolicy ? 'style="font-weight:600"' : ''}>
            <td>${esc(r.policyName)}</td><td class="num">${esc(fmtCompact(r.currentHeirReal))}</td><td class="num">${esc(fmtCompact(r.higherHeirReal))}</td><td class="num">−${esc(fmtCompact(r.heirLossReal))}</td></tr>`).join('')}</tbody>
        </table></div>
        <p class="muted-sm">A strategy whose loss is small is robust to tax-law changes.</p>
      </div>
    </div>
  `;

  root.querySelector('#tornado-metric')?.addEventListener('change', (e) => {
    tornadoMetric = e.target.value;
    renderInsightsView(root, store);
  });
  root.querySelector('#widow-deceased')?.addEventListener('change', (e) => {
    widowDeceased = e.target.value;
    renderInsightsView(root, store);
  });
  root.querySelector('#widow-age-slider')?.addEventListener('input', (e) => {
    widowCustomAge = Number(e.target.value);
    renderInsightsView(root, store);
  });
  root.querySelector('#opt-objective')?.addEventListener('change', (e) => {
    optimizerObjective = e.target.value;
    optimizerResult = null;
  });
  root.querySelector('#btn-run-optimizer')?.addEventListener('click', (e) => {
    e.target.textContent = 'Running…';
    e.target.disabled = true;
    setTimeout(() => {
      optimizerResult = optimizeRothConversions(plan, { objective: optimizerObjective });
      optimizerKey = planKey;
      renderInsightsView(root, store);
    }, 30);
  });
  root.querySelectorAll('[data-apply-opt]').forEach((b) => b.addEventListener('click', () => {
    const r = optimizerResult.top[Number(b.getAttribute('data-apply-opt'))];
    store.mutateActivePlan((p) => {
      Object.assign(p.strategy, { rothPolicy: r.policy, rothStartAge: r.startAge, rothEndAge: r.endAge, rothTaxSource: r.taxSource });
    }, { immediate: true });
  }));
}
