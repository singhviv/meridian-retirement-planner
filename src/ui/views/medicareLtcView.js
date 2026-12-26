import { esc, fmtCompact, fmtMoney, displayFromNominal } from '../format.js';
import { analyzeMedicareBridge, analyzeLtcOptions } from '../../engine/optimizers.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';

export function renderMedicareLtcView(root, store) {
  const plan = store.activePlan;
  const dm = store.dollarMode;
  const demo = getDemoVideoForView('medicare');
  const base = store.getCachedMc().base;
  const bridge = analyzeMedicareBridge(plan, base);
  const ltc = analyzeLtcOptions(plan);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Medicare Bridge &amp; Long-Term Care</h1>
        <p class="view-subtitle">Bridge pre-65 healthcare gaps with 2026 ACA 400% FPL cliff monitoring, and stress-test a 3-year late-life LTC shock.</p>
      </div>
      <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
    </div>

    <div class="card" data-help="card-medicare-bridge">
      <div class="card-header">
        <div>
          <h2 class="card-title">Pre-65 Medicare Bridge Recommender <span class="hh-q">?</span></h2>
          <p class="card-subtitle">
            ${
              bridge.maxGapYears > 0
                ? `Detected <strong>${bridge.maxGapYears} pre-65 gap year(s)</strong> before Medicare eligibility at age 65. Select a bridge option below.`
                : 'Both spouses retire at or after age 65 — no pre-65 Medicare bridge gap.'
            }
          </p>
        </div>
        ${bridge.recommended ? `<span class="badge badge-green">Recommended: ${esc(bridge.recommended.name)}</span>` : ''}
      </div>

      <div class="strategy-grid">
        ${bridge.options
          .map(
            (opt) => `
          <button type="button" class="strategy-card ${plan.strategy.medicareBridge === opt.id ? 'selected' : ''}" data-pick-bridge="${opt.id}">
            <h4>
              <span>${esc(opt.name)}</span>
              ${bridge.recommended?.id === opt.id ? '<span class="badge badge-green">Best</span>' : ''}
            </h4>
            <div style="font-weight:700;color:var(--accent);margin-bottom:4px">Gap Healthcare: ${esc(fmtCompact(opt.totalGapHealthcareReal))}</div>
            <div class="muted-sm">${esc(opt.notes)}</div>
          </button>`
          )
          .join('')}
      </div>

      ${
        bridge.gapRows.length
          ? `
          <div class="sub-section">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
              <div>
                <h3 style="margin:0;font-size:14px">Pre-65 ACA 400% Federal Poverty Level Cliff Audit (2026 HHS Guidelines)</h3>
                <p class="muted-sm" style="margin:2px 0 0">Evaluated on <strong>true final MAGI</strong> (including Roth conversions, IRA/401k withdrawals &amp; realized capital gains). Family of 4 = $33,000 FPL → <strong>$132,000</strong> at 400%.</p>
              </div>
              <label class="check-row" style="background:var(--accent-soft);padding:6px 12px;border-radius:9px;border:1px solid var(--accent-border)">
                <input type="checkbox" id="aca-cliff-guard-toggle" ${plan.strategy.acaCliffGuard ? 'checked' : ''} />
                <strong>Cap Pre-65 Roth Conversions Under 400% FPL</strong>
              </label>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Year / Age</th>
                    <th class="num">HH Size</th>
                    <th class="num">400% FPL Cliff</th>
                    <th class="num">True Final MAGI</th>
                    <th class="num">% of FPL</th>
                    <th>ACA Subsidy Status</th>
                    <th class="num">Est. Annual Subsidy</th>
                    <th class="num">Total Healthcare</th>
                  </tr>
                </thead>
                <tbody>
                  ${bridge.gapRows
                    .map((r) => {
                      const sc = (v) => displayFromNominal(v, r.inflFactor, dm);
                      const tags = [
                        r.wdHsaShoebox > 0 ? `<span class="badge badge-purple" title="HSA Shoebox tax-free draw: ${esc(fmtMoney(sc(r.wdHsaShoebox)))}">HSA Shoebox</span>` : '',
                        r.wdHeloc > 0 ? `<span class="badge badge-blue" title="HELOC Bridge borrowed: ${esc(fmtMoney(sc(r.wdHeloc)))}">HELOC ${esc(fmtCompact(sc(r.wdHeloc)))}</span>` : '',
                      ].filter(Boolean).join(' ');
                      return `
                        <tr class="${r.acaOverCliff ? 'row-warn' : ''}">
                          <td><strong>${r.year}</strong> · Age ${r.age}</td>
                          <td class="num">${r.acaHouseholdSize || 2}</td>
                          <td class="num"><strong>${esc(fmtMoney(sc(r.acaFpl400 || 0)))}</strong></td>
                          <td class="num">${esc(fmtMoney(sc(r.magi)))}</td>
                          <td class="num"><strong>${Math.round(r.acaFplPct)}%</strong></td>
                          <td><span class="badge ${r.acaOverCliff ? 'badge-amber' : 'badge-green'}">${r.acaOverCliff ? 'Over 400% Cliff' : 'Subsidy Eligible'}</span> ${tags}</td>
                          <td class="num">${esc(fmtMoney(sc(r.acaSubsidy)))}</td>
                          <td class="num">${esc(fmtMoney(sc(r.healthcareTotal)))}</td>
                        </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>

            <div class="grid-2" style="margin-top:14px">
              <div class="callout" style="margin:0">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong>HSA “Receipt Shoebox” ($0-MAGI Bridge)</strong>
                  <span class="badge badge-purple">${esc(fmtMoney(plan.accounts.hsaShoeboxReceipts || 0))} Saved</span>
                </div>
                <p class="muted-sm" style="margin:6px 0 8px">
                  Unreimbursed medical receipts paid out-of-pocket while working can be pulled from your HSA before age 65 with <strong>$0 tax, $0 penalty, and $0 ACA MAGI</strong>.
                </p>
                <div class="field" style="max-width:260px">
                  <label for="med-hsa-shoebox">Saved Unreimbursed Receipts ($)</label>
                  <input id="med-hsa-shoebox" type="number" min="0" step="1000" value="${Number(plan.accounts.hsaShoeboxReceipts) || 0}" />
                </div>
              </div>

              <div class="callout ${bridge.helocComparison?.worthConsidering ? 'callout-green' : ''}" style="margin:0">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong>HELOC vs. ACA 400% FPL Cliff Arbitrage</strong>
                  <span class="badge ${bridge.helocComparison?.worthConsidering ? 'badge-green' : 'badge-blue'}">
                    ${bridge.helocComparison?.netArbitrageReal > 0 ? `+${esc(fmtCompact(bridge.helocComparison.netArbitrageReal))} Net Saved` : 'No Cliff Benefit Needed'}
                  </span>
                </div>
                <p class="muted-sm" style="margin:6px 0 8px">
                  When pre-65 withdrawals would breach 400% FPL, borrowing via HELOC keeps MAGI under the cliff (and repays post-65).
                  Gap Health Saved: <strong>${esc(fmtCompact(bridge.helocComparison?.gapHealthSavedReal || 0))}</strong> vs. HELOC Interest: <strong>${esc(fmtCompact(bridge.helocComparison?.totalHelocInterestReal || 0))}</strong>
                  (${bridge.helocComparison?.overCliffYearsNoHeloc || 0} → ${bridge.helocComparison?.overCliffYearsWithHeloc || 0} cliff yrs).
                </p>
                <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
                  <label class="check-row">
                    <input type="checkbox" id="med-heloc-bridge" ${plan.strategy.helocAcaBridge ? 'checked' : ''} />
                    <strong>Enable HELOC ACA-Cliff Bridge</strong>
                  </label>
                  <div class="field" style="width:120px">
                    <label for="med-heloc-rate">HELOC APR (%)</label>
                    <input id="med-heloc-rate" type="number" min="2" max="15" step="0.25" value="${((Number(plan.strategy.helocRate) || 0.075) * 100).toFixed(2)}" />
                  </div>
                </div>
              </div>
            </div>
          </div>`
          : ''
      }
    </div>

    <div class="card" data-help="card-ltc">
      <div class="card-header">
        <div>
          <h2 class="card-title">Long-Term Care (LTC) Strategy Recommender — ${esc(ltc.stateName)} <span class="hh-q">?</span></h2>
          <p class="card-subtitle">State-adjusted 2026 median care costs with 35% regular living-expense offset during full-time care.</p>
        </div>
        <label class="check-row" style="background:var(--amber-soft);padding:6px 12px;border-radius:9px;border:1px solid var(--amber-border)">
          <input type="checkbox" id="ltc-shock-toggle" ${plan.strategy.simulateLtcShock ? 'checked' : ''} />
          <strong>Simulate 3-Year Nursing Care Shock (Age ${plan.strategy.ltcShockAge})</strong>
        </label>
      </div>

      <div class="grid-4">
        <div class="kpi-card" data-calc="kpi-ltc-nursing"><div class="kpi-label">Private Nursing Home (${esc(ltc.stateName)})</div><div class="kpi-value">${esc(fmtMoney(ltc.nursingCost))}/yr</div><div class="kpi-sub">3-Yr Total: ${esc(fmtCompact(ltc.threeYearNursingTotal))}</div></div>
        <div class="kpi-card" data-calc="kpi-ltc-assisted"><div class="kpi-label">Assisted Living Median</div><div class="kpi-value">${esc(fmtMoney(ltc.assistedCost))}/yr</div><div class="kpi-sub">2026 state-adjusted</div></div>
        <div class="kpi-card" data-calc="kpi-ltc-aide"><div class="kpi-label">In-Home Health Aide</div><div class="kpi-value">${esc(fmtMoney(ltc.homeAideCost))}/yr</div><div class="kpi-sub">44 hrs/wk median</div></div>
        <div class="kpi-card" data-calc="kpi-ltc-survival"><div class="kpi-label">3-Year Care Shock Survival</div><div class="kpi-value ${ltc.survivesShock ? 'good' : 'bad'}">${ltc.survivesShock ? 'Survives' : 'At Risk'}</div><div class="kpi-sub">Ending under shock: ${esc(fmtCompact(ltc.shockEndingReal))}</div></div>
      </div>

      <div class="strategy-grid">
        ${ltc.strategies
          .map(
            (s) => `
          <button type="button" class="strategy-card ${plan.strategy.ltcStrategy === s.id ? 'selected' : ''}" data-pick-ltc="${s.id}">
            <h4>
              <span>${esc(s.name)}</span>
              ${ltc.recommended?.id === s.id ? '<span class="badge badge-green">Recommended</span>' : ''}
            </h4>
            <div style="font-size:12px;font-weight:600;color:var(--accent);margin-bottom:5px">${esc(s.upfrontCost)} · Shock End: ${esc(fmtCompact(s.endingUnderShockReal))}</div>
            <div class="muted-sm">${esc(s.detail)}</div>
          </button>`
          )
          .join('')}
      </div>
    </div>
  `;

  root.querySelectorAll('[data-pick-bridge]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.mutateActivePlan((p) => { p.strategy.medicareBridge = btn.getAttribute('data-pick-bridge'); });
    });
  });

  root.querySelector('#aca-cliff-guard-toggle')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.acaCliffGuard = e.target.checked; });
  });

  root.querySelector('#med-hsa-shoebox')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.accounts.hsaShoeboxReceipts = Math.max(0, parseFloat(e.target.value) || 0); });
  });

  root.querySelector('#med-heloc-bridge')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.helocAcaBridge = e.target.checked; });
  });

  root.querySelector('#med-heloc-rate')?.addEventListener('change', (e) => {
    const pct = Math.max(2, Math.min(15, parseFloat(e.target.value) || 7.5));
    store.mutateActivePlan((p) => { p.strategy.helocRate = pct / 100; });
  });

  root.querySelector('#ltc-shock-toggle')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.simulateLtcShock = e.target.checked; });
  });

  root.querySelectorAll('[data-pick-ltc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.mutateActivePlan((p) => { p.strategy.ltcStrategy = btn.getAttribute('data-pick-ltc'); });
    });
  });
}
