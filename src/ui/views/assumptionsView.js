import { esc, fmtMoney, fmtCompact } from '../format.js';
import {
  getTablesMeta,
  getActiveBaseYear,
  getLatestTaxYear,
  getAvailableTaxYears,
  resolvePlanStartYear,
  getTaxPackStatus,
} from '../../data/taxTables2026.js';
import { MARKET_ASSUMPTIONS } from '../../data/historicalReturns.js';
import { MC_RETURN_MODELS } from '../../engine/monteCarlo.js';
import { parseAccountsCsv } from '../../engine/insights.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { termInfoBtn } from '../termGlossary.js';

let csvPreview = null;

// Generic path helpers: data-path="portfolio.dividendYield"
function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

function numField(plan, path, label, hint = '', attrs = '') {
  const v = getPath(plan, path);
  return `<div class="field"><label>${esc(label)}</label><input type="number" data-path="${path}" data-kind="num" value="${esc(v ?? '')}" ${attrs} />${hint ? `<span class="field-hint">${hint}</span>` : ''}</div>`;
}
function selectField(plan, path, label, options, hint = '') {
  const v = String(getPath(plan, path) ?? '');
  return `<div class="field"><label>${esc(label)}</label><select data-path="${path}" data-kind="str">${options
    .map((o) => `<option value="${esc(o.value)}" ${String(o.value) === v ? 'selected' : ''}>${esc(o.label)}</option>`)
    .join('')}</select>${hint ? `<span class="field-hint">${hint}</span>` : ''}</div>`;
}
function checkField(plan, path, label) {
  return `<label class="check-row"><input type="checkbox" data-path="${path}" data-kind="bool" ${getPath(plan, path) ? 'checked' : ''} /> ${label}</label>`;
}

