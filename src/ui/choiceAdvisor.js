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
    heirLeg: displayAmount(mc.medianHeirLegacyReal ?? sum.heirAfterTaxReal, inflEnd, dm),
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

export const DRAWDOWN_ORDER_HINTS = {
  standard: 'Draws Taxable Brokerage → Cash → Pre-Tax → Roth in classic tax-deferred order.',
  bracket_fill: 'Draws Pre-Tax IRA up to the low 12% bracket early before tapping Brokerage/Roth.',
  pro_rata: 'Splits pulls proportionally across Taxable Brokerage & Pre-Tax to smooth RMD spikes.',
  aca_aware: 'Uses Cash → Brokerage → Roth pre-65 to keep MAGI under 400% FPL, then Bracket-Fill at 65+.',
};

export const SPENDING_POLICY_HINTS = {
  fixed: 'Constant real Spending Smile budget regardless of market swings.',
  guyton_klinger: 'Flexes discretionary spending ±10% on ±20% withdrawal-rate shifts.',
  risk_based_guardrails: 'Income Lab–style triggers anchored to remaining-horizon success rate (accounts for future SS & payoffs).',
};

export const WITHDRAWAL_METHOD_HINTS = DRAWDOWN_ORDER_HINTS;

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

  if (knob === 'spendingPolicy') {
    const { newPolicy, policyName } = params;
    const map = {
      fixed: {
        summary: 'Spends your planned inflation-adjusted Spending Smile steadily every year regardless of market swings.',
        pros: [
          'Simple, predictable annual lifestyle budget that never forces market-driven trims.',
          'Easy to pair with a 5-Year Bond Tent or 3-Bucket Cash Shield for peace of mind.',
        ],
        cons: [
          'Requires holding larger reserves (or accepting lower initial spending) to survive 1966/2000-style bear markets.',
          'Leaves substantial unspent surplus on the table if markets perform average or better.',
        ],
      },
      guyton_klinger: {
        summary: 'Uses classic withdrawal-rate corridors (±20% shift triggers ±10% discretionary adjustment).',
        pros: [
          'Adapts spending automatically during extended drawdowns to improve portfolio survival.',
          'Simple rule of thumb for retirees who already receive full Social Security on day one.',
        ],
        cons: [
          'Ignores future Social Security start dates, mortgage payoffs, and shortening horizon — can trigger false cuts for early retirees.',
          'Consider Risk-Based Guardrails instead for early retirement bridge years.',
        ],
      },
      risk_based_guardrails: {
        summary: 'Anchors spending to live remaining-horizon Probability of Success (Income Lab / Total-Risk framework).',
        pros: [
          'Accounts for future Social Security, pensions, rental mortgage payoffs, Spending Smile drop-offs, and shortening lifespan — ideal for early retirees.',
          'Gives exact dollar portfolio triggers for Prosperity Raises (95% risk) and Preservation Trims (60% risk) while protecting your Essential Living floor.',
        ],
        cons: [
          'Requires checking your portfolio annually against your Upper & Lower Guardrail balances.',
          'Involves modest discretionary flexibility if a severe bear market pushes success probability below your Lower Guardrail.',
        ],
      },
    };
    const info = map[newPolicy] || map.risk_based_guardrails;
    return { title: `Spending Policy: ${policyName}`, ...info };
  }

  if (knob === 'threeBucketShield') {
    const on = Boolean(params.enabled);
    return {
      title: on ? '3-Bucket Cash Shield Enabled' : '3-Bucket Cash Shield Turned Off',
      summary: on
        ? 'Spends your Cash reserve first during equity drops (>5%) and refills Cash during strong up years.'
        : 'Draws directly per your Account Drawdown Order without reserving a separate 2-year bear-market cash bucket.',
      pros: on
        ? [
            'Defends directly against early sequence-of-returns crashes by avoiding selling equities at market lows.',
            'Works independently alongside ANY Drawdown Order (even Bracket-Fill or ACA-Aware) and ANY Spending Policy.',
          ]
        : [
            'Keeps slightly more capital invested in equities during long bull markets (less cash drag).',
            'Simpler rebalancing with fewer cash-refill transfers.',
          ],
      cons: on
        ? [
            'Holding 1.5–2 years of spending in Cash creates mild return drag during strong multi-year bull markets.',
            'Requires topping up Cash after strong up-market years.',
          ]
        : [
            'Higher sequence-of-returns vulnerability if a 2000 or 2008 crash strikes right after retirement.',
            'Consider enabling the 5-Year Bond Tent or Risk-Based Guardrails to cushion bear markets.',
          ],
    };
  }

  if (knob === 'drawdownOrder' || knob === 'withdrawalMethod') {
    const newOrder = params.newOrder || params.newMethod;
    const orderName = params.orderName || params.methodName;
    const map = {
      standard: {
        summary: 'Draws Taxable Brokerage → Cash → Pre-Tax → Roth in classic tax-deferred order.',
        pros: [
          'Simple to execute and maximizes tax-deferred IRA & tax-free Roth compounding early.',
          'Often keeps early-retirement ordinary taxable income very low.',
        ],
        cons: [
          'Allows Pre-Tax IRAs to snowball into larger RMDs at age 73–75 unless paired with Roth conversions.',
          'Realizing large brokerage gains can stack LTCG + 3.8% NIIT in high-spending years.',
        ],
      },
      bracket_fill: {
        summary: 'Draws Pre-Tax IRA dollars up to the 12% federal bracket before tapping Brokerage and Roth.',
        pros: [
          'Uses up low 12% federal bracket room every year instead of letting it go unused.',
          'Smooths lifetime marginal tax rates and shrinks future RMD cliffs.',
        ],
        cons: [
          'Raises ordinary MAGI during pre-65 early retirement — watch the ACA 400% FPL subsidy cliff.',
          'Slightly reduces tax-deferred IRA compounding vs. Standard Sequential.',
        ],
      },
      pro_rata: {
        summary: 'Draws proportionally from Taxable Brokerage and Pre-Tax IRAs based on account balance share.',
        pros: [
          'Smooths effective tax brackets evenly across retirement and prevents late-life RMD spikes.',
          'Avoids fully depleting Taxable Brokerage too early before big unexpected expenses.',
        ],
        cons: [
          'Generates ordinary taxable income every year (less ideal if optimizing for pre-65 ACA subsidies).',
          'Slightly less tax-optimal than targeted Bracket-Fill + Roth Conversions.',
        ],
      },
      aca_aware: {
        summary: 'Prioritizes Cash → High-Basis Brokerage → Roth pre-65 to hold MAGI under 400% FPL, then switches to Bracket-Fill at 65+.',
        pros: [
          'Protects thousands of dollars in annual pre-65 ACA Marketplace Premium Tax Credits under the hard 400% FPL cliff.',
          'Automatically pivots to tax-smart Bracket-Fill once Medicare begins at age 65.',
        ],
        cons: [
          'Taps tax-free Cash/Roth earlier if brokerage basis is low, slightly reducing tax-free compounding.',
          'Requires coordinating Roth conversions with the ACA 400% FPL Cliff Guard.',
        ],
      },
    };
    const info = map[newOrder] || map.standard;
    return {
      title: `Account Drawdown Order: ${orderName}`,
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
