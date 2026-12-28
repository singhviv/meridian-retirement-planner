import { esc, fmtCompact, fmtMoney, displayAmount, displayFromNominal } from '../ui/format.js';

// 1. Monte Carlo Confidence-Band Fan Chart (P10-P90, P25-P75, P50 Median)
export function renderFanChart(bands, retireAge, dollarMode = 'today', opts = {}) {
  if (!bands || bands.length < 2) return '<p class="muted-sm">Not enough projection years to chart.</p>';
  const W = 920;
  const H = 372;
  const pad = { top: 20, right: 28, bottom: 48, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const primaryName = (opts.primaryName || '').trim();
  const spouseName = (opts.spouseName || '').trim();
  const hasSpouseRetire = opts.spouseRetireAge != null && Number.isFinite(Number(opts.spouseRetireAge));
  const spouseRetireAge = hasSpouseRetire ? Number(opts.spouseRetireAge) : null;
  const showNetWorth = Boolean(opts.showNetWorth);
  const compareBands = Array.isArray(opts.compareBands) && opts.compareBands.length >= 2 ? opts.compareBands : null;
  const compareByAge = compareBands ? new Map(compareBands.map((cb) => [cb.age, cb])) : null;

  const pts = bands.map((b) => {
    const p50 = displayAmount(b.p50Real, b.inflFactor, dollarMode);
    const nonSpend = displayAmount(b.nonSpendableReal || 0, b.inflFactor, dollarMode);
    const heirLeg = displayAmount(b.heirAfterTaxP50Real ?? (b.p50Real + (b.nonSpendableReal || 0)), b.inflFactor, dollarMode);
    const cb = compareByAge ? compareByAge.get(b.age) : null;
    const compareP50 = cb ? displayAmount(cb.p50Real, cb.inflFactor, dollarMode) : null;
    return {
      age: b.age,
      spouseAge: b.spouseAge ?? null,
      year: b.year,
      p10: displayAmount(b.p10Real, b.inflFactor, dollarMode),
      p25: displayAmount(b.p25Real, b.inflFactor, dollarMode),
      p50,
      p75: displayAmount(b.p75Real, b.inflFactor, dollarMode),
      p90: displayAmount(b.p90Real, b.inflFactor, dollarMode),
      nonSpend,
      heirLeg,
      compareP50,
      cumTax: dollarMode === 'today' ? (b.cumTaxPlusIrmaaReal || 0) : (b.cumTaxPlusIrmaaNom || 0),
      annTax: dollarMode === 'today' ? (b.annualTaxPlusIrmaaReal || 0) : (b.annualTaxPlusIrmaaNom || 0),
    };
  });

  const maxY = Math.max(
    100000,
    ...pts.map((p) => Math.max(p.p90, p.cumTax, showNetWorth ? p.heirLeg : 0, p.compareP50 || 0))
  ) * 1.08;
  const xAt = (i) => pad.left + (i / (pts.length - 1)) * plotW;
  const yAt = (v) => pad.top + plotH - (Math.max(0, v) / maxY) * plotH;

  const areaPath = (upperKey, lowerKey) => {
    const top = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p[upperKey]).toFixed(1)}`).join(' ');
    const bot = [...pts]
      .reverse()
      .map((p, idx) => {
        const i = pts.length - 1 - idx;
        return `L${xAt(i).toFixed(1)},${yAt(p[lowerKey]).toFixed(1)}`;
      })
      .join(' ');
    return `${top} ${bot} Z`;
  };

  const linePath = (key) =>
    pts
      .map((p, i) => (p[key] == null ? null : `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p[key]).toFixed(1)}`))
      .filter(Boolean)
      .join(' ');

  // Horizontal grid lines
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const val = maxY * frac;
    const y = yAt(val);
    return `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${frac === 0 ? '' : '3,3'}" />
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="var(--muted)">${esc(fmtCompact(val))}</text>
    `;
  }).join('');

  // X-axis labels spaced cleanly without overlapping the final age tick
  const step = Math.max(1, Math.round(pts.length / 9));
  const minGapToEnd = Math.max(2, Math.floor(step * 0.55));
  const xLabels = pts
    .map((p, i) =>
      (i % step === 0 && pts.length - 1 - i >= minGapToEnd) || i === pts.length - 1
        ? `<text x="${xAt(i).toFixed(1)}" y="${H - 22}" text-anchor="middle" font-size="11.5" fill="var(--muted)">Age ${p.age}</text>`
        : ''
    )
    .join('');

  const fanAxisCaption =
    primaryName && spouseName && hasSpouseRetire
      ? `${primaryName}'s Age (hover any year for both ${primaryName} & ${spouseName})`
      : primaryName
        ? `${primaryName}'s Age`
        : 'Primary Age';

  // Primary & Spouse retirement vertical markers with automatic label collision avoidance
  const retIdx = pts.findIndex((p) => p.age >= retireAge);
  const sRetIdx = hasSpouseRetire ? pts.findIndex((p) => p.spouseAge != null && p.spouseAge >= spouseRetireAge) : -1;
  const sameYear = retIdx >= 0 && sRetIdx >= 0 && retIdx === sRetIdx;
  const labelsClose = retIdx >= 0 && sRetIdx >= 0 && Math.abs(xAt(sRetIdx) - xAt(retIdx)) < 155;

  const buildRetireMarker = (idx, label, color, lineDx, labelY, forceLeft = false) => {
    if (idx < 0) return '';
    const xLine = xAt(idx) + lineDx;
    const nearRight = xLine > W - pad.right - 145;
    const canPlaceLeft = xLine > pad.left + 125;
    const placeLeft = nearRight || (forceLeft && canPlaceLeft);
    const textX = placeLeft ? xLine - 6 : xLine + 6;
    const anchor = placeLeft ? 'end' : 'start';
    return `<line x1="${xLine.toFixed(1)}" y1="${pad.top}" x2="${xLine.toFixed(1)}" y2="${H - pad.bottom}" stroke="${color}" stroke-width="1.7" stroke-dasharray="4,4" />
            <text x="${textX.toFixed(1)}" y="${labelY}" text-anchor="${anchor}" font-size="11" font-weight="600" fill="${color}">${esc(label)}</text>`;
  };

  const pLabel = hasSpouseRetire && primaryName ? `${primaryName} Retire (${retireAge})` : `Retire (${retireAge})`;
  const sLabel = spouseName ? `${spouseName} Retire (${spouseRetireAge})` : `Spouse Retire (${spouseRetireAge})`;

  const pForceLeft = !sameYear && labelsClose && retIdx < sRetIdx && xAt(retIdx) > pad.left + 125;
  const sForceLeft = !sameYear && labelsClose && sRetIdx < retIdx && xAt(sRetIdx) > pad.left + 125;
  const stackSpouse = sameYear || (labelsClose && !pForceLeft && !sForceLeft);

  const retMarker = buildRetireMarker(retIdx, pLabel, 'var(--amber)', sameYear ? -1.5 : 0, pad.top + 13, pForceLeft);
  const spouseRetMarker = buildRetireMarker(
    sRetIdx,
    sLabel,
    'var(--blue)',
    sameYear ? 1.5 : 0,
    stackSpouse ? pad.top + 29 : pad.top + 13,
    sForceLeft
  );

  // Hover hit zones with active crosshair + coordinate markers
  const hitW = plotW / pts.length;
  const hitZones = pts
    .map((p, i) => {
      const xPos = xAt(i);
      const ageHdr =
        p.spouseAge != null && primaryName && spouseName
          ? `${primaryName} ${p.age} / ${spouseName} ${p.spouseAge} (${p.year})`
          : `Age ${p.age} (${p.year})`;
      const cmpTip = p.compareP50 != null ? `|Baseline P50 (Before Draft): ${fmtMoney(p.compareP50)}` : '';
      const legacyTip = showNetWorth
        ? `|Heir After-Tax Legacy (P50): ${fmtMoney(p.heirLeg)}|Real Estate & Earmarked: ${fmtMoney(p.nonSpend)}`
        : '';
      const tip = `${ageHdr}|P90 Optimistic (Spendable): ${fmtMoney(p.p90)}|P50 Median (Spendable): ${fmtMoney(p.p50)}${cmpTip}|P10 Stress Floor: ${fmtMoney(p.p10)}${legacyTip}|Cumulative Taxes + IRMAA: ${fmtMoney(p.cumTax)}|Year Tax + IRMAA: ${fmtMoney(p.annTax)}`;
      const dots = showNetWorth
        ? `${yAt(p.p50).toFixed(1)},${yAt(p.p10).toFixed(1)},${yAt(p.cumTax).toFixed(1)},${yAt(p.heirLeg).toFixed(1)}`
        : `${yAt(p.p50).toFixed(1)},${yAt(p.p10).toFixed(1)},${yAt(p.cumTax).toFixed(1)}`;
      return `<rect x="${(xPos - hitW / 2).toFixed(1)}" y="${pad.top}" width="${Math.max(6, hitW).toFixed(1)}" height="${plotH}" fill="transparent" style="cursor:crosshair" data-x="${xPos.toFixed(1)}" data-dots="${dots}" data-tip="${esc(tip)}" />`;
    })
    .join('');

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monte Carlo Portfolio Projection">
        ${gridLines}
        <path d="${areaPath('p90', 'p10')}" fill="var(--accent)" fill-opacity="0.11" />
        <path d="${areaPath('p75', 'p25')}" fill="var(--accent)" fill-opacity="0.18" />
        <path d="${linePath('p10')}" fill="none" stroke="var(--amber)" stroke-width="1.6" stroke-dasharray="4,3" />
        ${compareBands ? `<path d="${linePath('compareP50')}" fill="none" stroke="var(--muted)" stroke-width="2.1" stroke-dasharray="6,4" opacity="0.85" />` : ''}
        <path d="${linePath('p50')}" fill="none" stroke="var(--accent)" stroke-width="2.8" />
        ${showNetWorth ? `<path d="${linePath('heirLeg')}" fill="none" stroke="var(--purple)" stroke-width="2.6" stroke-dasharray="6,3" />` : ''}
        <path d="${linePath('cumTax')}" fill="none" stroke="var(--red)" stroke-width="2.2" />
        ${retMarker}
        ${spouseRetMarker}
        <g class="chart-hover-guide" style="pointer-events:none;opacity:0">
          <line class="hover-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${H - pad.bottom}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3,3" />
          <circle class="hover-dot" cx="0" cy="0" r="4.4" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.6" />
          <circle class="hover-dot" cx="0" cy="0" r="4.0" fill="var(--amber)" stroke="var(--surface)" stroke-width="1.6" />
          <circle class="hover-dot" cx="0" cy="0" r="4.2" fill="var(--red)" stroke="var(--surface)" stroke-width="1.6" />
          ${showNetWorth ? `<circle class="hover-dot" cx="0" cy="0" r="4.6" fill="var(--purple)" stroke="var(--surface)" stroke-width="1.6" />` : ''}
        </g>
        ${xLabels}
        <text x="${(pad.left + plotW / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="10.5" fill="var(--muted)" opacity="0.85">${esc(fanAxisCaption)}</text>
        ${hitZones}
      </svg>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:var(--accent)"></span>${compareBands ? 'What-If Draft Median (P50)' : 'Spendable Median (P50)'}</span>
      ${compareBands ? `<span class="legend-item"><span class="legend-swatch" style="background:transparent;border-top:2px dashed var(--muted);height:0"></span>Baseline P50</span>` : ''}
      <span class="legend-item"><span class="legend-swatch" style="background:var(--accent);opacity:0.35"></span>P25–P75 Core Band</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--accent);opacity:0.15"></span>P10–P90 Range</span>
      <span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>P10 Stress Floor</span>
      ${showNetWorth ? `<span class="legend-item"><span class="legend-swatch" style="background:var(--purple)"></span>Heir After-Tax Legacy (P50 + Real Estate)</span>` : ''}
      <span class="legend-item"><span class="legend-swatch" style="background:var(--red)"></span>Cumulative Taxes + IRMAA</span>
      ${hasSpouseRetire ? `<span class="legend-item"><span class="legend-swatch" style="background:var(--blue)"></span>${esc(spouseName || 'Spouse')} Retire</span>` : ''}
    </div>
  `;
}

// 2. Historical Crash Stress Replay Chart (1929, 1966, 2000, 2022) — Active Hoverable Graph
export function renderHistoricalCrashChart(crashes, dollarMode = 'today', opts = {}) {
  if (!crashes || !crashes.length) return '';
  const colors = ['#b42318', '#d97706', '#1d5fa7', '#6b46c1'];
  const W = 920;
  const H = 314;
  const pad = { top: 18, right: 28, bottom: 46, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const primaryName = (opts.primaryName || '').trim();
  const spouseName = (opts.spouseName || '').trim();

  const maxLen = Math.max(...crashes.map((c) => c.series.length));
  const seriesVals = crashes.map((c) =>
    c.series.map((pt) => displayAmount(pt.valueReal, pt.inflFactor, dollarMode))
  );
  const allVals = seriesVals.flat();
  const maxY = Math.max(100000, ...allVals) * 1.08;
  const xAt = (i) => pad.left + (i / Math.max(1, maxLen - 1)) * plotW;
  const yAt = (v) => pad.top + plotH - (Math.max(0, v) / maxY) * plotH;

  const grid = [0, 0.33, 0.66, 1]
    .map((f) => {
      const val = maxY * f;
      const y = yAt(val);
      return `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${f === 0 ? '' : '3,3'}" />
              <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="var(--muted)">${esc(fmtCompact(val))}</text>`;
    })
    .join('');

  const paths = crashes
    .map((c, idx) => {
      const d = seriesVals[idx]
        .map((val, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(val).toFixed(1)}`)
        .join(' ');
      return `<path d="${d}" fill="none" stroke="${colors[idx % colors.length]}" stroke-width="2.3" />`;
    })
    .join('');

  const refSeries = crashes[0].series;
  const step = Math.max(1, Math.round(refSeries.length / 9));
  const minGapToEnd = Math.max(2, Math.floor(step * 0.55));
  const xLabels = refSeries
    .map((pt, i) =>
      (i % step === 0 && refSeries.length - 1 - i >= minGapToEnd) || i === refSeries.length - 1
        ? `<text x="${xAt(i).toFixed(1)}" y="${H - 20}" text-anchor="middle" font-size="11.5" fill="var(--muted)">Age ${pt.age}</text>`
        : ''
    )
    .join('');

  const crashAxisCaption =
    primaryName && spouseName
      ? `${primaryName}'s Age (hover any year for both ${primaryName} & ${spouseName})`
      : primaryName
        ? `${primaryName}'s Age`
        : 'Primary Age';

  // Full-height per-year hover hit zones with live crosshair and 4 curve coordinate dots
  const hitW = plotW / Math.max(1, refSeries.length);
  const hitZones = refSeries
    .map((pt, i) => {
      const xPos = xAt(i);
      const ageHdr =
        pt.spouseAge != null && primaryName && spouseName
          ? `${primaryName} ${pt.age} / ${spouseName} ${pt.spouseAge} (${pt.year})`
          : `Age ${pt.age} (${pt.year})`;
      const lines = [ageHdr];
      const dotYs = [];
      crashes.forEach((c, idx) => {
        const val = seriesVals[idx][i] ?? 0;
        const status = val <= 0 ? ' (Depleted)' : '';
        lines.push(`${c.name}: ${fmtMoney(val)}${status}`);
        dotYs.push(yAt(val).toFixed(1));
      });
      return `<rect x="${(xPos - hitW / 2).toFixed(1)}" y="${pad.top}" width="${Math.max(6, hitW).toFixed(1)}" height="${plotH}" fill="transparent" style="cursor:crosshair" data-x="${xPos.toFixed(1)}" data-dots="${dotYs.join(',')}" data-tip="${esc(lines.join('|'))}" />`;
    })
    .join('');

  const hoverDots = crashes
    .map(
      (_, idx) =>
        `<circle class="hover-dot" cx="0" cy="0" r="4.3" fill="${colors[idx % colors.length]}" stroke="var(--surface)" stroke-width="1.6" />`
    )
    .join('');

  const fmtDepleted = (c) => {
    if (c.survived) return 'Survives';
    const pTag = primaryName ? `${primaryName} ${c.depletedAge}` : `Age ${c.depletedAge}`;
    const sTag = spouseName && c.depletedSpouseAge != null ? ` / ${spouseName} ${c.depletedSpouseAge}` : '';
    return `Depletes @ ${pTag}${sTag}`;
  };

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Historical Bear Market Stress Test">
        ${grid}
        ${paths}
        <g class="chart-hover-guide" style="pointer-events:none;opacity:0">
          <line class="hover-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${H - pad.bottom}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3,3" />
          ${hoverDots}
        </g>
        ${xLabels}
        <text x="${(pad.left + plotW / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="10.5" fill="var(--muted)" opacity="0.85">${esc(crashAxisCaption)}</text>
        ${hitZones}
      </svg>
    </div>
    <div class="chart-legend">
      ${crashes
        .map(
          (c, i) =>
            `<span class="legend-item"><span class="legend-swatch" style="background:${colors[i % colors.length]}"></span>${esc(c.name)} (${esc(fmtDepleted(c))})</span>`
        )
        .join('')}
    </div>
  `;
}

// 3. Single-Year Interactive Cash Flow Sankey Diagram
export function renderSankeyChart(row, dollarMode = 'today', opts = {}) {
  if (!row) return '';
  const scale = (nom) => Math.max(0, displayFromNominal(nom, row.inflFactor, dollarMode));
  const salLabel = opts.salaryLabel || 'Salaries';
  const ssLabel = opts.ssLabel || 'Social Security';

  const sources = [
    { label: salLabel, val: scale(row.salaries), color: '#146148' },
    { label: 'Net Rental Income', val: scale(Math.max(0, row.netRentalCashFlow)), color: '#0e7490' },
    { label: 'Passive / Other', val: scale(row.passiveIncome), color: '#2563eb' },
    { label: ssLabel, val: scale(row.ssGross), color: '#059669' },
    { label: 'Pre-Tax / RMD', val: scale(row.wdPreTax), color: '#d97706' },
    { label: 'Brokerage & Cash', val: scale(row.wdBrokerage + row.wdCash), color: '#4f46e5' },
    { label: 'Tax-Free Roth / HSA', val: scale(row.wdRoth + row.wdHsa), color: '#7c3aed' },
  ].filter((s) => s.val >= 200);

  const uses = [
    { label: 'Essential Living', val: scale(row.essentialSpending), color: '#146148' },
    { label: 'Discretionary', val: scale(row.discretionarySpending), color: '#2a9d8f' },
    { label: 'Healthcare & LTC', val: scale(row.healthcareTotal), color: '#0284c7' },
    { label: 'Medicare IRMAA', val: scale(row.irmaaCost), color: '#d97706' },
    { label: 'Federal & State Taxes', val: scale(row.totalTax), color: '#b42318' },
    { label: 'Reinvested Surplus', val: scale(row.surplusReinvested), color: '#6b46c1' },
  ].filter((u) => u.val >= 200);

  const totalIn = Math.max(1, sources.reduce((s, x) => s + x.val, 0));
  const totalOut = Math.max(1, uses.reduce((s, x) => s + x.val, 0));
  const maxTotal = Math.max(totalIn, totalOut);

  const W = 1040;
  const H = 380;
  const nodeW = 18;
  const leftX = 185;
  const midX = W / 2 - nodeW / 2;
  const rightX = W - 205;
  const usableH = H - 40;
  const gap = 9;

  const layoutNodes = (list, xPos, alignRightLabel) => {
    const availH = usableH - gap * Math.max(0, list.length - 1);
    const sum = Math.max(1, list.reduce((s, x) => s + x.val, 0));
    let y = 18;
    return list.map((item) => {
      const h = Math.max(12, (item.val / sum) * availH);
      const node = { ...item, x: xPos, y, h, alignRightLabel };
      y += h + gap;
      return node;
    });
  };

  const leftNodes = layoutNodes(sources, leftX, false);
  const rightNodes = layoutNodes(uses, rightX, true);

  const midH = Math.min(usableH, Math.max(80, usableH * 0.85));
  const midY = (H - midH) / 2;

  let midInCursor = midY;
  const leftRibbons = leftNodes
    .map((n) => {
      const sliceH = Math.max(3, (n.val / totalIn) * midH);
      const y1a = n.y;
      const y1b = n.y + n.h;
      const y2a = midInCursor;
      const y2b = midInCursor + sliceH;
      midInCursor += sliceH;
      const cx = (leftX + nodeW + midX) / 2;
      const path = `M${leftX + nodeW},${y1a.toFixed(1)} C${cx},${y1a.toFixed(1)} ${cx},${y2a.toFixed(1)} ${midX},${y2a.toFixed(1)} L${midX},${y2b.toFixed(1)} C${cx},${y2b.toFixed(1)} ${cx},${y1b.toFixed(1)} ${leftX + nodeW},${y1b.toFixed(1)} Z`;
      const tip = `${n.label}: ${fmtMoney(n.val)} (${Math.round((n.val / maxTotal) * 100)}% of cash flow)`;
      return `<path d="${path}" fill="${n.color}" fill-opacity="0.28" data-tip="${esc(tip)}" />`;
    })
    .join('');

  let midOutCursor = midY;
  const rightRibbons = rightNodes
    .map((n) => {
      const sliceH = Math.max(3, (n.val / totalOut) * midH);
      const y1a = midOutCursor;
      const y1b = midOutCursor + sliceH;
      midOutCursor += sliceH;
      const y2a = n.y;
      const y2b = n.y + n.h;
      const cx = (midX + nodeW + rightX) / 2;
      const path = `M${midX + nodeW},${y1a.toFixed(1)} C${cx},${y1a.toFixed(1)} ${cx},${y2a.toFixed(1)} ${rightX},${y2a.toFixed(1)} L${rightX},${y2b.toFixed(1)} C${cx},${y2b.toFixed(1)} ${cx},${y1b.toFixed(1)} ${midX + nodeW},${y1b.toFixed(1)} Z`;
      const tip = `${n.label}: ${fmtMoney(n.val)} (${Math.round((n.val / maxTotal) * 100)}% of outflows)`;
      return `<path d="${path}" fill="${n.color}" fill-opacity="0.28" data-tip="${esc(tip)}" />`;
    })
    .join('');

  const drawNodes = (nodes) =>
    nodes
      .map((n) => {
        const textX = n.alignRightLabel ? n.x + nodeW + 8 : n.x - 8;
        const anchor = n.alignRightLabel ? 'start' : 'end';
        const mid = n.y + n.h / 2;
        return `
          <rect x="${n.x}" y="${n.y.toFixed(1)}" width="${nodeW}" height="${n.h.toFixed(1)}" rx="3" fill="${n.color}" />
          <text x="${textX}" y="${(mid - 1).toFixed(1)}" text-anchor="${anchor}" font-size="11.5" font-weight="600" fill="var(--text)">${esc(n.label)}</text>
          <text x="${textX}" y="${(mid + 12).toFixed(1)}" text-anchor="${anchor}" font-size="11" fill="var(--muted)">${esc(fmtCompact(n.val))}</text>
        `;
      })
      .join('');

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Single Year Cash Flow Sankey">
        ${leftRibbons}
        ${rightRibbons}
        ${drawNodes(leftNodes)}
        <rect x="${midX}" y="${midY.toFixed(1)}" width="${nodeW}" height="${midH.toFixed(1)}" rx="4" fill="var(--text)" fill-opacity="0.82" />
        <text x="${midX + nodeW / 2}" y="${(midY - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text)">Cash Pool (${esc(fmtCompact(totalIn))})</text>
        ${drawNodes(rightNodes)}
      </svg>
    </div>
  `;
}

