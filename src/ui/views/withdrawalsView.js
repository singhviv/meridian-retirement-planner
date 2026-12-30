import { esc, fmtCompact, fmtMoney } from '../format.js';
import {
  compareDrawdownOrders,
  compareSpendingPolicies,
  analyzeAssetLocation,
  analyzeBucket1Readiness,
  DRAWDOWN_ORDERS,
  SPENDING_POLICIES,
} from '../../engine/optimizers.js';
import { analyzeRiskBasedGuardrails, normalizeRiskGuardrails } from '../../engine/riskGuardrails.js';
import { runProjection } from '../../engine/simulation.js';
import { resolveWithdrawalConfig } from '../../data/defaults.js';
import { buildSocialSecurityHeatmap } from '../../engine/socialSecurity.js';
import { renderGlidePathChart } from '../../charts/svgCharts.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { termInfoBtn } from '../termGlossary.js';
import { captureAdvisorSnapshot, showChoiceAdvisor } from '../choiceAdvisor.js';
import { computeShortfallGuardrailSchedule } from '../../engine/retirementPhases.js';

export function renderWithdrawalsView(root, store) {
  const plan = store.activePlan;
  const demo = getDemoVideoForView('withdrawals');
  const baseProj = store.getCachedMc().base;
  const rows = baseProj.rows;
  const wdCfg = resolveWithdrawalConfig(plan);
  const drawdownList = compareDrawdownOrders(plan);
  const spendingList = compareSpendingPolicies(plan);
  const loc = analyzeAssetLocation(plan);
  const b1 = analyzeBucket1Readiness(plan, baseProj);
  const ssMap = buildSocialSecurityHeatmap(plan);
  const hh = plan.household;

  // Compute live Risk-Based Guardrails dollar triggers on a clean fixed-spending baseline
  const fixedBase =
    wdCfg.spendingPolicy === 'fixed'
      ? rows
      : runProjection(plan, { spendingPolicyOverride: 'fixed', _skipGuardrailPrepass: true }).rows;
  const rbg = analyzeRiskBasedGuardrails(plan, fixedBase);
  const rbgCfg = normalizeRiskGuardrails(wdCfg.riskGuardrails);

  const heatColor = (val) => {
    const span = Math.max(1, ssMap.maxVal - ssMap.minVal);
    const t = (val - ssMap.minVal) / span;
    if (t >= 0.85) return 'background:rgba(20,97,72,0.28);color:var(--text)';
    if (t >= 0.6) return 'background:rgba(20,97,72,0.16);color:var(--text)';
    if (t >= 0.35) return 'background:rgba(217,119,6,0.14);color:var(--text)';
    return 'background:rgba(180,35,24,0.12);color:var(--text)';
  };

  // Visual gauge math for Risk-Based Guardrails comfort band (0% -> 100%)
  const curProb = rbg?.currentSuccessPct ?? 80;
  const lowerPct = rbgCfg.lowerSuccess;
  const targetPct = rbgCfg.targetSuccess;
  const upperPct = rbgCfg.upperSuccess;

  const isStreamlined = store.uxMode !== 'classic';
  const showAll = !isStreamlined || store.detailLevel === 'advanced';
  const subTab = store.activeWithdrawalsTab || 'guardrails';
  const showGuardrails = showAll || subTab === 'guardrails';
  const showDrawdown = showAll || subTab === 'drawdown';
  const showSsMix = showAll || subTab === 'ss_mix';

  const wdSubTabs = [
    { id: 'guardrails', label: '1. Spending & Guardrails' },
    { id: 'drawdown', label: '2. Where to Draw First' },
    { id: 'ss_mix', label: '3. Mix & Social Security' },
  ];

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">${isStreamlined ? 'Withdrawals &amp; Social Security' : 'Withdrawals, Guardrails &amp; Portfolio Mix'}</h1>
        <p class="view-subtitle">${
          isStreamlined
            ? 'Decide how much you can safely spend, which accounts to draw from first, and when to claim Social Security.'
            : 'Decoupled 3-layer strategy: pick <strong>Where</strong> to draw (tax order), <strong>How Much</strong> to spend (Risk-Based Guardrails), and <strong>How</strong> to shield downturns (Bond Tent &amp; 3-Bucket Cash Buffer).'
        }</p>
      </div>
      <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
    </div>

    ${
      !showAll
        ? `
      <div class="tab-bar" role="tablist" aria-label="Withdrawal strategy sections" style="margin-bottom:16px">
        ${wdSubTabs
          .map(
            (t) => `<button type="button" role="tab" class="tab-btn ${subTab === t.id ? 'active' : ''}" data-wd-subtab="${t.id}" aria-selected="${subTab === t.id}">${esc(t.label)}</button>`
          )
          .join('')}
      </div>`
        : ''
    }

    ${
      showGuardrails
        ? `
    <!-- LAYER 3: DYNAMIC SPENDING POLICY & FLAGSHIP RISK-BASED GUARDRAILS -->
    <div class="card" data-help="card-spending-policy">
      <div class="card-header">
        <div>
          <h2 class="card-title">1. Dynamic Spending Policy &amp; Risk-Based Guardrails ${termInfoBtn('term-rbg', 'Explain Risk-Based Guardrails')} <span class="badge badge-green" style="margin-left:6px">HOW MUCH to Spend</span> <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Unlike static withdrawal-rate rules (Guyton-Klinger), <strong>Risk-Based Guardrails</strong> anchor spending to your live remaining-horizon Probability of Success — accounting for future Social Security, pensions, rental payoffs &amp; shortening lifespan.</p>
        </div>
        <span class="badge ${wdCfg.spendingPolicy === 'risk_based_guardrails' ? 'badge-green' : 'badge-blue'}">
          Active: ${esc(SPENDING_POLICIES.find((p) => p.id === wdCfg.spendingPolicy)?.name || wdCfg.spendingPolicy)}
        </span>
      </div>

      <div class="strategy-grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
        ${spendingList
          .map(
            (s) => `
          <button type="button" class="strategy-card ${wdCfg.spendingPolicy === s.id ? 'selected' : ''}" data-pick-spending="${s.id}">
            <h4>
              <span>${esc(s.name)} ${s.featured ? '<span class="badge badge-green" style="font-size:10px;margin-left:4px">★ Recommended</span>' : ''}</span>
              <span class="badge ${s.successRate >= 90 ? 'badge-green' : 'badge-amber'}">${s.successRate}%</span>
            </h4>
            <div class="muted-sm" style="margin-bottom:8px">${esc(s.tagline)}</div>
            <div style="font-size:12px;line-height:1.6">
              <div>Median End: <strong>${esc(fmtCompact(s.medianEndingReal))}</strong> · Taxes: <strong>${esc(fmtCompact(s.lifetimeTaxesReal))}</strong></div>
              <div>2000 Crash: <strong style="color:${s.survives2000 ? 'var(--accent)' : 'var(--red)'}">${s.survives2000 ? 'Survives' : 'Depletes'}</strong> · 1966 Stagflation: <strong style="color:${s.survives1966 ? 'var(--accent)' : 'var(--red)'}">${s.survives1966 ? 'Survives' : 'Depletes'}</strong></div>
            </div>
          </button>`
          )
          .join('')}
      </div>

      ${
        rbg
          ? `
      <div class="rbg-panel" data-help="card-risk-guardrails">
        <div class="rbg-panel-head">
          <div>
            <h3 style="margin:0;font-size:15px">Live Risk-Based Guardrail Triggers (Age ${rbg.anchorAge}${rbg.anchorSpouseAge != null ? ` / ${rbg.anchorSpouseAge}` : ''} · Today's $) <span class="hh-q">?</span></h3>
            <p class="muted-sm" style="margin:3px 0 0">
              ${
                rbg.triggersAnchoredToTarget
                  ? `Your planned ${esc(fmtMoney(rbg.plannedMonthlySpendReal))}/mo is already at <strong>${curProb}%</strong> — triggers below are calibrated around your <strong>${targetPct}% Target Safe Spending (${esc(fmtMoney(rbg.targetSafeMonthlyReal))}/mo)</strong> while protecting your ${esc(fmtCompact(rbg.essentialFloorReal))}/yr Essential Floor.`
                  : `Exact portfolio balances that trigger a safe Prosperity Raise (${upperPct}% success) or Capital Preservation Trim (${lowerPct}% success) while protecting your ${esc(fmtCompact(rbg.essentialFloorReal))}/yr Essential Floor.`
              }
            </p>
          </div>
          <span class="badge ${rbg.statusZone === 'prosperity' ? 'badge-green' : rbg.statusZone === 'preservation' ? 'badge-red' : 'badge-blue'}">
            ${esc(rbg.statusLabel)} (${curProb}%)
          </span>
        </div>

        <!-- Visual Risk Comfort Gauge -->
        <div class="rbg-gauge-wrap">
          <div class="rbg-gauge-bar">
            <div class="rbg-zone-low" style="width:${lowerPct}%"></div>
            <div class="rbg-zone-mid" style="left:${lowerPct}%;width:${upperPct - lowerPct}%"></div>
            <div class="rbg-zone-high" style="left:${upperPct}%;width:${100 - upperPct}%"></div>
            <div class="rbg-tick" style="left:${lowerPct}%" title="Lower Preservation Guardrail (${lowerPct}%)"><span>Trim ${lowerPct}%</span></div>
            <div class="rbg-tick rbg-tick-target" style="left:${targetPct}%" title="Target Risk Level (${targetPct}%)"><span>Target ${targetPct}%</span></div>
            <div class="rbg-tick" style="left:${upperPct}%" title="Upper Prosperity Guardrail (${upperPct}%)"><span>Raise ${upperPct}%</span></div>
            <div class="rbg-pin" style="left:${Math.max(2, Math.min(98, curProb))}%" title="Current Plan Probability of Success: ${curProb}%">
              <div class="rbg-pin-dot"></div>
              <div class="rbg-pin-lbl">Now ${curProb}%</div>
            </div>
          </div>
        </div>

        <!-- 3 Live Dollar Trigger Cards (Income Lab Style) -->
        <div class="rbg-trigger-grid">
          <div class="rbg-trigger-card rbg-card-trim">
            <div class="rbg-trig-kicker">▼ Lower Preservation Guardrail (${lowerPct}% Risk)</div>
            <div class="rbg-trig-val">${esc(fmtCompact(rbg.lowerPortfolioReal))} <span class="rbg-trig-delta">(${rbg.lowerDeltaPct > 0 ? '+' : ''}${rbg.lowerDeltaPct}% vs. start)</span></div>
            <div class="rbg-trig-action">
              If portfolio drops to <strong>${esc(fmtCompact(rbg.lowerPortfolioReal))}</strong>, trim spending to
              <strong>${esc(fmtMoney(rbg.lowerTrimmedMonthlyReal))}/mo</strong> (${esc(fmtMoney(rbg.lowerTrimmedSpendReal))}/yr · ${rbg.lowerTrimDeltaMonthly >= 0 ? '+' : ''}${esc(fmtMoney(rbg.lowerTrimDeltaMonthly))}/mo).
            </div>
          </div>

          <div class="rbg-trigger-card rbg-card-target">
            <div class="rbg-trig-kicker">◎ Target-Risk Safe Spending (${targetPct}% Target)</div>
            <div class="rbg-trig-val">${esc(fmtMoney(rbg.targetSafeMonthlyReal))}/mo <span class="rbg-trig-delta">(${esc(fmtCompact(rbg.targetSafeSpendReal))}/yr)</span></div>
            <div class="rbg-trig-action">
              Planned: <strong>${esc(fmtMoney(rbg.plannedMonthlySpendReal))}/mo</strong> on <strong>${esc(fmtCompact(rbg.anchorPortfolioReal))}</strong> start portfolio
              (${rbg.spendGapReal >= 0 ? `<span style="color:var(--accent)">+${esc(fmtCompact(rbg.spendGapReal))}/yr headroom</span>` : `<span style="color:var(--amber)">${esc(fmtCompact(rbg.spendGapReal))}/yr over target</span>`}).
            </div>
          </div>

          <div class="rbg-trigger-card rbg-card-raise">
            <div class="rbg-trig-kicker">▲ Upper Prosperity Guardrail (${upperPct}% Risk)</div>
            <div class="rbg-trig-val">${esc(fmtCompact(rbg.upperPortfolioReal))} <span class="rbg-trig-delta">(${rbg.upperDeltaPct > 0 ? '+' : ''}${rbg.upperDeltaPct}% vs. start)</span></div>
            <div class="rbg-trig-action">
              If portfolio reaches <strong>${esc(fmtCompact(rbg.upperPortfolioReal))}</strong>, safely raise spending to
              <strong>${esc(fmtMoney(rbg.upperRaisedMonthlyReal))}/mo</strong> (${esc(fmtMoney(rbg.upperRaisedSpendReal))}/yr · +${esc(fmtMoney(Math.max(0, rbg.upperRaiseDeltaMonthly)))}/mo).
            </div>
          </div>
        </div>

        <!-- Configurable Guardrail Parameters -->
        <div class="form-grid-4" style="margin-top:12px">
          <div class="field">
            <label for="rbg-target">Target Success Rate (%)</label>
            <input id="rbg-target" type="number" min="65" max="92" step="5" value="${rbgCfg.targetSuccess}" />
          </div>
          <div class="field">
            <label for="rbg-upper">Upper Prosperity Trigger (%)</label>
            <input id="rbg-upper" type="number" min="85" max="99" step="1" value="${rbgCfg.upperSuccess}" />
          </div>
          <div class="field">
            <label for="rbg-lower">Lower Preservation Trigger (%)</label>
            <input id="rbg-lower" type="number" min="35" max="75" step="5" value="${rbgCfg.lowerSuccess}" />
          </div>
          <div class="field">
            <label>Essential Floor Protection</label>
            <label class="check-row" style="margin-top:7px"><input id="rbg-floor" type="checkbox" ${rbgCfg.floorAtEssential ? 'checked' : ''} /> Protect Essential Floor</label>
          </div>
        </div>

        ${
          rbg.schedule.length
            ? `
        <details class="rbg-schedule-details" style="margin-top:12px">
          <summary style="cursor:pointer;font-size:13px;font-weight:600;color:var(--accent)">▸ View Guardrail Trigger Evolution Across Retirement (Notice how triggers drop once Social Security begins)</summary>
          <div class="table-wrap" style="margin-top:8px">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Year / Age</th>
                  <th class="num">Projected Portfolio</th>
                  <th class="num">Annual Living</th>
                  <th class="num">Social Security</th>
                  <th class="num">Lower Trigger (${lowerPct}%)</th>
                  <th class="num">Upper Trigger (${upperPct}%)</th>
                </tr>
              </thead>
              <tbody>
                ${rbg.schedule
                  .map(
                    (row) => `
                  <tr>
                    <td><strong>${row.year}</strong> · Age ${row.age}${row.spouseAge != null ? ` / ${row.spouseAge}` : ''}</td>
                    <td class="num">${esc(fmtCompact(row.projectedPortfolioReal))}</td>
                    <td class="num">${esc(fmtMoney(row.plannedLivingReal))}</td>
                    <td class="num">${esc(fmtMoney(row.ssIncomeReal))}</td>
                    <td class="num" style="color:var(--amber);font-weight:600">${esc(fmtCompact(row.lowerPortfolioReal))}</td>
                    <td class="num" style="color:var(--accent);font-weight:600">${esc(fmtCompact(row.upperPortfolioReal))}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
              <tfoot>
                <tr>
                  <td>Lifetime Total (${rbg.schedule.length} yrs)</td>
                  <td class="num">—</td>
                  <td class="num">${esc(fmtMoney(rbg.schedule.reduce((s, r) => s + (Number(r.plannedLivingReal) || 0), 0)))}</td>
                  <td class="num">${esc(fmtMoney(rbg.schedule.reduce((s, r) => s + (Number(r.ssIncomeReal) || 0), 0)))}</td>
                  <td class="num">—</td>
                  <td class="num">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </details>`
            : ''
        }
      </div>`
          : ''
      }
      ${(() => {
        const gRows = computeShortfallGuardrailSchedule(plan, rows);
        if (!gRows.length) return '';
        const totOut = gRows.reduce((s, x) => s + x.outflowReal, 0);
        const totGuar = gRows.reduce((s, x) => s + x.guaranteedReal, 0);
        const totShort = gRows.reduce((s, x) => s + x.shortfallReal, 0);
        return `
        <details class="ux-drawer" style="margin-top:14px">
          <summary>5–8 Year Cumulative Shortfall Guardrails &amp; Safe-Allocation Schedule (${gRows.length} yrs · Year-1 8-Yr Reserve: ${esc(fmtCompact(gRows[0].guardrail8Yr))})</summary>
          <div class="ux-drawer-body">
            <p class="muted-sm" style="margin-top:0">Annual Expenses minus Guaranteed Income = Shortfall. Holding 5–8 years of future shortfalls in Bonds + Cash avoids selling stocks in a recession (Manish framework).</p>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Year / Age</th>
                    <th class="num">Total Spend</th>
                    <th class="num">Guaranteed Inc.</th>
                    <th class="num">Shortfall</th>
                    <th class="num">5-Yr Reserve</th>
                    <th class="num">6-Yr Reserve</th>
                    <th class="num">7-Yr Reserve</th>
                    <th class="num">8-Yr Reserve</th>
                    <th class="num">Rec. Eq / Safe %</th>
                    <th class="num">Draw %</th>
                  </tr>
                </thead>
                <tbody>
                  ${gRows
                    .slice(0, 25)
                    .map(
                      (r) => `
                    <tr>
                      <td><strong>${r.year}</strong> · ${r.age}${r.spouseAge != null ? `/${r.spouseAge}` : ''}</td>
                      <td class="num">${esc(fmtMoney(r.outflowReal))}</td>
                      <td class="num">${esc(fmtMoney(r.guaranteedReal))}</td>
                      <td class="num" style="color:var(--amber)">${esc(fmtMoney(r.shortfallReal))}</td>
                      <td class="num">${esc(fmtCompact(r.guardrail5Yr))}</td>
                      <td class="num">${esc(fmtCompact(r.guardrail6Yr))}</td>
                      <td class="num">${esc(fmtCompact(r.guardrail7Yr))}</td>
                      <td class="num"><strong>${esc(fmtCompact(r.guardrail8Yr))}</strong></td>
                      <td class="num"><span class="badge badge-blue">${r.recEquityPct}/${r.recBondCashPct}%</span></td>
                      <td class="num">${r.drawPct}%</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Lifetime Total (${gRows.length} yrs)</td>
                    <td class="num">${esc(fmtCompact(totOut))}</td>
                    <td class="num">${esc(fmtCompact(totGuar))}</td>
                    <td class="num">${esc(fmtCompact(totShort))}</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num">Yr-1: ${esc(fmtCompact(gRows[0].guardrail8Yr))}</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </details>`;
      })()}
    </div>`
        : ''
    }

    ${
      showDrawdown
        ? `
    <!-- LAYER 1: ACCOUNT DRAWDOWN ORDER (TAX SEQUENCING) -->
    <div class="card" data-help="card-wd-compare">
      <div class="card-header">
        <div>
          <h2 class="card-title">${isStreamlined ? '2. Where to Withdraw First (Account Drawdown Order)' : '2. Account Drawdown Order (Tax Sequencing)'} <span class="badge badge-blue" style="margin-left:6px">WHERE to Pull From</span> <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Choose which tax bucket to draw from first. Works independently alongside any Spending Policy and 3-Bucket Cash Buffer.</p>
        </div>
        <span class="badge badge-blue">Active: ${esc(DRAWDOWN_ORDERS.find((d) => d.id === wdCfg.drawdownOrder)?.name || wdCfg.drawdownOrder)}</span>
      </div>
      <div class="strategy-grid">
        ${drawdownList
          .map(
            (w) => `
          <button type="button" class="strategy-card ${wdCfg.drawdownOrder === w.id ? 'selected' : ''}" data-pick-drawdown="${w.id}">
            <h4>
              <span>${esc(w.name)}</span>
              <span class="badge ${w.successRate >= 90 ? 'badge-green' : 'badge-amber'}">${w.successRate}%</span>
            </h4>
            <div class="muted-sm" style="margin-bottom:8px">${esc(w.tagline)}</div>
            <div style="font-size:12px;line-height:1.6">
              <div>Median End: <strong>${esc(fmtCompact(w.medianEndingReal))}</strong> · Taxes: <strong>${esc(fmtCompact(w.lifetimeTaxesReal))}</strong></div>
              <div>Heir Legacy: <strong>${esc(fmtCompact(w.heirLegacyReal))}</strong> · 2000 Crash: <strong style="color:${w.survives2000 ? 'var(--accent)' : 'var(--red)'}">${w.survives2000 ? 'Survives' : 'Depletes'}</strong></div>
            </div>
          </button>`
          )
          .join('')}
      </div>
    </div>

    <!-- LAYER 2: PORTFOLIO GLIDE PATH, BOND TENT & INDEPENDENT 3-BUCKET DOWNTURN SHIELD -->
    <div class="card" data-help="card-glidepath">
      <div class="card-header">
        <div>
          <h2 class="card-title">3. Portfolio Glide Path, Bond Tent &amp; 3-Bucket Cash Shield <span class="badge badge-amber" style="margin-left:6px">HOW to Shield Equities</span> <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Asset-allocation, 5-yr glide ramp, and Bucket-1 Years-of-Shortfall guardrails around retirement age ${hh.primary.retireAge}.</p>
        </div>
        <button type="button" class="btn btn-sm btn-secondary" id="btn-apply-suggested-mix">Apply Suggested 60/35/5 + Bond Tent + 3-Bucket</button>
      </div>
      ${
        b1
          ? `
      <div class="callout ${b1.zone === 'safe' ? 'callout-green' : ''}" style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div>
            <strong>Bucket-1 Safe Reserve (Bonds + Cash at Age ${b1.anchorAge}): ${b1.bucket1Pct}%</strong> ${termInfoBtn('term-bucket1', 'Explain Bucket-1 Shortfall Guardrail')}
            · Covers <strong>${b1.bucket1Years >= 99 ? '99+' : b1.bucket1Years} yrs</strong> of <strong>${esc(fmtCompact(b1.shortfallReal))}/yr</strong> portfolio shortfall
            <span class="muted-sm">(Guardrail corridor: 5–8 yrs · Safe ≤${b1.safeMax}%, Caution ≤${b1.cautionMax}% at age ${b1.anchorAge})</span>
          </div>
          <span class="badge ${b1.zone === 'safe' ? 'badge-green' : b1.zone === 'caution' ? 'badge-amber' : 'badge-red'}">
            ${b1.zone === 'safe' ? 'Safe Zone' : b1.zone === 'caution' ? 'Caution Zone' : 'Danger Zone (>Cap)'}
          </span>
        </div>
        ${
          plan.portfolio.rebalanceMode === 'shortfall_guardrails'
            ? `<div class="muted-sm" style="margin-top:6px">Shortfall-Guardrail Rebalancing active: ${b1.refills} recovery refills (≤5→7 yrs) · ${b1.trims} surplus trims (≥8→6 yrs) · ${b1.crashHolds} crash equity-sell holds · Median End ${esc(fmtCompact(b1.guardrailEndingReal))} vs. Fixed % ${esc(fmtCompact(b1.fixedEndingReal))}.</div>`
            : ''
        }
      </div>`
          : ''
      }
      ${renderGlidePathChart(rows, Number(hh.primary.retireAge))}
      <div class="form-grid-4" style="margin-top:14px">
        <div class="field"><label>Retirement Target Equities (%)</label><input id="wm-eq" type="number" min="20" max="90" step="5" value="${plan.portfolio.targetEquityPct}" /></div>
        <div class="field"><label>Maintain Until Age</label><input id="wm-until" type="number" min="65" max="100" value="${plan.portfolio.maintainUntilAge}" /></div>
        <div class="field">
          <label for="wm-rebalance-mode">Rebalancing Rule ${termInfoBtn('term-bucket1', 'Explain Shortfall-Guardrail Rebalancing')}</label>
          <select id="wm-rebalance-mode">
            <option value="fixed_mix" ${(plan.portfolio.rebalanceMode || 'fixed_mix') === 'fixed_mix' ? 'selected' : ''}>Fixed % Rebalancing</option>
            <option value="shortfall_guardrails" ${plan.portfolio.rebalanceMode === 'shortfall_guardrails' ? 'selected' : ''}>Bucket-1 Shortfall Guardrails (5–8 Yr)</option>
          </select>
        </div>
        <div class="field">
          <label>Bond Tent &amp; Glide Buffers</label>
          <label class="check-row" style="margin-top:4px"><input id="wm-tent-on" type="checkbox" ${plan.portfolio.useBondTent ? 'checked' : ''} /> <span>5-Yr Bond Tent (+${plan.portfolio.bondTentExtraBondsPct}%) ${termInfoBtn('term-bond-tent', 'Explain 5-Yr Bond Tent')}</span></label>
          <label class="check-row" style="margin-top:4px"><input id="wm-glide-5yr" type="checkbox" ${plan.portfolio.preRetireGlide5Yr ? 'checked' : ''} /> <span>5-Yr Pre-Retire Glide</span></label>
          <label class="check-row" style="margin-top:4px"><input id="wm-3bucket-on" type="checkbox" ${wdCfg.threeBucketShield ? 'checked' : ''} /> <span>3-Bucket Cash Shield (2-Yr Cash) ${termInfoBtn('term-three-bucket', 'Explain 3-Bucket Cash Shield')}</span></label>
          <label class="check-row" style="margin-top:4px"><input id="wm-rev-glide" type="checkbox" ${plan.portfolio.reverseGlideOnFloor ? 'checked' : ''} /> <span>Reverse Glide Path (raise equities after SS/pension floor)</span></label>
        </div>
      </div>
      <div class="form-grid-4" style="margin-top:8px">
        <div class="field"><label>Bond Tent Extra Bonds (%)</label><input id="wm-tent" type="number" min="0" max="30" step="5" value="${plan.portfolio.bondTentExtraBondsPct}" /></div>
        ${
          plan.portfolio.reverseGlideOnFloor
            ? `<div class="field"><label>Reverse Glide Floor (% Spend)</label><input id="wm-rev-floor" type="number" min="20" max="100" step="5" value="${plan.portfolio.reverseGlideFloorPct ?? 60}" /></div>
               <div class="field"><label>Post-Floor Equity Target (%)</label><input id="wm-rev-eq" type="number" min="50" max="90" step="5" value="${plan.portfolio.reverseGlideEquityPct ?? 75}" /></div>`
            : ''
        }
      </div>
    </div>`
        : ''
    }

    ${
      showSsMix
        ? `
    <!-- ASSET LOCATION ADVISOR -->
    <div class="card" data-help="card-asset-loc">
      <div class="card-header">
        <div>
          <h2 class="card-title">Asset Location Tax-Alpha Advisor ${termInfoBtn('term-asset-location', 'Explain Asset Location Tax Alpha')} <span class="hh-q">?</span></h2>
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
          <tfoot>
            <tr>
              <td>Total Portfolio</td>
              <td class="num">${esc(fmtCompact(loc.buckets.reduce((s, b) => s + (Number(b.balance) || 0), 0)))}</td>
              <td class="num">${esc(fmtCompact(loc.buckets.reduce((s, b) => s + (Number(b.recEquities) || 0), 0)))}</td>
              <td class="num">${esc(fmtCompact(loc.buckets.reduce((s, b) => s + (Number(b.recBonds) || 0), 0)))}</td>
              <td class="num">${esc(fmtCompact(loc.buckets.reduce((s, b) => s + (Number(b.recCash) || 0), 0)))}</td>
              <td class="muted-sm">${loc.buckets.length} tax buckets</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>

    <!-- SOCIAL SECURITY 9x9 HEATMAP -->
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

      ${(() => {
        const pLabel = hh.primary?.name || 'Primary';
        const sLabel = hh.spouse?.name || 'Spouse';
        const curP = Number(hh.primary.ssClaimAge);
        const curS = Number(hh.spouse?.ssClaimAge || 67);
        return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0 8px;font-size:12px;color:var(--muted)">
        ${
          ssMap.hasSpouse
            ? `<div><strong>How to read:</strong> <span style="color:var(--text)">Rows (↓) = ${esc(pLabel)}’s claim age</span> · <span style="color:var(--text)">Columns (→) = ${esc(sLabel)}’s claim age</span></div>`
            : `<div><strong>How to read:</strong> <span style="color:var(--text)">Columns (→) = ${esc(pLabel)}’s claim age</span></div>`
        }
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
          <span style="display:inline-flex;align-items:center;gap:5px"><span style="width:12px;height:12px;border-radius:3px;border:2px solid var(--text);display:inline-block"></span> Current (${esc(pLabel)} @ ${curP}${ssMap.hasSpouse ? ` · ${esc(sLabel)} @ ${curS}` : ''})</span>
          <span style="display:inline-flex;align-items:center;gap:5px"><span style="width:12px;height:12px;border-radius:3px;box-shadow:inset 0 0 0 2px var(--accent);display:inline-block"></span> Highest Payout (${esc(pLabel)} @ ${ssMap.best.pClaimAge}${ssMap.hasSpouse ? ` · ${esc(sLabel)} @ ${ssMap.best.sClaimAge}` : ''})</span>
        </div>
      </div>

      <div class="table-wrap">
        <table class="heatmap-table">
          <thead>
            ${
              ssMap.hasSpouse
                ? `<tr>
                    <th rowspan="2" style="vertical-align:middle;white-space:nowrap;text-align:left;padding:6px 8px;border-bottom:1px solid var(--border)">
                      <div style="font-size:10.5px;color:var(--muted)">${esc(sLabel)} (Cols) →</div>
                      <div style="font-size:11px;color:var(--text);font-weight:700;margin-top:2px">↓ ${esc(pLabel)} (Rows)</div>
                    </th>
                    <th colspan="${ssMap.ages.length}" style="color:var(--text);font-weight:700;font-size:12px;padding:5px 4px;border-bottom:1px solid var(--border);background:var(--surface-soft);border-radius:6px 6px 0 0">
                      ${esc(sLabel)}’s Claiming Age →
                    </th>
                  </tr>
                  <tr>
                    ${ssMap.ages.map((a) => `<th>Age ${a}</th>`).join('')}
                  </tr>`
                : `<tr>
                    <th>${esc(pLabel)} Claim Age →</th>
                    ${ssMap.ages.map((a) => `<th>Age ${a}</th>`).join('')}
                  </tr>`
            }
          </thead>
          <tbody>
            ${
              ssMap.hasSpouse
                ? ssMap.grid
                    .map(
                      (row, ri) => `
                    <tr>
                      <th style="white-space:nowrap;text-align:left;padding:4px 8px;color:var(--text)">${esc(pLabel)} · ${ssMap.ages[ri]}</th>
                      ${row
                        .map((cell) => {
                          const isCur = cell.pClaimAge === curP && cell.sClaimAge === curS;
                          const isBest = cell.pClaimAge === ssMap.best.pClaimAge && cell.sClaimAge === ssMap.best.sClaimAge;
                          const tip = `${pLabel} @ Age ${cell.pClaimAge} (${fmtMoney(cell.pMonthly)}/mo) + ${sLabel} @ Age ${cell.sClaimAge} (${fmtMoney(cell.sMonthly)}/mo) → ${fmtCompact(cell.cumulativeReal)} · Survivor: ${fmtMoney(cell.survivorMonthly)}/mo · Break-even: Age ${cell.breakEvenAge}`;
                          return `<td class="heatmap-cell ${isCur ? 'selected' : ''} ${isBest ? 'optimal' : ''}" style="${heatColor(cell.cumulativeReal)}" data-ss-p="${cell.pClaimAge}" data-ss-s="${cell.sClaimAge}" title="${esc(tip)}">${esc(fmtCompact(cell.cumulativeReal))}</td>`;
                        })
                        .join('')}
                    </tr>`
                    )
                    .join('')
                : `<tr>
                    <th>Payout</th>
                    ${ssMap.grid[0]
                      .map((cell) => {
                        const isCur = cell.pClaimAge === curP;
                        const isBest = cell.pClaimAge === ssMap.best.pClaimAge;
                        const tip = `${pLabel} @ Age ${cell.pClaimAge} (${fmtMoney(cell.pMonthly)}/mo) → ${fmtCompact(cell.cumulativeReal)} · Break-even: Age ${cell.breakEvenAge}`;
                        return `<td class="heatmap-cell ${isCur ? 'selected' : ''} ${isBest ? 'optimal' : ''}" style="${heatColor(cell.cumulativeReal)}" data-ss-p="${cell.pClaimAge}" data-ss-s="67" title="${esc(tip)}">${esc(fmtCompact(cell.cumulativeReal))}</td>`;
                      })
                      .join('')}
                  </tr>`
            }
          </tbody>
        </table>
      </div>`;
      })()}
    </div>`
        : ''
    }
  `;

  root.querySelectorAll('[data-wd-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-wd-subtab');
      if (store.setActiveWithdrawalsTab) store.setActiveWithdrawalsTab(next);
      else {
        store.activeWithdrawalsTab = next;
        store.emit();
      }
    });
  });

  // Wire Layer 3: Dynamic Spending Policy cards
  root.querySelectorAll('[data-pick-spending]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const newPol = btn.getAttribute('data-pick-spending');
      const oldPol = resolveWithdrawalConfig(store.activePlan).spendingPolicy;
      if (!newPol || newPol === oldPol) return;
      const polName = SPENDING_POLICIES.find((p) => p.id === newPol)?.name || newPol;
      const beforeSnap = captureAdvisorSnapshot(store);
      store.mutateActivePlan((p) => {
        p.strategy.spendingPolicy = newPol;
        if (newPol === 'guyton_klinger') p.strategy.withdrawalMethod = 'guardrails';
      });
      const afterSnap = captureAdvisorSnapshot(store);
      showChoiceAdvisor(store, {
        knob: 'spendingPolicy',
        params: { newPolicy: newPol, policyName: polName },
        beforeSnap,
        afterSnap,
        undoFn: () => store.mutateActivePlan((p) => { p.strategy.spendingPolicy = oldPol; }),
      });
    });
  });

  // Wire Risk-Based Guardrail parameter inputs
  const updateRbg = (mutator) => {
    store.mutateActivePlan((p) => {
      if (!p.strategy.riskGuardrails) p.strategy.riskGuardrails = { ...rbgCfg };
      mutator(p.strategy.riskGuardrails);
    });
  };
  root.querySelector('#rbg-target')?.addEventListener('change', (e) => {
    const val = Math.min(92, Math.max(65, parseInt(e.target.value, 10) || 80));
    updateRbg((rg) => {
      rg.targetSuccess = val;
      if ((rg.upperSuccess || 95) <= val + 4) rg.upperSuccess = Math.min(99, val + 10);
      if ((rg.lowerSuccess || 60) >= val - 4) rg.lowerSuccess = Math.max(35, val - 15);
    });
  });
  root.querySelector('#rbg-upper')?.addEventListener('change', (e) => {
    const val = Math.min(99, Math.max(85, parseInt(e.target.value, 10) || 95));
    updateRbg((rg) => { rg.upperSuccess = val; });
  });
  root.querySelector('#rbg-lower')?.addEventListener('change', (e) => {
    const val = Math.min(75, Math.max(35, parseInt(e.target.value, 10) || 60));
    updateRbg((rg) => { rg.lowerSuccess = val; });
  });
  root.querySelector('#rbg-floor')?.addEventListener('change', (e) => {
    updateRbg((rg) => { rg.floorAtEssential = e.target.checked; });
  });

  // Wire Layer 1: Account Drawdown Order cards
  root.querySelectorAll('[data-pick-drawdown]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const newOrder = btn.getAttribute('data-pick-drawdown');
      const oldOrder = resolveWithdrawalConfig(store.activePlan).drawdownOrder;
      if (!newOrder || newOrder === oldOrder) return;
      const orderName = DRAWDOWN_ORDERS.find((w) => w.id === newOrder)?.name || newOrder;
      const beforeSnap = captureAdvisorSnapshot(store);
      store.mutateActivePlan((p) => {
        p.strategy.drawdownOrder = newOrder;
        p.strategy.withdrawalMethod = newOrder;
      });
      const afterSnap = captureAdvisorSnapshot(store);
      showChoiceAdvisor(store, {
        knob: 'drawdownOrder',
        params: { newOrder, orderName },
        beforeSnap,
        afterSnap,
        undoFn: () => store.mutateActivePlan((p) => {
          p.strategy.drawdownOrder = oldOrder;
          p.strategy.withdrawalMethod = oldOrder;
        }),
      });
    });
  });

  // Wire Layer 2: Portfolio Glide Path, Bond Tent & independent 3-Bucket Shield
  root.querySelector('#btn-apply-suggested-mix')?.addEventListener('click', () => {
    store.mutateActivePlan((p) => {
      p.portfolio.targetEquityPct = 60;
      p.portfolio.targetBondPct = 35;
      p.portfolio.targetCashPct = 5;
      p.portfolio.useBondTent = true;
      p.portfolio.bondTentExtraBondsPct = 15;
      p.strategy.threeBucketShield = true;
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
  root.querySelector('#wm-rebalance-mode')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.rebalanceMode = e.target.value; });
  });
  root.querySelector('#wm-glide-5yr')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.preRetireGlide5Yr = e.target.checked; });
  });
  root.querySelector('#wm-rev-glide')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.reverseGlideOnFloor = e.target.checked; }, { immediate: true });
  });
  root.querySelector('#wm-rev-floor')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.reverseGlideFloorPct = Math.max(20, Math.min(100, parseInt(e.target.value, 10) || 60)); });
  });
  root.querySelector('#wm-rev-eq')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.reverseGlideEquityPct = Math.max(50, Math.min(90, parseInt(e.target.value, 10) || 75)); });
  });
  root.querySelector('#wm-tent-on')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.portfolio.useBondTent = e.target.checked; });
  });
  root.querySelector('#wm-3bucket-on')?.addEventListener('change', (e) => {
    const enabled = e.target.checked;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => { p.strategy.threeBucketShield = enabled; });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'threeBucketShield',
      params: { enabled },
      beforeSnap,
      afterSnap,
      undoFn: () => store.mutateActivePlan((p) => { p.strategy.threeBucketShield = !enabled; }),
    });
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
