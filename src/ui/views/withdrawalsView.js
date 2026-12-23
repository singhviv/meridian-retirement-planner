import { esc, fmtCompact, fmtMoney } from '../format.js';
import { compareWithdrawalStrategies, analyzeAssetLocation, WITHDRAWAL_METHODS } from '../../engine/optimizers.js';
import { buildSocialSecurityHeatmap } from '../../engine/socialSecurity.js';
import { renderGlidePathChart } from '../../charts/svgCharts.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { captureAdvisorSnapshot, showChoiceAdvisor } from '../choiceAdvisor.js';

export function renderWithdrawalsView(root, store) {
  const plan = store.activePlan;
  const demo = getDemoVideoForView('withdrawals');
  const rows = store.getCachedMc().base.rows;
  const wdList = compareWithdrawalStrategies(plan);
  const loc = analyzeAssetLocation(plan);
  const ssMap = buildSocialSecurityHeatmap(plan);
  const activeWd = plan.strategy.withdrawalMethod;
  const hh = plan.household;

  const heatColor = (val) => {
    const span = Math.max(1, ssMap.maxVal - ssMap.minVal);
    const t = (val - ssMap.minVal) / span;
    if (t >= 0.85) return 'background:rgba(20,97,72,0.28);color:var(--text)';
    if (t >= 0.6) return 'background:rgba(20,97,72,0.16);color:var(--text)';
    if (t >= 0.35) return 'background:rgba(217,119,6,0.14);color:var(--text)';
    return 'background:rgba(180,35,24,0.12);color:var(--text)';
  };

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Withdrawals, Portfolio Mix &amp; Social Security</h1>
        <p class="view-subtitle">Compare downturn-resilient withdrawal rules, optimize Asset Location tax-alpha, and maximize couple Social Security payouts.</p>
      </div>
      ${demo.url ? `<a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>` : ""}
    </div>

    <div class="card" data-help="card-wd-compare">
      <div class="card-header">
        <div>
          <h2 class="card-title">Withdrawal Strategy Recommender <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Click any strategy card to adopt it across all projections and Monte Carlo simulations.</p>
        </div>
      </div>
      <div class="strategy-grid">
        ${wdList
          .map(
            (w) => `
          <button type="button" class="strategy-card ${activeWd === w.id ? 'selected' : ''}" data-pick-wd="${w.id}">
            <h4>
              <span>${esc(w.name)}</span>
              <span class="badge ${w.successRate >= 90 ? 'badge-green' : 'badge-amber'}">${w.successRate}%</span>
            </h4>
            <div class="muted-sm" style="margin-bottom:8px">${esc(w.tagline)}</div>
            <div style="font-size:12px;line-height:1.6">
              <div>Median End: <strong>${esc(fmtCompact(w.medianEndingReal))}</strong> · Taxes: <strong>${esc(fmtCompact(w.lifetimeTaxesReal))}</strong></div>
              <div>2000 Crash: <strong style="color:${w.survives2000 ? 'var(--accent)' : 'var(--red)'}">${w.survives2000 ? 'Survives' : 'Depletes'}</strong> · 1966 Stagflation: <strong style="color:${w.survives1966 ? 'var(--accent)' : 'var(--red)'}">${w.survives1966 ? 'Survives' : 'Depletes'}</strong></div>
            </div>
          </button>`
          )
          .join('')}
      </div>
    </div>

    <div class="card" data-help="card-glidepath">
      <div class="card-header">
        <div>
          <h2 class="card-title">Portfolio Glide Path &amp; 5-Year Bond Tent <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Buffers sequence-of-returns risk around retirement age ${hh.primary.retireAge} and shifts after age ${plan.portfolio.maintainUntilAge}.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-apply-suggested-mix">Apply Suggested 60/35/5 + Bond Tent</button>
      </div>
      ${renderGlidePathChart(rows, Number(hh.primary.retireAge))}
      <div class="form-grid-4" style="margin-top:14px">
        <div class="field"><label>Retirement Target Equities (%)</label><input id="wm-eq" type="number" min="20" max="90" step="5" value="${plan.portfolio.targetEquityPct}" /></div>
        <div class="field"><label>Maintain Until Age</label><input id="wm-until" type="number" min="65" max="100" value="${plan.portfolio.maintainUntilAge}" /></div>
        <div class="field"><label>Bond Tent Extra Bonds (%)</label><input id="wm-tent" type="number" min="0" max="30" step="5" value="${plan.portfolio.bondTentExtraBondsPct}" /></div>
        <div class="field">
          <label>Bond Tent Status</label>
          <label class="check-row" style="margin-top:7px"><input id="wm-tent-on" type="checkbox" ${plan.portfolio.useBondTent ? 'checked' : ''} /> Enable 5-Yr Bond Tent</label>
        </div>
      </div>
    </div>

    <div class="card" data-help="card-asset-loc">
      <div class="card-header">
        <div>
          <h2 class="card-title">Asset Location Tax-Alpha Advisor <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Places tax-inefficient bonds in Pre-Tax and highest-growth equities in Roth &amp; HSA.</p>
        </div>
        <span class="badge badge-green">Est. Tax Alpha: +${esc(fmtMoney(loc.estimatedAnnualTaxAlpha))}/yr (~${esc(fmtCompact(loc.tenYearCompoundedAlpha))} / 10 yrs)</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Tax Bucket</th><th class="num">Balance</th><th class="num">Rec. Equities</th><th class="num">Rec. Bonds</th><th class="num">Rec. Cash</th><th>Placement Rationale</th></tr></thead>
          <tbody>
            ${loc.buckets
              .map(
                (b) => `
              <tr>
                <td><strong>${esc(b.name)}</strong></td>
                <td class="num">${esc(fmtCompact(b.balance))}</td>
                <td class="num">${esc(fmtCompact(b.recEquities))}</td>
                <td class="num">${esc(fmtCompact(b.recBonds))}</td>
                <td class="num">${esc(fmtCompact(b.recCash))}</td>
                <td class="muted-sm">${esc(b.rationale)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card" data-help="card-ss-heatmap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Social Security Claiming Optimizer (Ages 62–70 Heatmap) <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Cumulative lifetime real payout including 50% spousal boost &amp; 100% survivor rule. Click any cell to test.</p>
        </div>
        <button type="button" class="btn btn-sm btn-primary" id="btn-apply-opt-ss">
          Apply Optimal SS Ages (${esc(hh.primary.name)} @ ${ssMap.best.pClaimAge}${ssMap.hasSpouse ? ` · ${esc(hh.spouse.name)} @ ${ssMap.best.sClaimAge}` : ''})
        </button>
      </div>

      <div class="callout callout-green">
        <strong>Optimal Pair:</strong> ${esc(hh.primary.name)} @ <strong>Age ${ssMap.best.pClaimAge}</strong> (${esc(fmtMoney(ssMap.best.pMonthly))}/mo)
        ${ssMap.hasSpouse ? ` + ${esc(hh.spouse.name)} @ <strong>Age ${ssMap.best.sClaimAge}</strong> (${esc(fmtMoney(ssMap.best.sMonthly))}/mo)` : ''}
        → <strong>${esc(fmtCompact(ssMap.best.cumulativeReal))}</strong> cumulative real payout ·
        Survivor Monthly Protection: <strong>${esc(fmtMoney(ssMap.best.survivorMonthly))}/mo</strong> · Break-even vs. 62: Age ${ssMap.best.breakEvenAge}.
      </div>

      <div class="table-wrap">
        <table class="heatmap-table">
          <thead>
            <tr>
              <th>${ssMap.hasSpouse ? `${esc(hh.primary.name)} \\ ${esc(hh.spouse.name)}` : esc(hh.primary.name)}</th>
              ${ssMap.ages.map((a) => `<th>Age ${a}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${
              ssMap.hasSpouse
                ? ssMap.grid
                    .map(
                      (row, ri) => `
                    <tr>
                      <th>Age ${ssMap.ages[ri]}</th>
                      ${row
                        .map((cell) => {
                          const isCur = cell.pClaimAge === Number(hh.primary.ssClaimAge) && cell.sClaimAge === Number(hh.spouse.ssClaimAge);
                          const isBest = cell.pClaimAge === ssMap.best.pClaimAge && cell.sClaimAge === ssMap.best.sClaimAge;
                          return `<td class="heatmap-cell ${isCur ? 'selected' : ''} ${isBest ? 'optimal' : ''}" style="${heatColor(cell.cumulativeReal)}" data-ss-p="${cell.pClaimAge}" data-ss-s="${cell.sClaimAge}" title="Survivor: ${fmtMoney(cell.survivorMonthly)}/mo · Break-even: Age ${cell.breakEvenAge}">${esc(fmtCompact(cell.cumulativeReal))}</td>`;
                        })
                        .join('')}
                    </tr>`
                    )
                    .join('')
                : `<tr>
                    <th>Payout</th>
                    ${ssMap.grid[0]
                      .map((cell) => {
                        const isCur = cell.pClaimAge === Number(hh.primary.ssClaimAge);
                        const isBest = cell.pClaimAge === ssMap.best.pClaimAge;
                        return `<td class="heatmap-cell ${isCur ? 'selected' : ''} ${isBest ? 'optimal' : ''}" style="${heatColor(cell.cumulativeReal)}" data-ss-p="${cell.pClaimAge}" data-ss-s="67">${esc(fmtCompact(cell.cumulativeReal))}</td>`;
                      })
                      .join('')}
                  </tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-pick-wd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const newMethod = btn.getAttribute('data-pick-wd');
      const oldMethod = store.activePlan.strategy.withdrawalMethod;
      if (!newMethod || newMethod === oldMethod) return;
      const methodName = WITHDRAWAL_METHODS.find((w) => w.id === newMethod)?.name || newMethod;
      const beforeSnap = captureAdvisorSnapshot(store);
      store.mutateActivePlan((p) => { p.strategy.withdrawalMethod = newMethod; });
      const afterSnap = captureAdvisorSnapshot(store);
      showChoiceAdvisor(store, {
        knob: 'withdrawalMethod',
        params: { newMethod, methodName },
        beforeSnap,
        afterSnap,
        undoFn: () => store.mutateActivePlan((p) => { p.strategy.withdrawalMethod = oldMethod; }),
      });
    });
  });

  root.querySelector('#btn-apply-suggested-mix')?.addEventListener('click', () => {
    store.mutateActivePlan((p) => {
      p.portfolio.targetEquityPct = 60;
      p.portfolio.targetBondPct = 35;
      p.portfolio.targetCashPct = 5;
      p.portfolio.useBondTent = true;
      p.portfolio.bondTentExtraBondsPct = 15;
    });
  });

  root.querySelector('#wm-eq')?.addEventListener('change', (e) => {
    const eq = Math.min(90, Math.max(20, parseInt(e.target.value, 10) || 60));
    const oldEq = Number(store.activePlan.portfolio.targetEquityPct);
    const oldBond = Number(store.activePlan.portfolio.targetBondPct);
    const oldCash = Number(store.activePlan.portfolio.targetCashPct);
    if (eq === oldEq) return;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => {
      p.portfolio.targetEquityPct = eq;
      p.portfolio.targetBondPct = Math.max(0, 95 - eq);
      p.portfolio.targetCashPct = 5;
    });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'equities',
      params: { oldVal: oldEq, newVal: eq },
      beforeSnap,
      afterSnap,
      undoFn: () => {
        store.mutateActivePlan((p) => {
          p.portfolio.targetEquityPct = oldEq;
          p.portfolio.targetBondPct = oldBond;
          p.portfolio.targetCashPct = oldCash;
        });
      },
    });
  });
  root.querySelector('#wm-until')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.maintainUntilAge = parseInt(e.target.value, 10) || 80; });
  });
  root.querySelector('#wm-tent')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.bondTentExtraBondsPct = parseInt(e.target.value, 10) || 15; });
  });
  root.querySelector('#wm-tent-on')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.useBondTent = e.target.checked; });
  });

  root.querySelector('#btn-apply-opt-ss')?.addEventListener('click', () => {
    store.mutateActivePlan((p) => {
      p.household.primary.ssClaimAge = ssMap.best.pClaimAge;
      if (p.household.includeSpouse) p.household.spouse.ssClaimAge = ssMap.best.sClaimAge;
    });
  });

  root.querySelectorAll('[data-ss-p]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const pA = parseInt(cell.getAttribute('data-ss-p'), 10);
      const sA = parseInt(cell.getAttribute('data-ss-s'), 10);
      store.mutateActivePlan((p) => {
        p.household.primary.ssClaimAge = pA;
        if (p.household.includeSpouse) p.household.spouse.ssClaimAge = sA;
      });
    });
  });
}