export function renderAssumptionsView(root, store, opts = {}) {
  const plan = store.activePlan;
  const embedded = Boolean(opts.embedded);
  const isStreamlined = store.uxMode !== 'classic';
  const isAdv = !isStreamlined || store.detailLevel === 'advanced';
  const hh = plan.household;
  const pName = esc(hh.primary.name || 'Primary');
  const sName = esc(hh.spouse?.name || 'Spouse');
  const M = MARKET_ASSUMPTIONS;
  const meta = getTablesMeta();
  const availYears = getAvailableTaxYears();
  const detectedYear = getActiveBaseYear();
  const effectiveStartYear = resolvePlanStartYear(plan);
  const latestTaxYear = getLatestTaxYear();
  const packStatus = getTaxPackStatus();
  const isStaleYear = effectiveStartYear > latestTaxYear;
  const statusLabel = packStatus.source === 'network'
    ? 'Live verified'
    : packStatus.source === 'cache'
      ? 'Cached offline'
      : 'Bundled offline';
  const taxYearOptions = [
    { value: 'auto', label: `Auto (detected ${detectedYear})` },
    ...availYears.map((y) => ({
      value: String(y),
      label: `${y} IRS & state rules${y === detectedYear ? ' (current year)' : ''}`,
    })),
  ];
  const annuities = plan.annuities || [];
  const mc = store.getCachedMc();
  const demo = getDemoVideoForView('assumptions');

  const advancedModelFields = `
    <div class="form-grid-2">
      ${numField(plan, 'portfolio.dividendYield', 'Taxable dividend yield (%)', 'Qualified dividends taxed every year.', 'step="0.1" min="0" max="8"')}
      ${numField(plan, 'portfolio.bondYield', 'Taxable bond interest yield (%)', 'Taxed every year as ordinary income.', 'step="0.1" min="0" max="10"')}
      ${selectField(plan, 'portfolio.mcReturnModel', 'Monte Carlo return model', MC_RETURN_MODELS.map((m) => ({ value: m.id, label: m.label })))}
      ${selectField(plan, 'household.longevityMode', 'Longevity in Monte Carlo', [
        { value: 'fixed', label: 'Fixed — live to planned ages' },
        { value: 'stochastic', label: 'Stochastic — Gompertz mortality' },
      ], 'Stochastic: ~25% of trials outlive each planned age (and some die earlier).')}
      ${numField(plan, 'portfolio.returnShift', 'Return shift (decimal, e.g. -0.01)', 'Stress-test lower or higher returns on every year.', 'step="0.0025" min="-0.05" max="0.05"')}
    </div>`;

  const advancedTaxFields = `
    <div class="form-grid-2">
      ${numField(plan, 'strategy.ssHaircutPct', 'Social Security cut (%)', 'Trustees project ~23% if Congress does nothing.', 'step="1" min="0" max="50"')}
      ${numField(plan, 'strategy.ssHaircutYear', 'Cut starts in year', '', 'step="1" min="2027" max="2045"')}
      ${numField(plan, 'strategy.ssColaRate', 'Custom SS COLA (decimal, e.g. 0.02)', 'Applied post-claim only when Custom COLA is selected.', 'step="0.002" min="0" max="0.08"')}
      ${numField(plan, 'accounts.rothBasisPct', 'Roth balance that is contributions (%)', `Withdrawable any time tax- &amp; penalty-free. ${termInfoBtn('term-roth-basis', 'Explain Roth contribution basis & 5-year clock')}`, 'step="1" min="0" max="100"')}
      ${numField(plan, 'accounts.jointSplitPrimaryPct', `"Joint" IRA/Roth attributed to ${pName} (%)`, 'Drives per-owner RMD and 59½ timing.', 'step="5" min="0" max="100"')}
    </div>
    ${checkField(plan, 'strategy.ltcgHarvest', `Harvest gains in the 0% federal LTCG bracket each year (skipped on ACA, capped below IRMAA) ${termInfoBtn('term-ltcg-harvest', 'Explain 0% LTCG Gain Harvesting')}`)}
    <h3 style="margin:14px 0 6px;font-size:14px">Early-access rules (before 59½) ${termInfoBtn('term-rule-55', 'Explain Rule of 55')} ${termInfoBtn('term-sepp-72t', 'Explain 72(t) SEPP')}</h3>
    <div class="form-grid-2">
      <div>${checkField(plan, 'household.primary.ruleOf55', `${pName}: Rule of 55 (left employer at 55+)`)}
        ${numField(plan, 'household.primary.sepp72tAnnual', `${pName}: 72(t) SEPP $/yr`, '', 'step="1000" min="0"')}</div>
      ${hh.includeSpouse ? `<div>${checkField(plan, 'household.spouse.ruleOf55', `${sName}: Rule of 55 (left employer at 55+)`)}
        ${numField(plan, 'household.spouse.sepp72tAnnual', `${sName}: 72(t) SEPP $/yr`, '', 'step="1000" min="0"')}</div>` : ''}
    </div>`;

  const limitationsBody = `
      <div class="grid-2">
        <div>
          <h3 style="font-size:14px;margin:0 0 6px">Data sources</h3>
          <ul class="muted-list">
            <li>Projection starts in <strong>${effectiveStartYear}</strong> (Tax-pack source: <strong>${esc(statusLabel)}</strong>); published JSON rules through <strong>${latestTaxYear}</strong>, later years indexed by your inflation assumption.</li>
            ${meta.map((m) => `<li><strong>${m.year} tables</strong> (verified ${esc(m.verifiedOn)}): ${m.sources.map(esc).join('; ')}</li>`).join('')}
            <li>Historical returns 1928–2025: Damodaran (NYU Stern) S&amp;P 500, 10-yr Treasury/Baa bonds, T-bills; BLS CPI-U.</li>
          </ul>
          <h3 style="font-size:14px;margin:12px 0 6px">Capital-market assumptions (nominal)</h3>
          <ul class="muted-list">
            <li>Stocks ${(M.equity.nominalMean * 100).toFixed(1)}% average, ${(M.equity.stdDev * 100).toFixed(1)}% volatility · Bonds ${(M.bond.nominalMean * 100).toFixed(1)}% / ${(M.bond.stdDev * 100).toFixed(1)}% · Cash ${(M.cash.nominalMean * 100).toFixed(1)}%</li>
            <li>Inflation ${(Number(plan.expenses.inflationRate) * 100).toFixed(1)}% (yours), healthcare ${(Number(plan.expenses.healthcareInflation) * 100).toFixed(1)}%</li>
            <li>The deterministic tables use the ${plan.portfolio.projectionBasis === 'average' ? '<strong>average</strong> (optimistic)' : '<strong>median</strong>'} return path; Monte Carlo samples full return distributions.</li>
          </ul>
        </div>
        <div>
          <h3 style="font-size:14px;margin:0 0 6px">Modeled</h3>
          <ul class="muted-list">
            <li>Federal brackets, LTCG 0/15/20 stacking, NIIT, OBBBA senior deduction, SS taxation, state income tax with retirement exclusions, CA early-distribution tax</li>
            <li>10% early-withdrawal penalty, Rule of 55, 72(t), Roth contribution/conversion ordering &amp; 5-year clocks, HSA rules</li>
            <li>Per-owner RMDs (SECURE 2.0 ages), QCDs, spousal rollover, survivor filing (QSS), IRMAA 2-yr look-back, ACA age-rated premiums &amp; 400% FPL cliff</li>
            <li>Dividends/interest taxed yearly, cost basis, rental depreciation &amp; recapture, home-sale exclusion, federal &amp; state estate tax, SECURE 10-year heir taxes</li>
          </ul>
          <h3 style="font-size:14px;margin:12px 0 6px">Not modeled / simplified</h3>
          <ul class="muted-list">
            <li>Itemized deductions (standard deduction assumed), AMT, state-specific SS taxation details, local/city taxes</li>
            <li>Tax-loss harvesting, wash sales, fund-level capital-gain distributions, foreign tax credits</li>
            <li>Mid-year timing (all flows annual), exact Medicare Part D plan costs, long-term-care insurance underwriting</li>
            <li>Future law changes beyond the selected scenario. <strong>This is an educational planning tool, not tax, legal or investment advice</strong> — confirm material decisions with a CPA/CFP.</li>
          </ul>
        </div>
      </div>`;

  root.innerHTML = `
    ${
      embedded
        ? ''
        : `
    <div class="view-header">
      <div>
        <h1 class="view-title">Assumptions &amp; Model Settings</h1>
        <p class="view-subtitle">Every number Meridian produces depends on these settings. Review them, then read the limitations below before acting on any result.</p>
      </div>
      <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" data-demo-key="${esc(demo.key)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
    </div>`
    }

    <div class="grid-2">
      <div class="card" data-help="card-model-settings">
        <div class="card-header"><div>
          <h2 class="card-title">Projection &amp; Monte Carlo Model <span class="hh-q">?</span></h2>
          <p class="card-subtitle">How returns are projected for the deterministic year-by-year tables and for the probability-of-success simulation.</p>
        </div></div>
        <div class="form-grid-2">
          ${selectField(plan, 'portfolio.projectionBasis', 'Deterministic return path', [
            { value: 'median', label: 'Median path (recommended)' },
            { value: 'average', label: 'Average path (optimistic)' },
          ], 'Median = 50th-percentile compound growth (arithmetic mean − ½σ²).')}
          ${selectField(plan, 'portfolio.assetLocation', 'Asset location', [
            { value: 'uniform', label: 'Same mix in every account' },
            { value: 'tax_efficient', label: 'Tax-efficient (stocks in Roth, bonds in IRA)' },
          ])}
          ${numField(plan, 'portfolio.mcTrials', 'Monte Carlo trials', 'Each trial re-runs the full tax engine (runs in the background).', 'step="100" min="100" max="2000"')}
        </div>
        ${
          isStreamlined
            ? `<details class="ux-drawer" style="margin-top:10px" ${isAdv ? 'open' : ''}>
                <summary>Advanced Return, Dividend &amp; Mortality Model Settings</summary>
                <div class="ux-drawer-body">${advancedModelFields}</div>
              </details>`
            : `<div style="margin-top:10px">${advancedModelFields}</div>`
        }
        <div class="callout" style="margin-top:12px">
          <strong>Current result:</strong> ${mc.provisional ? 'refining in background…' : `${mc.successRate}% success`}
          (95% confidence ${esc(String(mc.successCi95?.[0] ?? '–'))}–${esc(String(mc.successCi95?.[1] ?? '–'))}%, ${mc.trials} trials, ${esc(mc.model || 'normal')} model${mc.stochasticLongevity ? ', stochastic longevity' : ''}).
          ${mc.spendingCutProbabilityPct ? `Spending cuts triggered in ${mc.spendingCutProbabilityPct}% of trials.` : ''}
        </div>
      </div>

      <div class="card" data-help="card-tax-rules">
        <div class="card-header"><div>
          <h2 class="card-title">Tax, Social Security &amp; Healthcare Rules <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Policy risks and rules that change how much of your money you keep.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge" id="tax-pack-status-badge" title="Tax-rule packs loaded (${availYears.join(', ')})">${esc(statusLabel)} · ${availYears[0]}–${latestTaxYear}</span>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-refresh-tax-packs">↻ Check Tax Updates</button>
        </div></div>
        <div class="v2-tax-fresh-grid">
          <div class="v2-tax-fresh-box">
            <strong>IRS Federal Release Cadence</strong>
            <div class="muted-sm">Published annually every <strong>October</strong> for the upcoming tax year (Rev. Proc. brackets &amp; CMS IRMAA).</div>
          </div>
          <div class="v2-tax-fresh-box">
            <strong>California FTB &amp; Auto-Refresh</strong>
            <div class="muted-sm">CA FTB brackets release ~8–10 months later (following autumn). Auto-polls <code>tax-rules/index.json</code> on launch + every 6h${packStatus.lastCheckedAt ? ` · Last checked: ${esc(String(packStatus.lastCheckedAt).slice(0, 16).replace('T', ' '))} UTC` : ''}.</div>
          </div>
        </div>
        ${isStaleYear ? `
        <div class="callout callout-warn" style="margin:0 0 12px;padding:10px 12px;border-radius:8px;font-size:13px">
          <strong>Heads up:</strong> Calendar year is <strong>${effectiveStartYear}</strong>, while verified IRS/state tables currently extend through <strong>${latestTaxYear}</strong>. Brackets and deductions are automatically CPI-indexed from ${latestTaxYear}; click <em>Check for Tax Updates</em> once ${effectiveStartYear} tables are published.
        </div>` : ''}
        <div class="form-grid-2">
          ${selectField(plan, 'strategy.taxYearMode', 'Starting tax-year rules', taxYearOptions)}
          ${selectField(plan, 'strategy.taxLawScenario', 'Future federal tax law', [
            { value: 'current', label: 'Current law (OBBBA brackets permanent)' },
            { value: 'higher_rates', label: 'Higher rates: +3 pts from 2030' },
          ])}
          ${selectField(plan, 'strategy.ssColaMode', 'Social Security COLA', [
            { value: 'cpi', label: 'Match CPI inflation (Statutory SSA COLA)' },
            { value: 'custom', label: 'Custom annual COLA rate' },
          ], 'CPI-linked keeps Today’s $ flat while Future $ increases with CPI.')}
          ${numField(plan, 'strategy.acaBenchmark40Monthly', 'ACA benchmark silver, age 40 ($/mo)', 'Look up your county on healthcare.gov; engine age-rates it.', 'step="5" min="250" max="1500"')}
        </div>
        ${
          isStreamlined
            ? `<details class="ux-drawer" style="margin-top:10px" ${isAdv ? 'open' : ''}>
                <summary>Advanced Social Security Cut, 0% Gain Harvesting &amp; Pre-59½ Rules</summary>
                <div class="ux-drawer-body">${advancedTaxFields}</div>
              </details>`
            : `<div style="margin-top:10px">${advancedTaxFields}</div>`
        }
      </div>
    </div>

    <div class="card" data-help="card-annuities">
      <div class="card-header"><div>
        <h2 class="card-title">Guaranteed Income Floors: Pensions, SPIAs &amp; TIPS Ladders <span class="hh-q">?</span></h2>
        <p class="card-subtitle">Payments start at the owner's start age. Amounts are first-year payments in today's dollars. Survivor % continues to the spouse after the owner dies.</p>
      </div>
      <button type="button" class="btn btn-secondary btn-xs" id="btn-add-annuity">+ Add income floor</button></div>
      ${annuities.length ? `
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Name</th><th>Type</th><th>Owner</th><th>Annual $</th><th>Start age</th><th>End age</th><th>COLA</th><th>Survivor %</th><th>Taxable %</th><th>Purchase $</th><th>Paid from</th><th></th></tr></thead>
        <tbody>
          ${annuities.map((a, i) => `
            <tr>
              <td><input class="input-inline" data-ann="${i}" data-field="name" value="${esc(a.name || '')}" /></td>
              <td><select class="input-inline" data-ann="${i}" data-field="type">
                ${[['pension', 'Pension'], ['spia', 'SPIA annuity'], ['tips_ladder', 'TIPS ladder']].map(([v, l]) => `<option value="${v}" ${a.type === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select></td>
              <td><select class="input-inline" data-ann="${i}" data-field="owner">
                <option value="Primary" ${a.owner !== 'Spouse' ? 'selected' : ''}>${pName}</option>
                ${hh.includeSpouse ? `<option value="Spouse" ${a.owner === 'Spouse' ? 'selected' : ''}>${sName}</option>` : ''}
              </select></td>
              <td><input class="input-inline" style="width:96px" type="number" step="1000" data-ann-num="${i}" data-field="annual" value="${Number(a.annual) || 0}" /></td>
              <td><input class="input-inline" style="width:60px" type="number" data-ann-num="${i}" data-field="startAge" value="${Number(a.startAge) || 65}" /></td>
              <td><input class="input-inline" style="width:60px" type="number" data-ann-num="${i}" data-field="endAge" value="${Number(a.endAge) || 0}" title="0 = for life" /></td>
              <td><select class="input-inline" data-ann="${i}" data-field="cola">
                ${[['0', 'None'], ['0.02', '2%'], ['0.03', '3%'], ['cpi', 'CPI-linked']].map(([v, l]) => `<option value="${v}" ${String(a.cola ?? '0') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select></td>
              <td><input class="input-inline" style="width:56px" type="number" min="0" max="100" data-ann-num="${i}" data-field="survivorPct" value="${Number(a.survivorPct) || 0}" /></td>
              <td><input class="input-inline" style="width:56px" type="number" min="0" max="100" data-ann-num="${i}" data-field="taxablePct" value="${a.taxablePct ?? 100}" /></td>
              <td><input class="input-inline" style="width:96px" type="number" step="5000" data-ann-num="${i}" data-field="purchasePrice" value="${Number(a.purchasePrice) || 0}" /></td>
              <td><select class="input-inline" data-ann="${i}" data-field="fundFrom">
                ${[['cash', 'Cash'], ['brokerage', 'Brokerage'], ['preTax', 'IRA (qualified)']].map(([v, l]) => `<option value="${v}" ${(a.fundFrom || 'cash') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select></td>
              <td><button type="button" class="btn btn-xs btn-danger-soft" data-del-ann="${i}">Remove</button></td>
            </tr>`).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td>Total (${annuities.length})</td>
            <td>—</td>
            <td>—</td>
            <td>${esc(fmtMoney(annuities.reduce((s, a) => s + (Number(a.annual) || 0), 0)))}</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>—</td>
            <td>${esc(fmtMoney(annuities.reduce((s, a) => s + (Number(a.purchasePrice) || 0), 0)))}</td>
            <td>—</td>
            <td>—</td>
          </tr>
        </tfoot>
      </table></div>` : '<p class="muted-sm">No pensions or annuities yet. Adding a guaranteed floor (e.g. a SPIA bought at 70 or a 10-year TIPS ladder) can raise safe spending and cut sequence risk.</p>'}
      <p class="muted-sm" style="margin-top:8px">Tips: employer pensions and annuities bought inside an IRA are 100% taxable. A non-qualified SPIA's taxable share is roughly 30–60% (exclusion ratio on your statement). For a TIPS ladder use CPI-linked, End age = last rung, Taxable ≈ 25%.</p>
    </div>

    <div class="card" data-help="card-csv-import">
      <div class="card-header"><div>
        <h2 class="card-title">Import Balances from a Brokerage CSV <span class="hh-q">?</span></h2>
        <p class="card-subtitle">Upload an account-summary export (Fidelity, Schwab, Vanguard, Empower, Monarch…). Nothing leaves your browser. Rows are classified by account name/type into Pre-Tax, Roth, Brokerage, Cash and HSA.</p>
      </div></div>
      <input type="file" id="csv-accounts-file" accept=".csv,text/csv" />
      ${csvPreview ? `
        <div class="table-wrap" style="margin-top:10px"><table class="data-table">
          <thead><tr><th>Account</th><th>Type</th><th class="num">Balance</th><th>Bucket</th></tr></thead>
          <tbody>${csvPreview.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td class="num">${esc(fmtMoney(r.balance))}</td><td><span class="badge">${esc(r.bucket)}</span></td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Total (${csvPreview.rows.length} accounts)</td><td>—</td><td class="num">${esc(fmtMoney(csvPreview.rows.reduce((s, r) => s + (Number(r.balance) || 0), 0)))}</td><td>—</td></tr></tfoot>
        </table></div>
        <p style="margin:8px 0"><strong>Totals:</strong> ${Object.entries(csvPreview.totals).map(([k, v]) => `${esc(k)} ${esc(fmtCompact(v))}`).join(' · ')}</p>
        <div class="btn-row"><button type="button" class="btn btn-primary" id="btn-apply-csv">Replace bucket totals with these</button>
        <button type="button" class="btn btn-secondary" id="btn-cancel-csv">Cancel</button></div>` : ''}
    </div>

    <div class="card" data-help="card-limitations" id="assumptions-limitations">
      <div class="card-header"><div>
        <h2 class="card-title">Assumptions &amp; Limitations <span class="hh-q">?</span></h2>
        <p class="card-subtitle">What the engine models, what it doesn't, and where the numbers come from.</p>
      </div></div>
      ${
        isStreamlined
          ? `<details class="ux-drawer" ${isAdv ? 'open' : ''}>
              <summary>Data Sources, Capital-Market Assumptions &amp; Model Limitations (${availYears[0]}–${latestTaxYear})</summary>
              <div class="ux-drawer-body">${limitationsBody}</div>
            </details>`
          : limitationsBody
      }
    </div>
  `;

  // Generic data-path bindings
  root.querySelectorAll('[data-path]').forEach((el) => {
    el.addEventListener('change', () => {
      const path = el.getAttribute('data-path');
      const kind = el.getAttribute('data-kind');
      let val;
      if (kind === 'bool') val = el.checked;
      else if (kind === 'num') {
        val = Number(el.value);
        if (!Number.isFinite(val)) return;
        const min = el.getAttribute('min');
        const max = el.getAttribute('max');
        if (min != null && val < Number(min)) val = Number(min);
        if (max != null && val > Number(max)) val = Number(max);
      } else val = el.value;
      store.mutateActivePlan((p) => setPath(p, path, val), { immediate: true });
    });
  });

  root.querySelector('#btn-add-annuity')?.addEventListener('click', () => {
    store.mutateActivePlan((p) => {
      p.annuities = p.annuities || [];
      p.annuities.push({ id: `ann_${Date.now()}`, name: 'New income floor', type: 'spia', owner: 'Primary', annual: 20000, startAge: 70, endAge: 0, cola: '0', survivorPct: 100, taxablePct: 100, purchasePrice: 0, fundFrom: 'preTax' });
    }, { immediate: true });
  });
  root.querySelectorAll('[data-ann]').forEach((el) => {
    el.addEventListener('change', () => {
      const i = Number(el.getAttribute('data-ann'));
      const f = el.getAttribute('data-field');
      store.mutateActivePlan((p) => { p.annuities[i][f] = el.value; }, { immediate: true });
    });
  });
  root.querySelectorAll('[data-ann-num]').forEach((el) => {
    el.addEventListener('change', () => {
      const i = Number(el.getAttribute('data-ann-num'));
      const f = el.getAttribute('data-field');
      store.mutateActivePlan((p) => { p.annuities[i][f] = Number(el.value) || 0; }, { immediate: true });
    });
  });
  root.querySelectorAll('[data-del-ann]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.getAttribute('data-del-ann'));
      store.mutateActivePlan((p) => { p.annuities.splice(i, 1); }, { immediate: true });
    });
  });

  root.querySelector('#csv-accounts-file')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    csvPreview = parseAccountsCsv(await f.text());
    if (!csvPreview.rows.length) {
      csvPreview = null;
      alert('No account rows with balances were found in that CSV.');
    }
    renderAssumptionsView(root, store);
  });
  root.querySelector('#btn-cancel-csv')?.addEventListener('click', () => {
    csvPreview = null;
    renderAssumptionsView(root, store);
  });
  root.querySelector('#btn-apply-csv')?.addEventListener('click', () => {
    const t = csvPreview.totals;
    csvPreview = null;
    store.mutateActivePlan((p) => {
      p.accounts.preTax = Math.round(t.preTax);
      p.accounts.roth = Math.round(t.roth);
      p.accounts.brokerage = Math.round(t.brokerage);
      p.accounts.cash = Math.round(t.cash);
      p.accounts.hsa = Math.round(t.hsa);
      p.accounts.snapshotDate = new Date().toISOString().slice(0, 10);
    }, { immediate: true });
  });

  root.querySelector('#btn-refresh-tax-packs')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      const res = await store.refreshTaxPacks?.(true);
      btn.textContent = res?.updated ? 'Updated!' : 'Up to date';
      setTimeout(() => renderAssumptionsView(root, store), 700);
    } catch {
      btn.textContent = 'Offline fallback';
      btn.disabled = false;
    }
  });
}
