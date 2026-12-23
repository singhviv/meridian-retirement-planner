import { esc, fmtCompact, fmtMoney, displayAmount } from './format.js';

const PREF_KEY = 'meridian_choice_advisor_enabled_v1';

export function isChoiceAdvisorEnabled() {
  try {
    return localStorage.getItem(PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setChoiceAdvisorEnabled(enabled) {
  try {
    localStorage.setItem(PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota / private mode
  }
  if (!enabled) hideChoiceAdvisor();
}

export function hideChoiceAdvisor() {
  const el = document.getElementById('choice-advisor-card');
  if (el) el.hidden = true;
}

// Capture a lightweight before/after metric snapshot around any control knob change
export function captureAdvisorSnapshot(store) {
  const mc = store.getCachedMc();
  const sum = mc?.base?.summary;
  const dm = store.dollarMode || 'today';
  const inflEnd = sum?.finalInflFactor || 1;
  if (!mc || !sum) return null;
  return {
    dollarMode: dm,
    successRate: mc.successRate ?? 0,
    medianEnd: displayAmount(mc.medianEndingReal, inflEnd, dm),
    p10End: displayAmount(mc.p10EndingReal, inflEnd, dm),
    lifeTax:
      dm === 'today'
        ? sum.lifetimeTaxPlusIrmaaReal
        : (sum.lifetimeTaxPlusIrmaaNominal ?? displayAmount(sum.lifetimeTaxPlusIrmaaReal, inflEnd * 0.65, dm)),
    irmaaYears: sum.irmaaYears ?? 0,
    heirLeg: displayAmount(sum.heirAfterTaxReal, inflEnd, dm),
    heirTaxFreePct: sum.heirTaxFreeSharePct ?? 0,
  };
}

// Concise 1-line inline descriptions for dropdowns in the Quick What-If Sandbox
export const ROTH_POLICY_HINTS = {
  none: 'Zero conversions — no upfront tax, but Pre-Tax IRAs may trigger large RMDs at age 73–75.',
  fill12: 'Converts only up to the low 12% federal bracket each year — gentle, low-tax smoothing.',
  fill22_irmaa1: 'Fills the 22% bracket while stopping safely below Medicare IRMAA Tier 1 surcharges.',
  fill22_full: 'Fills the full 22% bracket even if conversions temporarily trigger Medicare IRMAA.',
  fill24_irmaa2: 'Fills the 24% bracket while capping conversions below Medicare IRMAA Tier 2 cliffs.',
  fill24_full: 'Aggressively fills the full 24% bracket to drain Pre-Tax IRAs and maximize tax-free Roth.',
};

export const WITHDRAWAL_METHOD_HINTS = {
  standard: 'Spends Taxable Brokerage → Cash → Pre-Tax → Roth in classic order.',
  bracket_fill: 'Draws Pre-Tax IRA up to the low 12% bracket early before tapping Brokerage/Roth.',
  three_bucket: 'Spends your Cash reserve during bear markets (>5% equity drop) to avoid selling stocks low.',
  guardrails: 'Flexes discretionary spending ±10% in extreme markets (Guyton-Klinger) to boost survival.',
};

export function buildKnobAdvice(knob, params, afterSnap) {
  const irmaaYrs = afterSnap?.irmaaYears ?? 0;
  const heirPct = afterSnap?.heirTaxFreePct ?? 0;

  if (knob === 'retireAge') {
    const { personName, oldAge, newAge } = params;
    const diff = newAge - oldAge;
    const yrs = Math.abs(diff);
    const yrWord = yrs === 1 ? 'year' : 'years';
    if (diff < 0) {
      const acaGap = Math.max(0, 65 - newAge);
      return {
        title: `${personName} Retires Earlier (Age ${oldAge} → ${newAge})`,
        summary: `Moving ${personName}'s retirement ${yrs} ${yrWord} earlier trades earning years for extra healthy early-retirement time.`,
        pros: [
          `Gains ${yrs} extra healthy "Go-Go" retirement ${yrWord} for travel, family, and personal projects.`,
          'Opens a longer low-earned-income window for low-bracket Roth conversions before Social Security & RMDs start.',
        ],
        cons: [
          `Foregoes ${yrs} ${yrWord} of peak salary, 401(k) savings, and employer match while adding ${yrs} extra withdrawal ${yrWord}.`,
          acaGap > 0
            ? `Creates a ${acaGap}-year pre-Medicare ACA healthcare bridge until age 65 (watch ACA subsidy cliffs).`
            : 'Increases exposure to early sequence-of-returns risk if a bear market hits right after retiring.',
        ],
      };
    }
    return {
      title: `${personName} Retires Later (Age ${oldAge} → ${newAge})`,
      summary: `Working ${yrs} extra ${yrWord} is one of the highest-impact levers in retirement math.`,
      pros: [
        `Adds ${yrs} more ${yrWord} of salary, savings, and portfolio compounding while shortening total retirement withdrawals.`,
        newAge >= 65
          ? 'Eliminates pre-Medicare ACA healthcare bridge costs once Medicare begins at age 65.'
          : 'Shortens your pre-Medicare ACA healthcare bridge and raises your P10 bear-market stress floor.',
      ],
      cons: [
        `Delays full-time retirement freedom for ${personName} by ${yrs} ${yrWord}.`,
        'Extra peak-earning years keep marginal tax rates higher and shorten the pre-RMD Roth conversion window.',
      ],
    };
  }

  if (knob === 'spending') {
    const { oldVal, newVal } = params;
    const diff = newVal - oldVal;
    if (diff < 0) {
      return {
        title: `Base Spending Reduced (${fmtMoney(oldVal)} → ${fmtMoney(newVal)}/yr)`,
        summary: `Trimming ${fmtMoney(Math.abs(diff))}/yr reduces portfolio drawdowns every single year of retirement.`,
        pros: [
          'Directly lowers your withdrawal rate, boosting Monte Carlo readiness and bear-market survival.',
          'Reduces taxable IRA withdrawals, lowering lifetime income taxes and Medicare IRMAA cliff risk.',
        ],
        cons: [
          'Tightens your discretionary travel, dining, and gifting budget during active Go-Go years.',
          'Consider testing Guyton-Klinger Guardrails instead if you prefer flexing spending only in down markets.',
        ],
      };
    }
    return {
      title: `Base Spending Increased (${fmtMoney(oldVal)} → ${fmtMoney(newVal)}/yr)`,
      summary: `Adding ${fmtMoney(diff)}/yr expands your retirement lifestyle across your full horizon.`,
      pros: [
        'Funds richer travel, dining, healthcare cushion, and family experiences while energy is highest.',
        'Stress-tests whether your portfolio comfortably supports a higher lifestyle margin.',
      ],
      cons: [
        'Compounds with inflation every year — raising withdrawal pressure and sequence-of-returns risk.',
        'Pulls more from taxable/pre-tax accounts, which can lift lifetime taxes and trigger higher IRMAA tiers.',
      ],
    };
  }

  if (knob === 'equities') {
    const { oldVal, newVal } = params;
    if (newVal > oldVal) {
      return {
        title: `Higher Retirement Equities (${oldVal}% → ${newVal}%)`,
        summary: `Tilting more into stocks increases expected long-term compounding over a multi-decade horizon.`,
        pros: [
          'Stronger long-term growth engine to outpace inflation and expand median ending wealth & heir legacy.',
          'Helps combat 1970s-style stagflation where fixed-income bonds lose real purchasing power.',
        ],
        cons: [
          'Deeper portfolio drops during severe bear markets (1929, 2000, 2022), which can lower your P10 stress floor.',
          'Pair with a 5-Year Bond Tent or 3-Bucket Downturn Shield to avoid selling stocks at market lows.',
        ],
      };
    }
    return {
      title: `More Conservative Mix (${oldVal}% → ${newVal}% Equities)`,
      summary: `Shifting toward bonds and cash cushions early-retirement volatility.`,
      pros: [
        'Shallower drawdowns during equity bear markets, helping protect your P10 stress floor.',
        'Creates a calmer ride around retirement day 1 when sequence-of-returns risk peaks.',
      ],
      cons: [
        'Lower expected long-term real returns can shrink ending portfolio and after-tax heir legacy.',
        'If equities fall too low (<45%), multi-decade inflation can gradually erode purchasing power.',
      ],
    };
  }

  if (knob === 'rothPolicy') {
    const { newPolicy, policyName } = params;
    const map = {
      none: {
        summary: 'Pauses all voluntary Roth conversions and leaves Pre-Tax IRAs untouched until RMDs.',
        pros: [
          'Zero upfront conversion tax bill — keeps 100% of brokerage dollars invested today.',
          'Keeps early-retirement MAGI low, maximizing ACA healthcare subsidies before age 65.',
        ],
        cons: [
          'Pre-Tax IRAs keep compounding into larger forced RMDs at age 73–75, often spiking late-life taxes & IRMAA.',
          `Leaves more taxable Pre-Tax IRA dollars for heirs under the SECURE 2.0 10-year rule (${heirPct}% tax-free legacy).`,
        ],
      },
      fill12: {
        summary: 'Converts only enough Pre-Tax IRA each year to stay inside the 12% federal tax bracket.',
        pros: [
          'Locks in historically low 12% federal tax rates while keeping Medicare IRMAA exposure minimal.',
          'Gradually trims future RMDs without triggering painful upfront tax bills.',
        ],
        cons: [
          'Converts modest dollar amounts each year — large Pre-Tax IRAs may still face sizable RMDs at 73–75.',
          'Leaves less Roth tax-free compounding for heirs compared to 22% or 24% bracket-fill strategies.',
        ],
      },
      fill22_irmaa1: {
        summary: 'Fills the 22% federal bracket while automatically capping conversions below Medicare IRMAA Tier 1.',
        pros: [
          'Strong tax-efficiency sweet spot: shrinks Pre-Tax IRAs at 22% while protecting against IRMAA cliff surcharges.',
          `Builds a large tax-free Roth reserve (${heirPct}% tax-free/stepped-up heir legacy) with ${irmaaYrs} IRMAA yrs.`,
        ],
        cons: [
          'Converts slightly slower than uncapped strategies once age 63+ IRMAA lookback kicks in.',
          'Requires taxable brokerage/cash outside the IRA to pay upfront conversion taxes cleanly.',
        ],
      },
      fill22_full: {
        summary: 'Fills the entire 22% federal bracket each conversion year without stopping at IRMAA cliffs.',
        pros: [
          'Moves substantially more money into 100% tax-free Roth growth before RMDs begin.',
          'Reduces Widow’s Tax Trap exposure if one spouse passes early and brackets drop from MFJ to Single.',
        ],
        cons: [
          `Can trigger Medicare IRMAA surcharges during conversion years (${irmaaYrs} IRMAA yrs in your plan).`,
          'Higher upfront federal + state tax outflow reduces near-term taxable brokerage liquidity.',
        ],
      },
      fill24_irmaa2: {
        summary: 'Fills up to the 24% federal bracket while respecting Medicare IRMAA Tier 2 cliff limits.',
        pros: [
          'Rapidly drains large Pre-Tax IRAs before RMDs while preventing the steepest upper-tier IRMAA cliffs.',
          `Drives a very high tax-free heir legacy (${heirPct}% tax-free/stepped-up) under SECURE 2.0.`,
        ],
        cons: [
          `Still pays 24% federal + state taxes upfront and triggers Tier 1 IRMAA (${irmaaYrs} IRMAA yrs).`,
          'Only wins if future RMD / heir marginal rates match or exceed your 24% conversion rate.',
        ],
      },
      fill24_full: {
        summary: 'Aggressively fills the entire 24% federal bracket every eligible year to eliminate Pre-Tax RMDs.',
        pros: [
          `Maximizes tax-free Roth growth and shields heirs from SECURE 2.0 10-year IRA taxes (${heirPct}% tax-free legacy).`,
          'Virtually eliminates late-life RMD spikes and the Widow’s Tax Trap.',
        ],
        cons: [
          `Highest upfront tax bill and Medicare IRMAA exposure (${irmaaYrs} IRMAA yrs) during early retirement.`,
          'Compare with "Fill 22% (Cap Under IRMAA Tier 1)" if you prefer lower early tax drag and higher P10 liquidity.',
        ],
      },
    };
    const info = map[newPolicy] || map.fill22_irmaa1;
    return {
      title: `Roth Policy: ${policyName}`,
      ...info,
    };
  }

  if (knob === 'withdrawalMethod') {
    const { newMethod, methodName } = params;
    const map = {
      standard: {
        summary: 'Draws Brokerage → Cash → Pre-Tax → Roth in classic tax-deferred order.',
        pros: [
          'Simple to follow and keeps Pre-Tax & Roth accounts compounding tax-advantaged as long as possible.',
          'Often keeps early-retirement ordinary taxable income very low.',
        ],
        cons: [
          'Sells equities even during bear markets, leaving your portfolio more exposed to sequence-of-returns crashes.',
          'Allows Pre-Tax IRAs to grow unchecked until age 73–75 RMDs unless paired with Roth conversions.',
        ],
      },
      bracket_fill: {
        summary: 'Taps Pre-Tax IRA dollars up to the 12% bracket before drawing from Brokerage and Roth.',
        pros: [
          'Uses up low 12% tax bracket room every year instead of letting it go to waste.',
          'Shrinks future RMD cliffs and smooths effective tax rates across retirement.',
        ],
        cons: [
          'Slightly raises ordinary taxable income in early retirement (watch ACA subsidy cliffs pre-65).',
          'Does not automatically isolate a cash cushion for equity bear markets like 3-Bucket Shield.',
        ],
      },
      three_bucket: {
        summary: 'Maintains a Cash buffer and spends it first during equity drops (>5%) instead of selling stocks low.',
        pros: [
          'Directly defends against sequence-of-returns crashes (1929, 2000, 2022) by letting equities recover.',
          'Improves peace of mind and P10 stress floor without forcing sudden lifestyle cuts.',
        ],
        cons: [
          'Holding 1.5–2 years of spending in cash introduces mild return drag during long bull markets.',
          'Requires refilling the cash bucket during strong up-market years.',
        ],
      },
      guardrails: {
        summary: 'Uses Guyton-Klinger rules to trim discretionary spending ~10% in deep downturns and give raises in bull markets.',
        pros: [
          'Dramatically raises Monte Carlo survival rates and allows higher starting spending safely.',
          'Adapts automatically to real-world markets rather than blindly overspending through a crash.',
        ],
        cons: [
          'Requires flexibility to trim travel/discretionary spending temporarily during severe bear markets.',
          'Annual income feels slightly less fixed than a flat inflation-adjusted withdrawal plan.',
        ],
      },
    };
    const info = map[newMethod] || map.three_bucket;
    return {
      title: `Withdrawal Strategy: ${methodName}`,
      ...info,
    };
  }

  if (knob === 'rothTaxSource') {
    const isBrok = params.value === 'brokerage';
    return {
      title: isBrok ? 'Pay Roth Taxes from Taxable Brokerage' : 'Withhold Roth Taxes from IRA',
      summary: isBrok
        ? 'Keeps 100% of every converted dollar compounding tax-free inside your Roth IRA.'
        : 'Uses part of the converted IRA itself to pay conversion taxes.',
      pros: isBrok
        ? [
            'Maximizes tax-free Roth compounding and boosts long-term Heir After-Tax Legacy.',
            'Reduces future taxable dividends/capital gains from your brokerage account.',
          ]
        : [
            'Preserves outside taxable brokerage and cash liquidity today.',
            'Works even if taxable brokerage balances are temporarily low.',
          ],
      cons: isBrok
        ? [
            'Uses liquid taxable brokerage funds upfront to cover the conversion tax bill.',
            'May realize small capital gains if appreciated brokerage shares are sold to pay tax.',
          ]
        : [
            'Permanently shrinks the dollar amount entering your tax-free Roth account.',
            'Before age 59½, withheld IRA amounts can also incur a 10% IRS early-withdrawal penalty.',
          ],
    };
  }

  return null;
}

function fmtDelta(before, after, { isPct = false, invertGood = false } = {}) {
  const diff = (after || 0) - (before || 0);
  if (Math.abs(diff) < (isPct ? 0.5 : 500)) {
    return { text: 'No change', cls: 'neutral' };
  }
  const sign = diff > 0 ? '+' : '−';
  const absStr = isPct ? `${Math.abs(Math.round(diff))}%` : fmtCompact(Math.abs(diff));
  const good = invertGood ? diff < 0 : diff > 0;
  return { text: `${sign}${absStr}`, cls: good ? 'good' : 'bad' };
}

export function showChoiceAdvisor(store, { knob, params, beforeSnap, afterSnap, undoFn }) {
  if (!isChoiceAdvisorEnabled()) return;
  const card = document.getElementById('choice-advisor-card');
  if (!card) return;
  const advice = buildKnobAdvice(knob, params, afterSnap);
  if (!advice) return;

  const dReady = fmtDelta(beforeSnap?.successRate, afterSnap?.successRate, { isPct: true });
  const dMed = fmtDelta(beforeSnap?.medianEnd, afterSnap?.medianEnd);
  const dTax = fmtDelta(beforeSnap?.lifeTax, afterSnap?.lifeTax, { invertGood: true });
  const dHeir = fmtDelta(beforeSnap?.heirLeg, afterSnap?.heirLeg);

  card.innerHTML = `
    <div class="ca-header">
      <div class="ca-title-wrap">
        <span class="ca-badge">⚖️ Choice Trade-Offs</span>
        <div class="ca-title">${esc(advice.title)}</div>
      </div>
      <button type="button" class="ca-close" id="ca-btn-close" aria-label="Close trade-offs popup" title="Dismiss (Esc)">×</button>
    </div>
    <p class="ca-summary">${esc(advice.summary)}</p>
    ${
      beforeSnap && afterSnap
        ? `<div class="ca-deltas">
            <div class="ca-delta-cell">
              <span class="ca-delta-lbl">Readiness</span>
              <strong>${afterSnap.successRate}%</strong>
              <span class="ca-delta-pill ${dReady.cls}">${esc(dReady.text)}</span>
            </div>
            <div class="ca-delta-cell">
              <span class="ca-delta-lbl">Median End</span>
              <strong>${esc(fmtCompact(afterSnap.medianEnd))}</strong>
              <span class="ca-delta-pill ${dMed.cls}">${esc(dMed.text)}</span>
            </div>
            <div class="ca-delta-cell">
              <span class="ca-delta-lbl">Tax + IRMAA</span>
              <strong>${esc(fmtCompact(afterSnap.lifeTax))}</strong>
              <span class="ca-delta-pill ${dTax.cls}">${esc(dTax.text)}</span>
            </div>
            <div class="ca-delta-cell">
              <span class="ca-delta-lbl">Heir Legacy</span>
              <strong>${esc(fmtCompact(afterSnap.heirLeg))}</strong>
              <span class="ca-delta-pill ${dHeir.cls}">${esc(dHeir.text)}</span>
            </div>
          </div>`
        : ''
    }
    <div class="ca-grid">
      <div class="ca-col ca-pros">
        <div class="ca-col-hdr">✓ Pros</div>
        <ul>${(advice.pros || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      </div>
      <div class="ca-col ca-cons">
        <div class="ca-col-hdr">⚠ Trade-Offs / Watch-Outs</div>
        <ul>${(advice.cons || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      </div>
    </div>
    <div class="ca-footer">
      ${undoFn ? '<button type="button" class="btn btn-xs btn-secondary" id="ca-btn-undo">↩ Undo Change</button>' : '<span></span>'}
      <button type="button" class="ca-mute-link" id="ca-btn-mute">Hide trade-off popups</button>
    </div>
  `;

  card.hidden = false;
  card.classList.remove('ca-pop');
  // trigger subtle entrance animation
  void card.offsetWidth;
  card.classList.add('ca-pop');

  card.querySelector('#ca-btn-close')?.addEventListener('click', () => hideChoiceAdvisor());
  card.querySelector('#ca-btn-mute')?.addEventListener('click', () => {
    setChoiceAdvisorEnabled(false);
    // Re-sync Overview toggle button label if currently rendered
    const tgl = document.getElementById('ov-toggle-advisor');
    if (tgl) tgl.textContent = '⚖️ Trade-Off Tips: OFF';
  });
  if (undoFn) {
    card.querySelector('#ca-btn-undo')?.addEventListener('click', () => {
      hideChoiceAdvisor();
      undoFn();
    });
  }
}

export function initChoiceAdvisorGlobalListeners() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideChoiceAdvisor();
  });
}