// 4. Lifetime Stacked Income & Withdrawal Mix Bar Chart
export function renderStackedCashFlowChart(rows, dollarMode = 'today', opts = {}) {
  if (!rows || !rows.length) return '';
  const W = 1040;
  const H = 310;
  const pad = { top: 18, right: 24, bottom: 34, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const salLabel = opts.salaryLabel || 'Salaries';
  const ssLabel = opts.ssLabel || 'Social Security';
  const seriesDefs = [
    { key: 'salaries', label: salLabel, color: '#146148' },
    { key: 'rentalPassive', label: 'Rental & Passive', color: '#0284c7' },
    { key: 'ss', label: ssLabel, color: '#10b981' },
    { key: 'preTax', label: 'Pre-Tax / RMD', color: '#d97706' },
    { key: 'brokCash', label: 'Brokerage & Cash', color: '#4f46e5' },
    { key: 'rothHsa', label: 'Roth & HSA', color: '#7c3aed' },
  ];

  const items = rows.map((r) => {
    const sc = (v) => Math.max(0, displayFromNominal(v, r.inflFactor, dollarMode));
    const vals = {
      salaries: sc(r.salaries),
      rentalPassive: sc(Math.max(0, r.netRentalCashFlow) + r.passiveIncome),
      ss: sc(r.ssGross),
      preTax: sc(r.wdPreTax),
      brokCash: sc(r.wdBrokerage + r.wdCash),
      rothHsa: sc(r.wdRoth + r.wdHsa),
    };
    const total = Object.values(vals).reduce((a, b) => a + b, 0);
    return {
      age: r.age,
      year: r.year,
      vals,
      pSal: sc(r.primarySalary || 0),
      sSal: sc(r.spouseSalary || 0),
      total,
      spend: sc(r.essentialSpending + r.discretionarySpending + r.healthcareTotal + r.irmaaCost + r.totalTax),
    };
  });

  const maxY = Math.max(50000, ...items.map((x) => Math.max(x.total, x.spend))) * 1.08;
  const barW = Math.max(5, plotW / items.length - 2.5);
  const yAt = (v) => pad.top + plotH - (v / maxY) * plotH;

  const grid = [0, 0.33, 0.66, 1]
    .map((f) => {
      const val = maxY * f;
      const y = yAt(val);
      return `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${f === 0 ? '' : '3,3'}" />
              <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="var(--muted)">${esc(fmtCompact(val))}</text>`;
    })
    .join('');

  const bars = items
    .map((it, idx) => {
      const x = pad.left + idx * (plotW / items.length) + 1;
      let acc = 0;
      const salBreakdown =
        opts.scope === 'joint' && opts.includeSpouse && (it.pSal > 0 || it.sSal > 0)
          ? ` (${opts.primaryName || 'Primary'}: ${fmtCompact(it.pSal)} + ${opts.spouseName || 'Spouse'}: ${fmtCompact(it.sSal)})`
          : '';
      const tip = `Age ${it.age} (${it.year})|${salLabel}: ${fmtMoney(it.vals.salaries)}${salBreakdown}|Rental & Passive: ${fmtMoney(it.vals.rentalPassive)}|${ssLabel}: ${fmtMoney(it.vals.ss)}|Pre-Tax/RMD: ${fmtMoney(it.vals.preTax)}|Spending+Tax: ${fmtMoney(it.spend)}`;
      const rects = seriesDefs
        .map((s) => {
          const v = it.vals[s.key];
          if (v <= 0) return '';
          const yTop = yAt(acc + v);
          const yBot = yAt(acc);
          acc += v;
          return `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(1, yBot - yTop).toFixed(1)}" fill="${s.color}" data-tip="${esc(tip)}" />`;
        })
        .join('');
      return rects;
    })
    .join('');

  const spendLine = items
    .map((it, idx) => {
      const x = pad.left + (idx + 0.5) * (plotW / items.length);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${yAt(it.spend).toFixed(1)}`;
    })
    .join(' ');

  const step = Math.max(1, Math.round(items.length / 10));
  const minGapToEnd = Math.max(2, Math.floor(step * 0.55));
  const xLabels = items
    .map((it, idx) =>
      (idx % step === 0 && items.length - 1 - idx >= minGapToEnd) || idx === items.length - 1
        ? `<text x="${(pad.left + (idx + 0.5) * (plotW / items.length)).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="var(--muted)">${it.age}</text>`
        : ''
    )
    .join('');

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lifetime Income and Withdrawal Mix">
        ${grid}
        ${bars}
        <path d="${spendLine}" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-dasharray="4,3" />
        ${xLabels}
      </svg>
    </div>
    <div class="chart-legend">
      ${seriesDefs.map((s) => `<span class="legend-item"><span class="legend-swatch" style="background:${s.color}"></span>${s.label}</span>`).join('')}
      <span class="legend-item"><span class="legend-swatch" style="background:var(--text)"></span>Total Outflow + Tax</span>
    </div>
  `;
}

// 5. Glide Path & Bond Tent Area Chart
export function renderGlidePathChart(rows, retireAge) {
  if (!rows || rows.length < 2) return '';
  const W = 960;
  const H = 250;
  const pad = { top: 16, right: 28, bottom: 32, left: 50 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const xAt = (i) => pad.left + (i / (rows.length - 1)) * plotW;
  const yAt = (pct) => pad.top + plotH - pct * plotH;

  const eqTop = rows.map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r.mix.equity).toFixed(1)}`).join(' ');
  const eqArea = `${eqTop} L${xAt(rows.length - 1).toFixed(1)},${yAt(0).toFixed(1)} L${xAt(0).toFixed(1)},${yAt(0).toFixed(1)} Z`;

  const bondTop = rows
    .map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(r.mix.equity + r.mix.bond).toFixed(1)}`)
    .join(' ');
  const bondBot = [...rows]
    .reverse()
    .map((r, idx) => {
      const i = rows.length - 1 - idx;
      return `L${xAt(i).toFixed(1)},${yAt(r.mix.equity).toFixed(1)}`;
    })
    .join(' ');
  const bondArea = `${bondTop} ${bondBot} Z`;

  const cashTop = `M${xAt(0).toFixed(1)},${yAt(1).toFixed(1)} L${xAt(rows.length - 1).toFixed(1)},${yAt(1).toFixed(1)}`;
  const cashBot = [...rows]
    .reverse()
    .map((r, idx) => {
      const i = rows.length - 1 - idx;
      return `L${xAt(i).toFixed(1)},${yAt(r.mix.equity + r.mix.bond).toFixed(1)}`;
    })
    .join(' ');
  const cashArea = `${cashTop} ${cashBot} Z`;

  const retIdx = rows.findIndex((r) => r.age >= retireAge);
  const retLine =
    retIdx >= 0
      ? `<line x1="${xAt(retIdx).toFixed(1)}" y1="${pad.top}" x2="${xAt(retIdx).toFixed(1)}" y2="${H - pad.bottom}" stroke="#fff" stroke-width="2" stroke-dasharray="4,3" />`
      : '';

  const step = Math.max(1, Math.round(rows.length / 9));
  const minGapToEnd = Math.max(2, Math.floor(step * 0.55));
  const xLabels = rows
    .map((r, i) =>
      (i % step === 0 && rows.length - 1 - i >= minGapToEnd) || i === rows.length - 1
        ? `<text x="${xAt(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11.5" fill="var(--muted)">Age ${r.age}</text>`
        : ''
    )
    .join('');

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Portfolio Glide Path and Bond Tent">
        <path d="${eqArea}" fill="#146148" fill-opacity="0.78" />
        <path d="${bondArea}" fill="#2563eb" fill-opacity="0.58" />
        <path d="${cashArea}" fill="#d97706" fill-opacity="0.55" />
        ${retLine}
        <text x="${pad.left - 8}" y="${(yAt(1) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--muted)">100%</text>
        <text x="${pad.left - 8}" y="${(yAt(0.5) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--muted)">50%</text>
        <text x="${pad.left - 8}" y="${(yAt(0) + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--muted)">0%</text>
        ${xLabels}
      </svg>
    </div>
    <div class="chart-legend">
      <span class="legend-item"><span class="legend-swatch" style="background:#146148"></span>Equities</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#2563eb"></span>Bonds (includes 5-Yr Bond Tent)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#d97706"></span>Cash Reserve</span>
    </div>
  `;
}

