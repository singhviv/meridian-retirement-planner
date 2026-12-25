import { esc, fmtCompact, fmtMoney, displayAmount } from '../format.js';
import { getEffectiveAccounts, getBucketOwnerOptions } from '../../data/defaults.js';
import { compareRothPolicies, analyzeMedicareBridge, analyzeLtcOptions } from '../../engine/optimizers.js';
import { computeMilestones } from '../../engine/milestones.js';

export function renderSnapshotBody(container, store) {
  const sc = store.activeScenario;
  const plan = store.activePlan;
  const dm = store.dollarMode;
  const mc = store.getCachedMc();
  const sum = mc.base.summary;
  const inflEnd = sum.finalInflFactor || 1;
  const eff = getEffectiveAccounts(plan);

  const realEstateEq =
    Math.max(0, (Number(plan.realEstate.primary.marketValue) || 0) - (Number(plan.realEstate.primary.mortgageBalance) || 0)) +
    (plan.realEstate.rentals || []).reduce(
      (s, r) => s + Math.max(0, (Number(r.marketValue) || 0) - (Number(r.mortgageBalance) || 0)),
      0
    );

  const rothCmp = compareRothPolicies(plan);
  const bridge = analyzeMedicareBridge(plan, mc.base);
  const ltc = analyzeLtcOptions(plan);
  const today = new Date().toISOString().slice(0, 10);
  const nextDates = computeMilestones(plan).filter((m) => m.date >= today).slice(0, 5);

  const hh = plan.household;
  const names = hh.includeSpouse ? `${hh.primary.name} & ${hh.spouse.name}` : hh.primary.name;
  const ownerOpts = new Map(getBucketOwnerOptions(plan).map((o) => [o.value, o.label]));

  container.innerHTML = `
    <div class="snapshot-header">
      <div>
        <h2 class="serif-title" style="font-size:24px">${esc(sc?.name || 'Base Retirement Plan')} — Executive Snapshot</h2>
        <p class="muted-sm">${esc(names)} · State: ${esc(hh.state)}${hh.retirementState !== hh.state ? ` → ${esc(hh.retirementState)}` : ''} · Basis: ${dm === 'today' ? "Today's $" : "Future $"} · Generated ${new Date().toLocaleDateString()}</p>
      </div>
      <div class="snapshot-readiness" data-calc="kpi-success">
        <div class="muted-sm">Monte Carlo Readiness</div>
        <div class="big-pct">${mc.successRate}%</div>
        ${mc.successCi95 ? `<div class="muted-sm">95% CI ${mc.successCi95[0]}–${mc.successCi95[1]}%</div>` : ''}
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-card" data-calc="snap-investable">
        <div class="kpi-label">Investable Portfolio Today</div>
        <div class="kpi-value">${esc(fmtCompact(eff.totalInvestable))}</div>
        <div class="kpi-sub">Real Estate Eq: ${esc(fmtCompact(realEstateEq))}</div>
      </div>
      <div class="kpi-card" data-calc="kpi-ending">
        <div class="kpi-label">Median Ending Portfolio</div>
        <div class="kpi-value">${esc(fmtCompact(displayAmount(mc.medianEndingReal, inflEnd, dm)))}</div>
        <div class="kpi-sub">P10 Stress: ${esc(fmtCompact(displayAmount(mc.p10EndingReal, inflEnd, dm)))}</div>
      </div>
      <div class="kpi-card" data-calc="kpi-taxes">
        <div class="kpi-label">Lifetime Taxes + IRMAA</div>
        <div class="kpi-value">${esc(fmtCompact((dm === "today" ? sum.lifetimeTaxPlusIrmaaReal : sum.lifetimeTaxPlusIrmaaNominal)))}</div>
        <div class="kpi-sub">IRMAA: ${esc(fmtCompact(sum.lifetimeIrmaaReal))} (${sum.irmaaYears} yrs)</div>
      </div>
      <div class="kpi-card" data-calc="kpi-legacy">
        <div class="kpi-label">Heir After-Tax Legacy</div>
        <div class="kpi-value good">${esc(fmtCompact(displayAmount(mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal, inflEnd, dm)))}</div>
        <div class="kpi-sub">${sum.heirTaxFreeSharePct}% tax-free (SECURE 2.0)</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card" data-calc="plan-accounts">
        <h3 class="card-title" style="margin-bottom:10px">Current Tax Bucket Breakdown${plan.accounts?.snapshotDate ? ` <span class="muted-sm" style="font-weight:500">(As of ${esc(plan.accounts.snapshotDate)})</span>` : ''}</h3>
        <div class="snapshot-kv-row"><span>Pre-Tax (401k / IRA)</span><strong class="num">${esc(fmtMoney(eff.preTax))}</strong></div>
        <div class="snapshot-kv-row"><span>Tax-Free (Roth)</span><strong class="num" style="color:var(--accent)">${esc(fmtMoney(eff.roth))}</strong></div>
        <div class="snapshot-kv-row"><span>Taxable Brokerage</span><strong class="num">${esc(fmtMoney(eff.brokerage))}</strong></div>
        <div class="snapshot-kv-row"><span>Cash / HYSA / CDs</span><strong class="num">${esc(fmtMoney(eff.cash))}</strong></div>
        <div class="snapshot-kv-row"><span>Triple Tax-Free HSA</span><strong class="num" style="color:var(--accent)">${esc(fmtMoney(eff.hsa))}</strong></div>
        ${eff.earmarked > 0 ? `<div class="snapshot-kv-row"><span>Earmarked Buckets (e.g. 529)</span><strong class="num">${esc(fmtMoney(eff.earmarked))}</strong></div>` : ''}
        <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:6px">
          ${Object.entries(eff.byOwner)
            .filter(([, v]) => v > 0)
            .map(([k, v]) => `<span class="badge">${esc(ownerOpts.get(k) || k)}: ${esc(fmtCompact(v))}</span>`)
            .join('')}
        </div>
      </div>

      <div class="card" data-calc="snap-recs">
        <h3 class="card-title" style="margin-bottom:10px">Core Strategic Recommendations</h3>
        <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.6">
          <li><strong>Roth Conversions:</strong> ${esc(rothCmp.recommended.name)} (pay conversion tax from Brokerage for +${esc(fmtCompact(Math.max(0, rothCmp.fundingComparison.brokerageAdvantageReal)))} heir advantage).</li>
          <li><strong>Medicare Bridge:</strong> ${bridge.maxGapYears > 0 ? `${esc(bridge.recommended?.name || 'ACA Bronze + HSA')} across ${bridge.maxGapYears} pre-65 gap yr(s).` : 'Direct Medicare transition at age 65 (no pre-65 bridge gap).'}</li>
          <li><strong>Long-Term Care (${esc(ltc.stateName)}):</strong> ${esc(ltc.recommended?.name || 'Self-Insure')} (${ltc.survivesShock ? 'plan survives 3-yr nursing care shock' : 'review Hybrid LTC coverage'}).</li>
          <li><strong>Social Security:</strong> ${esc(hh.primary.name)} @ Age ${hh.primary.ssClaimAge}${hh.includeSpouse ? ` · ${esc(hh.spouse.name)} @ Age ${hh.spouse.ssClaimAge}` : ''}.</li>
        </ul>
      </div>
    </div>

    <div class="card" data-calc="card-milestones" style="margin-bottom:0">
      <h3 class="card-title" style="margin-bottom:8px">Next 5 Critical Action Dates</h3>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Milestone</th><th>Action</th></tr></thead>
          <tbody>
            ${nextDates
              .map(
                (m) => `<tr><td style="white-space:nowrap"><strong>${esc(m.date)}</strong></td><td>${esc(m.title)}</td><td class="muted-sm">${esc(m.action)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
