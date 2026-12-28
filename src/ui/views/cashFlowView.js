import { esc, fmtMoney, fmtCompact, displayFromNominal, downloadTextFile } from '../format.js';
import { renderSankeyChart, renderStackedCashFlowChart } from '../../charts/svgCharts.js';
import { getDemoVideoForView } from '../../data/demoVideos.js';

let selectedAge = null;
let selectedPersonScope = 'joint'; // 'joint' | 'primary' | 'spouse'

export function renderCashFlowView(root, store) {
  const plan = store.activePlan;
  const dm = store.dollarMode;
  const demo = getDemoVideoForView('cashflow');
  const rawRows = store.getCachedMc().base.rows;
  if (!rawRows.length) {
    root.innerHTML = '<p class="muted-sm">No cash flow rows available.</p>';
    return;
  }

  const hh = plan.household;
  const includeSpouse = Boolean(hh.includeSpouse);
  const pName = hh.primary?.name || 'Primary';
  const sName = hh.spouse?.name || 'Spouse';

  if (!includeSpouse) {
    selectedPersonScope = 'joint';
  }

  // Build scope-projected rows for Sankey, Stacked Lifetime Chart, and Tax Ledger
  const rows = rawRows.map((r) => {
    const pSal = r.primarySalary ?? r.salaries;
    const sSal = r.spouseSalary ?? 0;
    const pSs = r.primarySsGross ?? r.ssGross;
    const sSs = r.spouseSsGross ?? 0;
    if (selectedPersonScope === 'primary') {
      return { ...r, salaries: pSal, ssGross: pSs };
    }
    if (selectedPersonScope === 'spouse') {
      return { ...r, salaries: sSal, ssGross: sSs };
    }
    return r;
  });

  const scopeLabel =
    selectedPersonScope === 'primary'
      ? `${pName} Only`
      : selectedPersonScope === 'spouse'
      ? `${sName} Only`
      : includeSpouse
      ? `Joint (${pName} & ${sName})`
      : pName;

  const salaryColLabel =
    selectedPersonScope === 'primary'
      ? `${pName}'s Salary`
      : selectedPersonScope === 'spouse'
      ? `${sName}'s Salary`
      : includeSpouse
      ? 'Salaries (Joint)'
      : 'Salary';

  const ssColLabel =
    selectedPersonScope === 'primary'
      ? `${pName}'s SS`
      : selectedPersonScope === 'spouse'
      ? `${sName}'s SS`
      : 'Social Sec.';

  const chartOpts = {
    scope: selectedPersonScope,
    includeSpouse,
    primaryName: pName,
    spouseName: sName,
    salaryLabel: salaryColLabel,
    ssLabel:
      selectedPersonScope === 'primary'
        ? `${pName}'s Social Security`
        : selectedPersonScope === 'spouse'
        ? `${sName}'s Social Security`
        : 'Social Security',
  };

  const minAge = rows[0].age;
  const maxAge = rows[rows.length - 1].age;
  if (selectedAge === null || selectedAge < minAge || selectedAge > maxAge) {
    selectedAge = Math.min(maxAge, Math.max(minAge, Number(plan.household.primary.retireAge) + 2));
  }
  const activeRow = rows.find((r) => r.age === selectedAge) || rows[0];
  const sc = (val, infl) => displayFromNominal(val, infl, dm);

  const scopeNote =
    includeSpouse && selectedPersonScope !== 'joint'
      ? `<span class="badge badge-blue">Filtered to ${esc(scopeLabel)} Salaries &amp; Social Security</span>`
      : includeSpouse
      ? `<span class="badge badge-green">Joint: ${esc(pName)} + ${esc(sName)} Combined</span>`
      : '';

  root.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Cash Flow &amp; Tax Ledger</h1>
        <p class="view-subtitle">Trace every dollar for any single year in the Sankey diagram, inspect lifetime income mix, and export CSV.</p>
      </div>
      <div class="btn-row" style="align-items:center">
        ${
          includeSpouse
            ? `<div class="cf-scope-wrap">
                <label for="cf-person-filter" class="cf-scope-label">Income View:</label>
                <select id="cf-person-filter" class="input-inline cf-scope-select" aria-label="Select income scope">
                  <option value="joint" ${selectedPersonScope === 'joint' ? 'selected' : ''}>Joint (${esc(pName)} &amp; ${esc(sName)})</option>
                  <option value="primary" ${selectedPersonScope === 'primary' ? 'selected' : ''}>${esc(pName)} Only</option>
                  <option value="spouse" ${selectedPersonScope === 'spouse' ? 'selected' : ''}>${esc(sName)} Only</option>
                </select>
              </div>`
            : ''
        }
        ${demo.url ? `<a class="btn btn-secondary watch-demo-btn" href="${esc(demo.url)}" target="_blank" rel="noopener noreferrer">▶ Watch Demo</a>` : ""}
        <button type="button" class="btn btn-secondary" id="btn-export-csv">Export Ledger CSV</button>
      </div>
    </div>

    <div class="card" data-help="card-sankey">
      <div class="card-header">
        <div>
          <h2 class="card-title">Single-Year Cash Flow Sankey — Age ${activeRow.age} (${activeRow.year}) <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Drag the age slider to inspect working years, early-retirement gap, Social Security, and RMDs.</p>
        </div>
        <div class="btn-row">
          ${scopeNote}
          <span class="badge badge-blue">Marginal Fed: ${Math.round(activeRow.marginalRate * 100)}%</span>
          <span class="badge ${activeRow.irmaaTier > 0 ? 'badge-amber' : 'badge-green'}">IRMAA Tier ${activeRow.irmaaTier}</span>
          <span class="badge badge-purple">Roth Conv: ${esc(fmtCompact(sc(activeRow.rothConversion, activeRow.inflFactor)))}</span>
        </div>
      </div>

      <div class="slider-group" style="max-width:560px">
        <div class="slider-header">
          <span>Inspect Year / Primary Age</span>
          <strong>Age ${activeRow.age} (${activeRow.year}) ${activeRow.isRetired ? '· Retired' : '· Working'}</strong>
        </div>
        <input type="range" id="cf-age-slider" min="${minAge}" max="${maxAge}" step="1" value="${activeRow.age}" />
      </div>

      ${renderSankeyChart(activeRow, dm, chartOpts)}
    </div>

    <div class="card" data-help="card-stacked-cf">
      <div class="card-header">
        <div>
          <h2 class="card-title">Lifetime Income &amp; Withdrawal Mix — ${esc(scopeLabel)} <span class="hh-q">?</span></h2>
          <p class="card-subtitle">Stacked annual funding sources (with Rental &amp; Passive separated) vs. total living outflows + tax.</p>
        </div>
      </div>
      ${renderStackedCashFlowChart(rows, dm, chartOpts)}
    </div>

    <div class="card" data-calc="card-cf-ledger">
      <div class="card-header">
        <div>
          <h2 class="card-title">Year-by-Year Tax &amp; Cash-Flow Ledger (${dm === 'today' ? "Today's $" : "Future $"})</h2>
          <p class="card-subtitle">Click any row to inspect that year in the Sankey diagram above. Social Security receives annual ${plan.strategy?.ssColaMode === 'custom' ? `${((Number(plan.strategy.ssColaRate) || 0) * 100).toFixed(1)}% COLA` : 'CPI COLA'} (steady in Today's $, growing in Future $).${includeSpouse && selectedPersonScope === 'joint' ? ` Hover any salary or SS figure for the ${esc(pName)} + ${esc(sName)} split.` : ''}</p>
        </div>
        ${scopeNote}
      </div>
      <div class="table-wrap" style="max-height:480px;overflow-y:auto">
        <table class="data-table cf-ledger-table">
          <thead>
            <tr>
              <th>Year / Age</th>
              <th class="col-center">${esc(salaryColLabel)}</th>
              <th class="col-center">Rental / Passive</th>
              <th class="col-center">${esc(ssColLabel)}</th>
              <th class="col-center">Pre-Tax / RMD</th>
              <th class="col-center">Roth Conv.</th>
              <th class="col-center">Brok / Cash / Roth</th>
              <th class="col-center">Taxes + IRMAA</th>
              <th class="col-center">End Portfolio</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const infl = r.inflFactor;
                const salTip =
                  includeSpouse && selectedPersonScope === 'joint'
                    ? `${pName}: ${fmtMoney(sc(r.primarySalary || 0, infl))} + ${sName}: ${fmtMoney(sc(r.spouseSalary || 0, infl))}`
                    : '';
                const colaPctStr = `${(((r.ssColaAppliedRate ?? plan.expenses?.inflationRate) || 0.026) * 100).toFixed(1)}%`;
                const ssSplit =
                  includeSpouse && selectedPersonScope === 'joint'
                    ? `${pName}: ${fmtMoney(sc(r.primarySsGross || 0, infl))} + ${sName}: ${fmtMoney(sc(r.spouseSsGross || 0, infl))} · `
                    : '';
                const ssTip = r.ssGross > 0
                  ? `${ssSplit}COLA ${colaPctStr} · Future $: ${fmtMoney(r.ssGross)}/yr`
                  : '';
                return `
                  <tr class="${r.age === activeRow.age ? 'row-active' : r.irmaaTier > 0 ? 'row-warn' : ''}" data-pick-age="${r.age}" style="cursor:pointer">
                    <td><strong>${r.year}</strong> · Age ${r.age}${r.inLtcShock ? ' <span class="badge badge-red">LTC</span>' : ''}</td>
                    <td class="col-center" ${salTip ? `title="${esc(salTip)}"` : ''}>${esc(fmtMoney(sc(r.salaries, infl)))}</td>
                    <td class="col-center">${esc(fmtMoney(sc(r.netRentalCashFlow + r.passiveIncome, infl)))}</td>
                    <td class="col-center" ${ssTip ? `title="${esc(ssTip)}"` : ''}>${esc(fmtMoney(sc(r.ssGross, infl)))}</td>
                    <td class="col-center">${esc(fmtMoney(sc(r.wdPreTax, infl)))}</td>
                    <td class="col-center">${r.rothConversion > 0 ? esc(fmtMoney(sc(r.rothConversion, infl))) : '—'}</td>
                    <td class="col-center">${esc(fmtMoney(sc(r.wdBrokerage + r.wdCash + r.wdRoth + r.wdHsa, infl)))}</td>
                    <td class="col-center">${esc(fmtMoney(sc(r.totalTax + r.irmaaCost, infl)))}</td>
                    <td class="col-center"><strong>${esc(fmtCompact(sc(r.endSpendable, infl)))}</strong></td>
                  </tr>`;
              })
              .join('')}
          </tbody>
          ${
            rows.length
              ? (() => {
                  let totSalary = 0;
                  let totRental = 0;
                  let totSs = 0;
                  let totPreTax = 0;
                  let totRothConv = 0;
                  let totOtherWd = 0;
                  let totTaxIrmaa = 0;
                  for (const r of rows) {
                    const infl = r.inflFactor;
                    totSalary += sc(r.salaries, infl);
                    totRental += sc(r.netRentalCashFlow + r.passiveIncome, infl);
                    totSs += sc(r.ssGross, infl);
                    totPreTax += sc(r.wdPreTax, infl);
                    totRothConv += sc(r.rothConversion, infl);
                    totOtherWd += sc(r.wdBrokerage + r.wdCash + r.wdRoth + r.wdHsa, infl);
                    totTaxIrmaa += sc(r.totalTax + r.irmaaCost, infl);
                  }
                  const lastRow = rows[rows.length - 1];
                  const endVal = sc(lastRow.endSpendable, lastRow.inflFactor);
                  return `
          <tfoot>
            <tr>
              <td>Lifetime Total (${rows.length} yrs)</td>
              <td class="col-center">${esc(fmtMoney(totSalary))}</td>
              <td class="col-center">${esc(fmtMoney(totRental))}</td>
              <td class="col-center">${esc(fmtMoney(totSs))}</td>
              <td class="col-center">${esc(fmtMoney(totPreTax))}</td>
              <td class="col-center">${totRothConv > 0 ? esc(fmtMoney(totRothConv)) : '—'}</td>
              <td class="col-center">${esc(fmtMoney(totOtherWd))}</td>
              <td class="col-center">${esc(fmtMoney(totTaxIrmaa))}</td>
              <td class="col-center" title="Final-year ending portfolio balance (not summed across years)">End: ${esc(fmtCompact(endVal))}</td>
            </tr>
          </tfoot>`;
                })()
              : ''
          }
        </table>
      </div>
    </div>
  `;

  root.querySelector('#cf-person-filter')?.addEventListener('change', (e) => {
    selectedPersonScope = e.target.value;
    renderCashFlowView(root, store);
  });

  root.querySelector('#cf-age-slider')?.addEventListener('input', (e) => {
    selectedAge = parseInt(e.target.value, 10);
    renderCashFlowView(root, store);
  });

  root.querySelectorAll('[data-pick-age]').forEach((tr) => {
    tr.addEventListener('click', () => {
      selectedAge = parseInt(tr.getAttribute('data-pick-age'), 10);
      renderCashFlowView(root, store);
    });
  });

  root.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    const header = [
      'Year', 'Age', 'FilingStatus', 'State', 'JointSalaries', 'PrimarySalary', 'SpouseSalary',
      'NetRentalCashFlow', 'OtherPassiveIncome', 'JointSocialSecurity', 'PrimarySocialSecurity', 'SpouseSocialSecurity',
      'PreTaxWithdrawalAndRMD', 'QCD', 'RothConversion', 'BrokerageWithdrawal',
      'CashWithdrawal', 'RothWithdrawal', 'HSAWithdrawal', 'EssentialSpending', 'DiscretionarySpending',
      'HealthcareAndLTC', 'IRMAA', 'IRMAATier', 'FederalTax', 'StateTax', 'MAGI', 'EndSpendablePortfolio', 'EndNetWorth',
    ];
    const lines = [header.join(',')];
    for (const r of rawRows) {
      const infl = r.inflFactor;
      const vals = [
        r.year, r.age, r.filingStatus, r.state,
        Math.round(sc(r.salaries, infl)), Math.round(sc(r.primarySalary || 0, infl)), Math.round(sc(r.spouseSalary || 0, infl)),
        Math.round(sc(r.netRentalCashFlow, infl)), Math.round(sc(r.passiveIncome, infl)),
        Math.round(sc(r.ssGross, infl)), Math.round(sc(r.primarySsGross || 0, infl)), Math.round(sc(r.spouseSsGross || 0, infl)),
        Math.round(sc(r.wdPreTax, infl)), Math.round(sc(r.qcdAmount, infl)),
        Math.round(sc(r.rothConversion, infl)), Math.round(sc(r.wdBrokerage, infl)), Math.round(sc(r.wdCash, infl)),
        Math.round(sc(r.wdRoth, infl)), Math.round(sc(r.wdHsa, infl)), Math.round(sc(r.essentialSpending, infl)),
        Math.round(sc(r.discretionarySpending, infl)), Math.round(sc(r.healthcareTotal, infl)), Math.round(sc(r.irmaaCost, infl)),
        r.irmaaTier, Math.round(sc(r.federalTax, infl)), Math.round(sc(r.stateTax, infl)), Math.round(sc(r.magi, infl)),
        Math.round(sc(r.endSpendable, infl)), Math.round(sc(r.endNetWorth, infl)),
      ];
      lines.push(vals.join(','));
    }
    downloadTextFile(`meridian-ledger-${dm}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
  });
}
