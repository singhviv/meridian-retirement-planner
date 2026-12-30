import { esc, fmtCompact, fmtMoney, displayFromNominal } from '../format.js';
import { compareRothPolicies, analyzeRothTaxFundingStrategies, ROTH_POLICIES } from '../../engine/optimizers.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { captureAdvisorSnapshot, showChoiceAdvisor } from '../choiceAdvisor.js';
import { termInfoBtn } from '../termGlossary.js';

export function renderRothView(root, store) {
  const plan = store.activePlan;
  const dm = store.dollarMode;
  const isStreamlined = store.uxMode !== 'classic';
  const isAdv = !isStreamlined || store.detailLevel === 'advanced';
  const demo = getDemoVideoForView('roth');
  const cmp = compareRothPolicies(plan);
  const funding = analyzeRothTaxFundingStrategies(plan, cmp);
  const activePol = plan.strategy.rothPolicy || 'none';
  const activePolObj = cmp.policies.find((p) => p.id === activePol) || cmp.policies[0];
  const activeRows = (activePolObj?.rows || []).filter(
    (r) => r.age >= Number(plan.strategy.rothStartAge) - 1 && r.age <= Number(plan.strategy.rothEndAge) + 2
  );

  const policyTableHtml = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Conversion Strategy</th>
              <th class="num">Total Converted</th>
              <th class="num">Lifetime Taxes</th>
              <th class="num">${isStreamlined ? 'Medicare Surcharges' : 'Total IRMAA'}</th>
              <th class="num">Heir After-Tax Legacy</th>
              <th class="num">Net Gain vs. None</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${cmp.policies
              .map((p) => {
                const isSelected = p.id === activePol;
                const isRec = p.id === cmp.recommended.id;
                return `
                  <tr class="${isSelected ? 'row-active' : ''}">
                    <td>
                      <strong>${esc(p.name)}</strong>
                      ${isRec ? ' <span class="badge badge-green">Recommended</span>' : ''}
                      ${isSelected ? ' <span class="badge badge-blue">Active</span>' : ''}
                      ${p.overConverts ? ' <span class="badge badge-amber" title="Converting higher brackets reduces net family wealth vs. the recommended path">Over-Converts</span>' : ''}
                    </td>
                    <td class="num">${esc(fmtCompact(p.totalConvertedReal))}</td>
                    <td class="num">${esc(fmtCompact(p.lifetimeTaxesReal))}</td>
                    <td class="num">${esc(fmtCompact(p.lifetimeIrmaaReal))} <span class="muted-sm">(${p.irmaaYears}y)</span></td>
                    <td class="num"><strong>${esc(fmtCompact(p.heirLegacyReal))}</strong> <span class="muted-sm">(${p.heirTaxFreeSharePct}% free)</span></td>
                    <td class="num" style="color:${p.netGainVsNone >= 0 ? 'var(--accent)' : 'var(--red)'}">
                      <strong>${p.netGainVsNone >= 0 ? '+' : ''}${esc(fmtCompact(p.netGainVsNone))}</strong>
                    </td>
                    <td>
                      <button type="button" class="btn btn-xs ${isSelected ? 'btn-primary' : 'btn-secondary'}" data-pick-roth="${p.id}">
                        ${isSelected ? 'Selected' : 'Select'}
                      </button>
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="callout" style="margin-top:12px">
        <strong>Pre-59½ Roth Ladder &amp; 401(k) Rollover Rules:</strong>
        Withdraw Roth contributions (currently <strong>${Number(plan.accounts.rothBasisPct) || 40}%</strong> of Roth balance) + 5-year-seasoned conversions tax- &amp; penalty-free while converting Traditional IRA dollars to refill the pipeline (pay ordinary tax outside the IRA via Brokerage/Cash).
        <span class="muted-sm">Watch-outs: (1) Roll any <strong>Roth 401(k)</strong> into an established Roth IRA before drawing (Roth 401(k) pulls are pro-rated with earnings); (2) For <strong>Rule of 55</strong>, roll prior 401(k)s into your separating employer’s 401(k) first and confirm it won’t force an IRA lump sum.</span>
      </div>`;

  const diag = cmp.diagnostics || {};
  const threeRHtml = `
    <div class="card" data-help="card-roth-3r">
      <div class="card-header">
        <div>
          <h2 class="card-title">Should You Convert? Rate · Runway · Recipient Checkup <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Converting everything to $0 often loses to a measured bracket plan + QCDs. Check these 3 rules first.</p>
        </div>
        ${
          diag.isLargeIra
            ? `<span class="badge badge-blue">Large Pre-Tax IRA (${esc(fmtCompact(diag.preTaxNow))})</span>`
            : `<span class="badge badge-green">Conversion Runway: ${diag.runwayYears} yrs</span>`
        }
      </div>
      ${
        diag.overConversionWarn
          ? `<div class="callout callout-amber" id="roth-overconv-warn" style="margin-bottom:12px">
              <strong>⚠ Over-Conversion Alert:</strong> <em>${esc(diag.activePolicyName)}</em> leaves heirs <strong>${esc(fmtCompact(Math.max(0, diag.overConvLossVsRecReal)))} behind</strong> <em>${esc(diag.bestPolicyName)}</em> due to higher upfront brackets &amp; Medicare surcharges. Measured bracket-filling beats forcing the balance to $0.
            </div>`
          : ''
      }
      <div class="roth-fund-kpis">
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">1. Rate (Now vs. RMDs)</span>
          <strong>${diag.avgConvFedPct}% → ${diag.avgRmdFedPct}%</strong>
          <small>${diag.avgRmdFedPct > diag.avgConvFedPct ? 'Future RMD rate is higher — bracket-fill wins' : 'Rates are close — avoid jumping into 24%+'}</small>
        </div>
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">2. Runway (Before RMD Age ${diag.rmdAge})</span>
          <strong>${diag.runwayYears} yrs left</strong>
          <small>${diag.isLargeIra ? 'Large IRA grows faster than low brackets — aim for smoothing + QCDs' : 'Annual repeatable bracket conversions compound smoothly'}</small>
        </div>
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">3. Recipient (10-Yr Inherited IRA)</span>
          <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
            <select id="roth-heir-rate" class="input-inline" aria-label="Heir marginal tax rate">
              ${[0.12, 0.22, 0.24, 0.32, 0.35, 0.37]
                .map((r) => `<option value="${r}" ${Math.abs((plan.household.heirMarginalRate || 0.32) - r) < 0.005 ? 'selected' : ''}>Heirs @ ${Math.round(r * 100)}%</option>`)
                .join('')}
            </select>
          </div>
          <small>Inherited IRA ≈ <strong>${diag.heirCentsOnDollar}¢</strong>/$ vs. <strong>100¢</strong> Roth</small>
        </div>
      </div>
    </div>`;

  const cashStrategiesHtml = `
      <h3 class="roth-sub-title">6 Strategies to Source Conversion Tax Cash While Minimizing Overall Taxes</h3>
      <div class="roth-strategy-grid">
        ${funding.strategies
          .map(
            (st) => `
            <div class="roth-strat-card">
              <div class="roth-strat-top">
                <strong>${esc(st.name)}</strong>
                <span class="badge badge-${st.badgeTone}">${esc(st.badge)}</span>
              </div>
              <div class="roth-strat-fit">${esc(st.fit)}</div>
              <p class="roth-strat-body">${esc(st.how)}</p>
              <div class="roth-strat-line roth-strat-pro"><span>✓ Tax Advantage:</span> ${esc(st.taxBenefit)}</div>
              <div class="roth-strat-line roth-strat-con"><span>⚠ Watch-Out:</span> ${esc(st.watchOut)}</div>
            </div>`
          )
          .join('')}
      </div>`;

  const auditTableHtml = `
      <div class="table-wrap" style="max-height:360px;overflow-y:auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>Year / Age</th>
              <th class="num">MAGI</th>
              <th class="num">Bracket Room</th>
              <th class="num">${isStreamlined ? 'Medicare Room' : 'IRMAA Room'}</th>
              <th class="num">ACA Room (&lt;65)</th>
              <th>Binding Limiter</th>
              <th class="num">Planned Conversion</th>
              <th>${isStreamlined ? 'Medicare Tier' : 'IRMAA Tier'}</th>
            </tr>
          </thead>
          <tbody>
            ${activeRows
              .map((r) => {
                const sc = (v) => displayFromNominal(v, r.inflFactor, dm);
                const acaRoomVal = r.rothAudit?.acaRoom;
                const acaRoomHtml =
                  acaRoomVal != null
                    ? acaRoomVal <= 0
                      ? '<strong style="color:var(--red)">$0 (At/Over Cliff)</strong>'
                      : esc(fmtMoney(sc(acaRoomVal)))
                    : plan.strategy.acaCliffGuard
                      ? `<span class="muted-sm">${r.age >= 65 ? 'N/A (65+)' : r.rothAudit?.limiter === 'Outside Window' ? 'Outside Window' : 'Not ACA Yr'}</span>`
                      : '<span class="muted-sm">Guard OFF</span>';
                return `
                  <tr class="${r.irmaaTier > 0 ? 'row-warn' : ''}">
                    <td><strong>${r.year}</strong> · Age ${r.age}</td>
                    <td class="num">${esc(fmtMoney(sc(r.magi)))}</td>
                    <td class="num">${esc(fmtMoney(sc(r.rothAudit?.bracketRoom || 0)))}</td>
                    <td class="num">${r.rothAudit?.irmaaRoom != null ? esc(fmtMoney(sc(r.rothAudit.irmaaRoom))) : 'N/A (<63)'}</td>
                    <td class="num">${acaRoomHtml}</td>
                    <td><span class="badge">${esc(r.rothAudit?.limiter || '—')}</span></td>
                    <td class="num"><strong style="color:var(--accent)">${esc(fmtMoney(sc(r.rothConversion)))}</strong></td>
                    <td><span class="badge ${r.irmaaTier > 0 ? 'badge-amber' : 'badge-green'}">Tier ${r.irmaaTier}</span></td>
                  </tr>`;
              })
              .join('')}
          </tbody>
          ${
            activeRows.length
              ? (() => {
                  const totConv = activeRows.reduce(
                    (s, r) => s + displayFromNominal(r.rothConversion || 0, r.inflFactor, dm),
                    0
                  );
                  return `
          <tfoot>
            <tr>
              <td>Window Total (${activeRows.length} yrs)</td>
              <td class="num">—</td>
              <td class="num">—</td>
              <td class="num">—</td>
              <td class="num">—</td>
              <td>—</td>
              <td class="num">${esc(fmtMoney(totConv))}</td>
              <td>—</td>
            </tr>
          </tfoot>`;
                })()
              : ''
          }
        </table>
      </div>`;

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Roth Conversion &amp; Tax Map</h1>
        <p class="view-subtitle">${
          isStreamlined
            ? 'Convert pre-tax IRAs into tax-free Roth during low-income years while guarding Pre-65 ACA subsidies and Medicare surcharges.'
            : 'Compare 7 multi-year Roth strategies (including the Pre-59½ Roth Conversion Ladder) to minimize lifetime taxes, avoid 2-year Medicare IRMAA cliffs, and maximize SECURE 2.0 heir wealth.'
        }</p>
      </div>
      <div class="btn-row">
        <a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>
        <button type="button" class="btn btn-primary" id="btn-apply-rec-roth">Apply Recommended (${esc(cmp.recommended.short)})</button>
      </div>
    </div>

    ${threeRHtml}

    ${
      isStreamlined
        ? `
    <div class="card" data-help="card-roth-table">
      <div class="card-header">
        <div>
          <h2 class="card-title">Active Strategy &amp; Top Recommendation <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Active: <strong>${esc(activePolObj.name)}</strong> (${esc(fmtCompact(activePolObj.totalConvertedReal))} converted · ${activePolObj.netGainVsNone >= 0 ? '+' : ''}${esc(fmtCompact(activePolObj.netGainVsNone))} vs. no conversions).</p>
        </div>
        <span class="badge badge-green">Recommended: ${esc(cmp.recommended.name)}</span>
      </div>
      <details class="ux-drawer" ${isAdv ? 'open' : ''}>
        <summary>Compare All 7 Multi-Year Roth Policies (${cmp.policies.length} strategies · Best gain: +${esc(fmtCompact(Math.max(0, cmp.recommended.netGainVsNone)))})</summary>
        <div class="ux-drawer-body">${policyTableHtml}</div>
      </details>
    </div>`
        : `
    <div class="card" data-help="card-roth-table">
      <div class="card-header">
        <div>
          <h2 class="card-title">7-Policy Multi-Year Roth Conversion Explorer <span class="hh-q">?</span></h2>
          <p class="card-subtitle">All figures in Today's $ purchasing power so strategies compare apples to apples.</p>
        </div>
        <span class="badge badge-green">Recommended: ${esc(cmp.recommended.name)}</span>
      </div>
      ${policyTableHtml}
    </div>`
    }

    <div class="grid-2">
      <div class="card" data-help="card-roth-funding">
        <div class="card-header">
          <div>
            <h2 class="card-title">Conversion Tax Funding &amp; Age-75 401(k) Target <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Compare <strong>Brokerage/Cash funding</strong> (maximizes Roth compounding) vs. <strong>Pre-Tax 401(k)/IRA withholding</strong> (avoids idle cash drag &amp; slashes Age-75 RMD/Widow exposure).</p>
          </div>
        </div>
        ${(() => {
          const target75 = Math.max(0, Number(plan.strategy.targetPreTaxAt75 ?? 200000));
          const activeRowsAll = activePolObj?.rows || [];
          const row75 = activeRowsAll.find((r) => r.age >= 75) || activeRowsAll[activeRowsAll.length - 1];
          const proj75Real = row75 ? Math.round((Number(row75.preTax) || 0) / Math.max(0.1, Number(row75.inflFactor) || 1)) : 0;
          const pctFill = target75 > 0 ? Math.min(100, Math.round((proj75Real / Math.max(target75, proj75Real, 1)) * 100)) : 100;
          const overTarget = proj75Real > target75;
          const rmdEst = Math.round(proj75Real / 24.6);
          return `
        <div class="callout ${plan.strategy.rothTaxSource === 'ira' ? 'callout-blue' : 'callout-green'}">
          ${
            plan.strategy.rothTaxSource === 'ira'
              ? `<strong>Pre-Tax 401(k)/IRA Funding Active:</strong> Conversion taxes are withheld directly from Pre-Tax without sitting in low-yield cash—shrinking RMDs and Widow's Single-filer exposure (10% penalty applies only before age 59½).`
              : `<strong>Brokerage / Cash Funding Active:</strong> Keeps 100% of converted dollars compounding in Roth (<strong>+${esc(fmtCompact(Math.max(0, cmp.fundingComparison.brokerageAdvantageReal)))}</strong> heir legacy vs. IRA withholding on <em>${esc(cmp.fundingComparison.policyName)}</em>).`
          }
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="roth-tax-source">Tax Payment Source</label>
            <select id="roth-tax-source">
              <option value="brokerage" ${plan.strategy.rothTaxSource === 'brokerage' ? 'selected' : ''}>Pay from Taxable Brokerage / Cash</option>
              <option value="ira" ${plan.strategy.rothTaxSource === 'ira' ? 'selected' : ''}>Withhold from Converted 401(k)/IRA (RMD-Shrink)</option>
            </select>
          </div>
          <div class="field">
            <label for="roth-target-75">Target 401(k) @ Age 75 ($)</label>
            <input id="roth-target-75" type="number" step="25000" min="0" value="${target75}" />
          </div>
          <div class="field">
            <label for="roth-irmaa-buf">${isStreamlined ? 'Medicare Surcharge Cushion ($)' : 'IRMAA Cliff Safety Buffer ($)'} ${termInfoBtn('term-irmaa-buffer', 'Explain IRMAA safety buffer')}</label>
            <input id="roth-irmaa-buf" type="number" step="500" min="0" max="25000" value="${plan.strategy.irmaaBuffer}" />
          </div>
        </div>
        <div class="v2-target-meter">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px">
            <span><strong>3-Pronged 401(k) Attack @ Age 75:</strong> Projected <strong>${esc(fmtCompact(proj75Real))}</strong> (~${esc(fmtMoney(rmdEst))}/yr RMD)</span>
            <span class="badge ${overTarget ? 'badge-amber' : 'badge-green'}">${overTarget ? `+${esc(fmtCompact(proj75Real - target75))} above ${esc(fmtCompact(target75))} goal` : `Meets ≤${esc(fmtCompact(target75))} target ✓`}</span>
          </div>
          <div class="v2-meter-bar"><div class="v2-meter-fill ${overTarget ? 'over' : ''}" style="width:${pctFill}%"></div></div>
          <div class="muted-sm">Combines (1) Pre-75 Living Draws + (2) Bonds/REITs in 401(k) + (3) Roth Conversions${plan.strategy.rothTaxSource === 'ira' ? ' & Pre-Tax Tax Withholding' : ''}.</div>
        </div>`;
        })()}
        <label class="check-row" style="margin-top:10px">
          <input type="checkbox" id="roth-keep-floor" ${plan.strategy.preservePreTaxFloor ? 'checked' : ''} />
          <span><strong>Never Convert to $0 (Reserve Target Floor):</strong> Stop conversions once Pre-Tax drops to your Target 401(k) floor so RMDs soak up <strong>0% Standard &amp; Senior Deductions</strong>, QCDs &amp; future medical/LTC deductions.</span>
        </label>
        <label class="check-row" style="margin-top:8px">
          <input type="checkbox" id="roth-aca-guard" ${plan.strategy.acaCliffGuard ? 'checked' : ''} />
          <span><strong>${isStreamlined ? 'Protect Pre-65 Health Subsidies (ACA 400% FPL)' : 'ACA 400% FPL Cliff Guard (Pre-65)'} ${termInfoBtn('term-aca-cliff', 'Explain 400% FPL ACA Cliff')}:</strong> Cap voluntary Roth conversions below 400% FPL (exact annual limits appear in <strong>ACA Room (&lt;65)</strong> below; does not restrict baseline income or spending draws).</span>
        </label>
      </div>

      <div class="card" data-calc="card-roth-window">
        <div class="card-header">
          <div>
            <h2 class="card-title">Conversion Window &amp; Age 70½ QCDs ${termInfoBtn('term-qcd', 'Explain Age 70½ QCDs')} <span class="hh-q">?</span></h2>
            <p class="card-subtitle">Target early-retirement gap years before RMDs start, and offset RMDs with tax-free QCDs.</p>
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field"><label>Start Age</label><input id="roth-start" type="number" min="45" max="80" value="${plan.strategy.rothStartAge}" /></div>
          <div class="field"><label>End Age</label><input id="roth-end" type="number" min="50" max="85" value="${plan.strategy.rothEndAge}" /></div>
          <div class="field"><label>Annual QCD @ 70½+ ($) ${termInfoBtn('term-qcd', 'Explain Qualified Charitable Distributions')}</label><input id="roth-qcd" type="number" min="0" max="${plan.household.includeSpouse ? 222000 : 111000}" step="1000" value="${plan.strategy.qcdAnnual}" /></div>
        </div>
        <p class="muted-sm" style="margin-top:10px">Qualified Charitable Distributions (QCDs, up to <strong>$${plan.household.includeSpouse ? '222,000/couple' : '111,000/yr'}</strong> in 2026) transfer directly from Pre-Tax IRAs to 501(c)(3) charities starting at age 70½, satisfying RMDs with zero AGI or Medicare surcharge impact.</p>
      </div>
    </div>

    <div class="card" data-help="card-roth-cash-strategies">
      <div class="card-header">
        <div>
          <h2 class="card-title">Funding Roth Conversions: Cash-Sourcing Waterfall <span class="hh-q">?</span></h2>
          <p class="card-subtitle">
            How to raise cash for your estimated conversion tax bill on <strong>${esc(funding.policyName)}</strong> (${esc(funding.windowLabel)}${funding.isFallbackToRec ? ' · previewing Recommended policy' : ''}) without unnecessary capital gains or Medicare cliffs.
          </p>
        </div>
        <span class="badge ${funding.fundingGapReal === 0 ? 'badge-green' : 'badge-amber'}">
          ${funding.fundingGapReal === 0 ? '100% Covered Outside IRA' : `${funding.coveragePct}% Covered · Build ${esc(fmtCompact(funding.fundingGapReal))} War Chest`}
        </span>
      </div>

      <div class="roth-fund-kpis">
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">Est. Total Conversion Tax</span>
          <strong>${esc(fmtCompact(funding.totalEstConvTaxReal))}</strong>
          <small>Across ${funding.conversionYears} conversion yrs (Today's $)</small>
        </div>
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">Avg / Peak Annual Tax Cash</span>
          <strong>${esc(fmtCompact(funding.avgAnnualTaxReal))}/yr</strong>
          <small>Peak year: ${esc(fmtCompact(funding.peakAnnualTaxReal))}</small>
        </div>
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">Outside Cash + Brokerage</span>
          <strong>${esc(fmtCompact(funding.outsideLiquidityReal))}</strong>
          <small>Cash ${esc(fmtCompact(funding.cashAvail))} · Brok ${esc(fmtCompact(funding.brokerageAvail))} (~${funding.embeddedGainPct}% gain)</small>
        </div>
        <div class="roth-fund-kpi">
          <span class="roth-fund-kpi-lbl">Outside-Pay Heir Advantage</span>
          <strong style="color:var(--accent)">+${esc(fmtCompact(funding.brokerageAdvantageReal))}</strong>
          <small>vs. withholding tax inside IRA</small>
        </div>
      </div>

      <h3 class="roth-sub-title">Recommended Cash-Funding Waterfall (Lowest Tax Drag First)</h3>
      <div class="table-wrap" style="margin-bottom:18px">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:60px">Order</th>
              <th>Cash Source</th>
              <th class="num">Plan Allocation</th>
              <th>Extra Tax Impact</th>
              <th>How It Works for Your Plan</th>
            </tr>
          </thead>
          <tbody>
            ${funding.waterfall
              .map(
                (w) => `
                <tr>
                  <td><span class="badge badge-blue">Step ${w.step}</span></td>
                  <td><strong>${esc(w.source)}</strong></td>
                  <td class="num"><strong>${esc(fmtCompact(w.allocatedReal))}</strong></td>
                  <td><span class="badge ${w.extraTaxDrag.includes('0%') || w.extraTaxDrag.includes('Fully') || w.extraTaxDrag.includes('Minimal') ? 'badge-green' : 'badge-amber'}">${esc(w.extraTaxDrag)}</span></td>
                  <td class="muted-sm">${esc(w.detail)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr>
              <td>—</td>
              <td>Total Allocated Across Waterfall</td>
              <td class="num">${esc(fmtCompact(funding.waterfall.reduce((s, w) => s + (Number(w.allocatedReal) || 0), 0)))}</td>
              <td><span class="muted-sm">${funding.conversionYears} conv yr${funding.conversionYears === 1 ? '' : 's'}</span></td>
              <td class="muted-sm">Target lifetime conversion tax: ${esc(fmtCompact(funding.totalEstConvTaxReal))}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${
        isStreamlined
          ? `<details class="ux-drawer" ${isAdv ? 'open' : ''}>
              <summary>Explore 6 Tax-Minimizing Ways to Raise Conversion Cash</summary>
              <div class="ux-drawer-body">${cashStrategiesHtml}</div>
            </details>`
          : cashStrategiesHtml
      }
    </div>

    <div class="card" data-help="card-roth-audit">
      <div class="card-header">
        <div>
          <h2 class="card-title">Year-by-Year Headroom Audit <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Step 1: Taxable SS + Baseline Income → Step 2: Bracket Room → Step 3: 2-Year Medicare Surcharge Limit${plan.strategy.acaCliffGuard ? ' → Step 4: Pre-65 ACA 400% FPL Cap' : ''}.</p>
        </div>
      </div>
      ${
        isStreamlined
          ? `<details class="ux-drawer" ${isAdv ? 'open' : ''}>
              <summary>Inspect Year-by-Year Bracket, Medicare Surcharge &amp; ACA Headroom (${activeRows.length} yrs)</summary>
              <div class="ux-drawer-body">${auditTableHtml}</div>
            </details>`
          : auditTableHtml
      }
    </div>
  `;

  const pickRoth = (newPolicy) => {
    const oldPolicy = store.activePlan.strategy.rothPolicy;
    if (!newPolicy || newPolicy === oldPolicy) return;
    const policyName = ROTH_POLICIES.find((p) => p.id === newPolicy)?.name || newPolicy;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => { p.strategy.rothPolicy = newPolicy; });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'rothPolicy',
      params: { newPolicy, policyName },
      beforeSnap,
      afterSnap,
      undoFn: () => store.mutateActivePlan((p) => { p.strategy.rothPolicy = oldPolicy; }),
    });
  };

  root.querySelector('#btn-apply-rec-roth')?.addEventListener('click', () => pickRoth(cmp.recommended.id));
  root.querySelectorAll('[data-pick-roth]').forEach((btn) => {
    btn.addEventListener('click', () => pickRoth(btn.getAttribute('data-pick-roth')));
  });
  root.querySelector('#roth-tax-source')?.addEventListener('change', (e) => {
    const newVal = e.target.value;
    const oldVal = store.activePlan.strategy.rothTaxSource;
    if (newVal === oldVal) return;
    const beforeSnap = captureAdvisorSnapshot(store);
    store.mutateActivePlan((p) => { p.strategy.rothTaxSource = newVal; });
    const afterSnap = captureAdvisorSnapshot(store);
    showChoiceAdvisor(store, {
      knob: 'rothTaxSource',
      params: { value: newVal },
      beforeSnap,
      afterSnap,
      undoFn: () => store.mutateActivePlan((p) => { p.strategy.rothTaxSource = oldVal; }),
    });
  });
  root.querySelector('#roth-irmaa-buf')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.irmaaBuffer = parseFloat(e.target.value) || 0; });
  });
  root.querySelector('#roth-target-75')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.targetPreTaxAt75 = Math.max(0, parseFloat(e.target.value) || 0); });
  });
  root.querySelector('#roth-heir-rate')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.household.heirMarginalRate = parseFloat(e.target.value) || 0.32; });
  });
  root.querySelector('#roth-keep-floor')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.preservePreTaxFloor = e.target.checked; });
  });
  root.querySelector('#roth-aca-guard')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.acaCliffGuard = e.target.checked; });
  });
  root.querySelector('#roth-start')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.rothStartAge = parseInt(e.target.value, 10) || 60; });
  });
  root.querySelector('#roth-end')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.rothEndAge = parseInt(e.target.value, 10) || 74; });
  });
  root.querySelector('#roth-qcd')?.addEventListener('change', (e) => {
    store.mutateActivePlan((p) => { p.strategy.qcdAnnual = parseFloat(e.target.value) || 0; });
  });
}
