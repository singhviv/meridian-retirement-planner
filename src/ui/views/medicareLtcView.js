import { esc, fmtCompact, fmtMoney, displayFromNominal } from '../format.js';
import { analyzeMedicareBridge, analyzeLtcOptions } from '../../engine/optimizers.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';
import { createHsaReceiptsDriveFolder } from '../../firebase.js';
import { termInfoBtn } from '../termGlossary.js';

let healthCostScope = 'joint'; // 'joint' (both spouses / household) | 'per_adult'
let driveFolderNotice = null; // { kind: 'ok'|'warn'|'err', text: string }

function safeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function getAdminOwnerOptions(store, plan, pName, sName) {
  const set = new Set();
  (store.authorizedUsers || []).forEach((u) => {
    if (u?.role === 'admin' && u?.email) set.add(String(u.email).trim().toLowerCase());
  });
  if (store.user?.email) set.add(String(store.user.email).trim().toLowerCase());
  const saved = String(plan?.accounts?.hsaReceiptFolderOwner || '').trim();
  if (saved) set.add(saved);
  if (!set.size) {
    set.add(`${pName} (Admin)`);
    if (plan?.household?.includeSpouse) set.add(`${sName} (Admin)`);
  }
  return [...set];
}

export function renderMedicareLtcView(root, store) {
  const plan = store.activePlan;
  const dm = store.dollarMode;
  const demo = getDemoVideoForView('medicare');
  const base = store.getCachedMc().base;
  const bridge = analyzeMedicareBridge(plan, base);
  const ltc = analyzeLtcOptions(plan);
  const hh = plan.household;
  const hasSpouse = Boolean(hh.includeSpouse);
  const scopeIsPerAdult = hasSpouse && healthCostScope === 'per_adult';
  const pName = hh.primary?.name || 'Primary';
  const sName = hh.spouse?.name || 'Spouse';

  const adminOwners = getAdminOwnerOptions(store, plan, pName, sName);
  const currentOwner = plan.accounts.hsaReceiptFolderOwner || store.user?.email?.toLowerCase() || adminOwners[0] || '';
  const safeFolderUrl = safeHttpUrl(plan.accounts.hsaReceiptFolderUrl);

  const acaRows = bridge.gapRows.filter((r) => (r.acaCoveredAdults || 0) > 0);
  const cappedRows = acaRows.filter((r) => r.rothAudit?.acaRoom != null);
  const zeroCapCount = cappedRows.filter((r) => r.rothAudit.acaRoom <= 0).length;
  const posCapVals = cappedRows
    .filter((r) => r.rothAudit.acaRoom > 0)
    .map((r) => displayFromNominal(r.rothAudit.acaRoom, r.inflFactor, dm));
  const guardOn = Boolean(plan.strategy.acaCliffGuard);

  let guardSummaryHtml = '';
  if (bridge.gapRows.length) {
    if (guardOn) {
      let detail = '';
      if (cappedRows.length > 0 && zeroCapCount === cappedRows.length) {
        detail = `Baseline income &amp; spending draws already meet or exceed 400% FPL in all ${cappedRows.length} ACA gap year(s), so Roth conversions are capped at <strong>$0/yr</strong>. <em>(Note: this guard caps voluntary Roth conversions only—not salaries, rental income, or living-expense withdrawals.)</em>`;
      } else if (posCapVals.length > 0) {
        const minCap = Math.min(...posCapVals);
        const maxCap = Math.max(...posCapVals);
        const rangeTxt = Math.round(minCap) === Math.round(maxCap)
          ? fmtMoney(maxCap)
          : `${fmtMoney(minCap)}–${fmtMoney(maxCap)}`;
        detail = `Voluntary Roth conversions are capped under <code>400% FPL − ${esc(fmtMoney(Number(plan.strategy.acaBuffer) || 2000))}</code> (max allowed: <strong>${esc(rangeTxt)}/yr</strong> across ${posCapVals.length} ACA year(s)${zeroCapCount ? `; $0 in ${zeroCapCount} yr(s)` : ''}).`;
      } else {
        detail = `Your Roth policy/window schedules $0 conversions during these ACA gap years. When active, yearly max conversion caps appear in <strong>Roth Conv.</strong> below and <strong>ACA Room (&lt;65)</strong> on <strong>Roth &amp; Tax Map</strong>.`;
      }
      guardSummaryHtml = `
        <div class="callout ${zeroCapCount === cappedRows.length && cappedRows.length > 0 ? '' : 'callout-green'}" style="margin:0 0 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:12.5px;line-height:1.45;flex:1;min-width:260px">
            <strong>ACA Cliff Guard ON:</strong> ${detail}
          </div>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-jump-roth-audit">View Caps on Roth &amp; Tax Map →</button>
        </div>`;
    } else {
      guardSummaryHtml = `
        <div class="callout" style="margin:0 0 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:12.5px;line-height:1.45;flex:1;min-width:260px">
            <strong>ACA Cliff Guard OFF:</strong> Roth conversions run freely up to your selected bracket/IRMAA target without stopping under 400% FPL. Turn the toggle ON above to cap conversions under the cliff and inspect exact yearly limits in <strong>ACA Room (&lt;65)</strong>.
          </div>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-jump-roth-audit">Inspect Roth &amp; Tax Map →</button>
        </div>`;
    }
  }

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
                ? `Detected <strong>${bridge.maxGapYears} pre-65 gap year(s)</strong> before both spouses reach Medicare at age 65. Totals include <strong>ACA premiums + any 65+ spouse Medicare + household out-of-pocket medical</strong>.`
                : 'Both spouses retire at or after age 65 — no pre-65 Medicare bridge gap.'
            }
          </p>
        </div>
        ${bridge.recommended ? `<span class="badge badge-green">Recommended: ${esc(bridge.recommended.name)}</span>` : ''}
      </div>

      <div class="strategy-grid">
        ${bridge.options
          .map((opt) => {
            const cardTotal = scopeIsPerAdult ? Math.round(opt.totalGapHealthcareReal / 2) : opt.totalGapHealthcareReal;
            const scopeLbl = scopeIsPerAdult ? 'Per-Adult Avg' : hasSpouse ? 'Both Spouses' : 'Household';
            return `
          <button type="button" class="strategy-card ${plan.strategy.medicareBridge === opt.id ? 'selected' : ''}" data-pick-bridge="${opt.id}">
            <h4>
              <span>${esc(opt.name)}</span>
              ${bridge.recommended?.id === opt.id ? '<span class="badge badge-green">Best</span>' : ''}
            </h4>
            <div style="font-weight:700;color:var(--accent);margin-bottom:4px">Gap Healthcare (${scopeLbl}): ${esc(fmtCompact(cardTotal))}</div>
            <div class="muted-sm">${esc(opt.notes)}</div>
          </button>`;
          })
          .join('')}
      </div>

      ${
        bridge.gapRows.length
          ? `
          <div class="sub-section">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px">
              <div>
                <h3 style="margin:0;font-size:14px">Pre-65 ACA 400% Federal Poverty Level Cliff Audit (2026 HHS Guidelines)</h3>
                <p class="muted-sm" style="margin:2px 0 0">Evaluated on <strong>true final MAGI</strong> (incl. Roth conversions, IRA pulls &amp; gains). Total Healthcare = ACA Premium + Medicare (65+ spouse) + Household Out-of-Pocket.</p>
              </div>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                ${
                  hasSpouse
                    ? `<div class="segmented" role="group" aria-label="Healthcare cost scope">
                        <button type="button" class="seg-btn ${!scopeIsPerAdult ? 'active' : ''}" data-hc-scope="joint">Both Spouses (Joint)</button>
                        <button type="button" class="seg-btn ${scopeIsPerAdult ? 'active' : ''}" data-hc-scope="per_adult">Per Adult (Avg)</button>
                      </div>`
                    : ''
                }
                <label class="check-row" style="background:var(--accent-soft);padding:6px 12px;border-radius:9px;border:1px solid var(--accent-border)" title="Caps voluntary Roth conversions below 400% FPL (shown in Roth Conv. & Roth Tax Map → ACA Room)">
                  <input type="checkbox" id="aca-cliff-guard-toggle" ${guardOn ? 'checked' : ''} />
                  <strong>Cap Pre-65 Roth Conversions Under 400% FPL</strong> ${termInfoBtn('term-aca-cliff', 'Explain ACA 400% FPL Cliff')}
                </label>
              </div>
            </div>
            ${guardSummaryHtml}
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Year / Ages</th>
                    <th class="num">HH Size</th>
                    <th class="num">400% FPL Cliff</th>
                    <th class="num">True Final MAGI</th>
                    <th class="num">Roth Conv.</th>
                    <th class="num">% of FPL</th>
                    <th>ACA Subsidy Status</th>
                    <th class="num">Est. Subsidy ${scopeIsPerAdult ? '(Per ACA Adult)' : '(Joint)'}</th>
                    <th class="num">ACA Premium ${scopeIsPerAdult ? '(Per ACA Adult)' : '(Covered)'}</th>
                    <th class="num">Total Healthcare ${scopeIsPerAdult ? '(Per Adult)' : hasSpouse ? '(Both Spouses)' : '(Total)'}</th>
                  </tr>
                </thead>
                <tbody>
                  ${bridge.gapRows
                    .map((r) => {
                      const sc = (v) => displayFromNominal(v, r.inflFactor, dm);
                      const adultsAlive = Math.max(1, (r.primaryAlive ? 1 : 0) + (r.spouseAlive ? 1 : 0));
                      const acaAdults = Math.max(1, r.acaCoveredAdults || adultsAlive);
                      const totalDiv = scopeIsPerAdult ? adultsAlive : 1;
                      const acaDiv = scopeIsPerAdult ? acaAdults : 1;
                      const ageDisplay = hasSpouse && r.spouseAge != null
                        ? `${r.age} / ${r.spouseAge}`
                        : `Age ${r.age}`;
                      const covParts = [];
                      if ((r.acaCoveredAdults || 0) > 0) covParts.push(`${r.acaCoveredAdults} ACA`);
                      if ((r.medicareEnrolledCount || 0) > 0) covParts.push(`${r.medicareEnrolledCount} Med`);
                      const covLabel = covParts.length ? ` <span class="muted-sm">(${covParts.join(' + ')})</span>` : '';
                      const acaPart = sc(r.acaPremium || 0) / totalDiv;
                      const medPart = sc(r.medicareBase || 0) / totalDiv;
                      const oopPart = sc(r.baselineHealthBase != null ? r.baselineHealthBase : Math.max(0, (r.healthcareTotal || 0) - (r.acaPremium || 0) - (r.medicareBase || 0))) / totalDiv;
                      const totalShown = sc(r.healthcareTotal) / totalDiv;
                      const breakdownTip = `${scopeIsPerAdult ? `Per-adult avg (${adultsAlive} adults)` : `Joint household (${pName} ${r.age}${hasSpouse && r.spouseAge != null ? ` / ${sName} ${r.spouseAge}` : ''})`}: ACA ${fmtMoney(acaPart)} + Medicare ${fmtMoney(medPart)} + Out-of-Pocket ${fmtMoney(oopPart)}`;
                      const acaRoom = r.rothAudit?.acaRoom;
                      const capSub = guardOn && acaRoom != null
                        ? acaRoom <= 0
                          ? `<div style="font-size:10.5px;color:var(--red)">Cap: $0 (base ≥ cliff)</div>`
                          : `<div class="muted-sm" style="font-size:10.5px">Cap ≤ ${esc(fmtCompact(sc(acaRoom)))}</div>`
                        : '';
                      const tags = [
                        r.wdHsaShoebox > 0 ? `<span class="badge badge-purple" title="HSA Shoebox tax-free draw: ${esc(fmtMoney(sc(r.wdHsaShoebox)))}">HSA Shoebox</span>` : '',
                        r.wdHeloc > 0 ? `<span class="badge badge-blue" title="HELOC Bridge borrowed: ${esc(fmtMoney(sc(r.wdHeloc)))}">HELOC ${esc(fmtCompact(sc(r.wdHeloc)))}</span>` : '',
                      ].filter(Boolean).join(' ');
                      return `
                        <tr class="${r.acaOverCliff ? 'row-warn' : ''}">
                          <td><strong>${r.year}</strong> · ${ageDisplay}${covLabel}</td>
                          <td class="num">${r.acaHouseholdSize || 2}</td>
                          <td class="num"><strong>${esc(fmtMoney(sc(r.acaFpl400 || 0)))}</strong></td>
                          <td class="num">${esc(fmtMoney(sc(r.magi)))}</td>
                          <td class="num"><strong>${esc(fmtMoney(sc(r.rothConversion || 0)))}</strong>${capSub}</td>
                          <td class="num"><strong>${Math.round(r.acaFplPct)}%</strong></td>
                          <td><span class="badge ${r.acaOverCliff ? 'badge-amber' : 'badge-green'}">${r.acaOverCliff ? 'Over 400% Cliff' : 'Subsidy Eligible'}</span> ${tags}</td>
                          <td class="num">${esc(fmtMoney(sc(r.acaSubsidy) / acaDiv))}</td>
                          <td class="num">${esc(fmtMoney(sc(r.acaPremium || 0) / acaDiv))}</td>
                          <td class="num" title="${esc(breakdownTip)}"><strong>${esc(fmtMoney(totalShown))}</strong></td>
                        </tr>`;
                    })
                    .join('')}
                </tbody>
                ${
                  bridge.gapRows.length
                    ? (() => {
                        let totRothConv = 0;
                        let totSubsidy = 0;
                        let totAcaPrem = 0;
                        let totHealthcare = 0;
                        let eligibleYrs = 0;
                        for (const r of bridge.gapRows) {
                          const sc = (v) => displayFromNominal(v, r.inflFactor, dm);
                          const adultsAlive = Math.max(1, (r.primaryAlive ? 1 : 0) + (r.spouseAlive ? 1 : 0));
                          const acaAdults = Math.max(1, r.acaCoveredAdults || adultsAlive);
                          const totalDiv = scopeIsPerAdult ? adultsAlive : 1;
                          const acaDiv = scopeIsPerAdult ? acaAdults : 1;
                          totRothConv += sc(r.rothConversion || 0);
                          totSubsidy += sc(r.acaSubsidy || 0) / acaDiv;
                          totAcaPrem += sc(r.acaPremium || 0) / acaDiv;
                          totHealthcare += sc(r.healthcareTotal || 0) / totalDiv;
                          if (!r.acaOverCliff) eligibleYrs += 1;
                        }
                        return `
                <tfoot>
                  <tr>
                    <td>Total (${bridge.gapRows.length} yr${bridge.gapRows.length === 1 ? '' : 's'})</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num">—</td>
                    <td class="num">${esc(fmtMoney(totRothConv))}</td>
                    <td class="num">—</td>
                    <td><span class="muted-sm">${eligibleYrs}/${bridge.gapRows.length} eligible</span></td>
                    <td class="num">${esc(fmtMoney(totSubsidy))}</td>
                    <td class="num">${esc(fmtMoney(totAcaPrem))}</td>
                    <td class="num">${esc(fmtMoney(totHealthcare))}</td>
                  </tr>
                </tfoot>`;
                      })()
                    : ''
                }
              </table>
            </div>

            <div class="grid-2" style="margin-top:14px">
              <div class="callout" style="margin:0">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong>HSA “Receipt Shoebox” ($0-MAGI Bridge) ${termInfoBtn('term-hsa-shoebox', 'Explain HSA Receipt Shoebox')}</strong>
                  <span class="badge badge-purple">${esc(fmtMoney(plan.accounts.hsaShoeboxReceipts || 0))} Saved</span>
                </div>
                <p class="muted-sm" style="margin:6px 0 8px">
                  Unreimbursed medical receipts paid out-of-pocket while working can be pulled from your HSA before age 65 with <strong>$0 tax, $0 penalty, and $0 ACA MAGI</strong>.
                </p>
                <div class="form-grid-2" style="gap:10px;margin-bottom:8px">
                  <div class="field">
                    <label for="med-hsa-shoebox">Saved Unreimbursed Receipts ($)</label>
                    <input id="med-hsa-shoebox" type="number" min="0" step="1000" value="${Number(plan.accounts.hsaShoeboxReceipts) || 0}" />
                  </div>
                  <div class="field">
                    <label for="med-hsa-folder-owner">Drive Folder Admin Owner</label>
                    <select id="med-hsa-folder-owner">
                      ${adminOwners
                        .map(
                          (em) =>
                            `<option value="${esc(em)}" ${currentOwner === em ? 'selected' : ''}>${esc(em)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                </div>
                <div class="field" style="margin-bottom:8px">
                  <label for="med-hsa-folder-url">Google Drive Receipts Folder URL</label>
                  <input id="med-hsa-folder-url" type="url" placeholder="https://drive.google.com/drive/folders/..." value="${esc(plan.accounts.hsaReceiptFolderUrl || '')}" />
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <button type="button" class="btn btn-xs btn-primary" id="btn-create-hsa-drive-folder">+ Create Drive Folder</button>
                  ${
                    safeFolderUrl
                      ? `<a class="btn btn-xs btn-secondary" href="${esc(safeFolderUrl)}" target="_blank" rel="noopener noreferrer">Open Receipts Folder ↗</a>`
                      : `<a class="btn btn-xs btn-secondary" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer">Open Google Drive ↗</a>`
                  }
                </div>
                ${
                  driveFolderNotice
                    ? `<div class="muted-sm" style="margin-top:6px;color:${driveFolderNotice.kind === 'err' ? 'var(--red)' : driveFolderNotice.kind === 'ok' ? 'var(--green)' : 'var(--muted)'}">${esc(driveFolderNotice.text)}</div>`
                    : `<div class="muted-sm" style="margin-top:6px">Link a Google Drive folder for receipt scans, or create one directly when signed in with Cloud Sync.</div>`
                }
              </div>

              <div class="callout ${bridge.helocComparison?.worthConsidering ? 'callout-green' : ''}" style="margin:0">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                  <strong>HELOC vs. ACA 400% FPL Cliff Arbitrage ${termInfoBtn('term-heloc-bridge', 'Explain HELOC vs ACA arbitrage')}</strong>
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

  root.querySelectorAll('[data-hc-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      healthCostScope = btn.getAttribute('data-hc-scope') || 'joint';
      renderMedicareLtcView(root, store);
    });
  });

  root.querySelector('#btn-jump-roth-audit')?.addEventListener('click', () => {
    store.setActiveView('roth');
  });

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

  root.querySelector('#med-hsa-folder-owner')?.addEventListener('change', (e) => {
    const val = String(e.target.value || '').trim();
    store.mutateActivePlan((p) => { p.accounts.hsaReceiptFolderOwner = val; });
  });

  root.querySelector('#med-hsa-folder-url')?.addEventListener('change', (e) => {
    const val = String(e.target.value || '').trim();
    driveFolderNotice = null;
    store.mutateActivePlan((p) => { p.accounts.hsaReceiptFolderUrl = val; });
  });

  root.querySelector('#btn-create-hsa-drive-folder')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Connecting Drive…';
    driveFolderNotice = null;
    try {
      const signedInEmail = String(store.user?.email || '').trim().toLowerCase();
      const selectedOwner = String(root.querySelector('#med-hsa-folder-owner')?.value || '').trim();
      const res = await createHsaReceiptsDriveFolder({
        folderName: `Meridian HSA Receipts (${plan.name || 'Plan'})`,
        shareWithEmails: adminOwners.filter((x) => x.includes('@')),
      });
      if (res?.fallbackOpenDrive) {
        driveFolderNotice = { kind: 'warn', text: res.reason };
        window.open('https://drive.google.com/drive/my-drive', '_blank', 'noopener,noreferrer');
        renderMedicareLtcView(root, store);
        return;
      }
      const sharedMsg = res.sharedWith?.length ? ` Shared as editor with ${res.sharedWith.join(', ')}.` : '';
      const ownerDiffNote =
        selectedOwner && signedInEmail && selectedOwner.includes('@') && selectedOwner.toLowerCase() !== signedInEmail
          ? ` (Owned by ${res.ownerEmail}; sign in as ${selectedOwner} if you want that admin to own it.)`
          : '';
      driveFolderNotice = {
        kind: 'ok',
        text: `Folder created in ${res.ownerEmail}'s Drive.${sharedMsg}${ownerDiffNote}`,
      };
      store.mutateActivePlan((p) => {
        p.accounts.hsaReceiptFolderUrl = res.folderUrl;
        p.accounts.hsaReceiptFolderOwner = res.ownerEmail || selectedOwner;
      });
    } catch (err) {
      driveFolderNotice = {
        kind: 'err',
        text: err?.message || 'Could not create Drive folder. You can create one manually in Drive and paste its URL.',
      };
      renderMedicareLtcView(root, store);
    }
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