// 6. Interactive Stress Test Lab 9-Bar Chart (Baseline + 7 Individual Shocks + Combined Compound Shock)
export function renderStressLabChart(bars, metricMode = 'success', dollarMode = 'today') {
  if (!bars || !bars.length) return '<p class="muted-sm">No stress results available yet.</p>';
  const W = 940;
  const H = 340;
  const pad = { top: 28, right: 24, bottom: 56, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const valOf = (b) => {
    if (metricMode === 'p10') return displayAmount(b.p10EndingReal || 0, b.inflEnd || 1, dollarMode);
    if (metricMode === 'median') return displayAmount(b.medianEndingReal || 0, b.inflEnd || 1, dollarMode);
    return Number(b.successRate) || 0;
  };

  const vals = bars.map(valOf);
  const maxVal =
    metricMode === 'success'
      ? 100
      : Math.max(100000, ...vals) * 1.14;

  const yAt = (v) => pad.top + plotH - (Math.max(0, Math.min(maxVal, v)) / maxVal) * plotH;
  const baseVal = valOf(bars[0]);
  const baseY = yAt(baseVal);

  const ticks = metricMode === 'success' ? [0, 25, 50, 75, 100] : [0, 0.25, 0.5, 0.75, 1].map((f) => maxVal * f);
  const grid = ticks
    .map((v) => {
      const y = yAt(v);
      const lbl = metricMode === 'success' ? `${Math.round(v)}%` : fmtCompact(v);
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${v === 0 ? '' : '3,3'}" />
        <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11.5" fill="var(--muted)">${esc(lbl)}</text>
      `;
    })
    .join('');

  const slotW = plotW / bars.length;
  const barW = Math.min(54, Math.max(26, slotW * 0.58));

  const barEls = bars
    .map((b, i) => {
      const v = vals[i];
      const cx = pad.left + slotW * i + slotW / 2;
      const x = cx - barW / 2;
      const yTop = yAt(v);
      const barH = Math.max(3, pad.top + plotH - yTop);
      const labelTop = metricMode === 'success' ? `${Math.round(v)}%` : fmtCompact(v);
      const deltaTxt = b.isBaseline
        ? 'Base'
        : metricMode === 'success'
          ? `${b.deltaSuccess > 0 ? '+' : ''}${b.deltaSuccess.toFixed(1)} pts`
          : (() => {
              const d = v - baseVal;
              return `${d >= 0 ? '+' : '-'}${fmtCompact(Math.abs(d))}`;
            })();

      const p10Disp = fmtCompact(displayAmount(b.p10EndingReal || 0, b.inflEnd || 1, dollarMode));
      const p50Disp = fmtCompact(displayAmount(b.medianEndingReal || 0, b.inflEnd || 1, dollarMode));
      const taxDisp = fmtCompact(dollarMode === 'today' ? b.lifetimeTaxReal : b.lifetimeTaxReal * (b.inflEnd || 1));
      const ciTxt = b.successCi95 ? ` (95% CI ${b.successCi95[0].toFixed(0)}–${b.successCi95[1].toFixed(0)}%)` : '';
      const tip = [
        `${b.label}: ${b.detail}`,
        `Success Rate: ${b.successRate}%${ciTxt} (${b.isBaseline ? 'baseline' : `${b.deltaSuccess >= 0 ? '+' : ''}${b.deltaSuccess.toFixed(1)} pts`})`,
        `P10 Stress Floor: ${p10Disp} · Median P50: ${p50Disp}`,
        `Est. Lifetime Taxes + IRMAA: ${taxDisp}`,
      ].join('|');

      const lines = Array.isArray(b.shortLabel) ? b.shortLabel : [b.label];
      const xTxt = lines
        .slice(0, 2)
        .map(
          (ln, li) =>
            `<text x="${cx.toFixed(1)}" y="${H - pad.bottom + 18 + li * 14}" text-anchor="middle" font-size="11.5" font-weight="${b.isCombined || b.isBaseline ? '700' : '500'}" fill="${b.isCombined ? '#dc2626' : 'var(--text)'}">${esc(ln)}</text>`
        )
        .join('');

      const hitY = pad.top;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="${b.color}" fill-opacity="${b.isCombined ? '0.94' : '0.88'}" />
          ${b.isCombined ? `<rect x="${(x - 1).toFixed(1)}" y="${(yTop - 1).toFixed(1)}" width="${(barW + 2).toFixed(1)}" height="${(barH + 2).toFixed(1)}" rx="6" fill="none" stroke="#991b1b" stroke-width="1.5" stroke-dasharray="3,2" />` : ''}
          <text x="${cx.toFixed(1)}" y="${Math.max(13, yTop - 7).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--text)">${esc(labelTop)}</text>
          ${!b.isBaseline ? `<text x="${cx.toFixed(1)}" y="${H - pad.bottom + 46}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${b.deltaSuccess <= -4 ? '#dc2626' : b.deltaSuccess < 0 ? '#d97706' : 'var(--muted)'}">${esc(deltaTxt)}</text>` : `<text x="${cx.toFixed(1)}" y="${H - pad.bottom + 46}" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--muted)">Base</text>`}
          ${xTxt}
          <rect x="${(pad.left + slotW * i).toFixed(1)}" y="${hitY}" width="${slotW.toFixed(1)}" height="${plotH + 48}" fill="transparent" data-tip="${esc(tip)}" style="cursor:pointer" />
        </g>
      `;
    })
    .join('');

  const baseLine = `<line x1="${pad.left}" y1="${baseY.toFixed(1)}" x2="${W - pad.right}" y2="${baseY.toFixed(1)}" stroke="#4f46e5" stroke-width="1.5" stroke-dasharray="5,4" opacity="0.7" />`;

  return `
    <div class="chart-box">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Stress Test Comparison Bar Chart">
        ${grid}
        ${barEls}
        ${baseLine}
      </svg>
    </div>
  `;
}
