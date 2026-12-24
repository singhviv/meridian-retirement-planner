import { STATE_DATA } from '../data/stateData.js';
import { deepClone } from '../data/defaults.js';

export const NL_EXAMPLE_PROMPTS = [
  'Retire 3 years earlier, move to Florida, and cut spending by 10%',
  'Retire at 58, claim Social Security at 70, and fill 24% Roth bracket',
  'Downsize home at 70 for $400k and sell rental 1 at age 65',
  '30% market crash at retirement with Guyton-Klinger guardrails and 3-year LTC shock',
  'Add $35k/yr consulting income from age 60 to 65 and live to 98',
  'Move to Texas, shift to 70% equities, and add $150k one-time gift at age 68',
];

function parseDollarToken(numStr, suffix) {
  const n = parseFloat(String(numStr || '').replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  const s = String(suffix || '').toLowerCase();
  if (s === 'm') return Math.round(n * 1_000_000);
  if (s === 'k') return Math.round(n * 1_000);
  return Math.round(n);
}

function fmtShortDollar(amt) {
  const a = Math.abs(amt);
  if (a >= 1_000_000) return `$${(a / 1_000_000).toFixed(a % 1_000_000 === 0 ? 0 : 1)}M`;
  if (a >= 1_000) return `$${Math.round(a / 1_000)}k`;
  return `$${Math.round(a)}`;
}

// 100% Local Natural-Language What-If Scenario Parser across 18 financial levers
export function parseNaturalLanguageScenario(promptText, basePlan) {
  const raw = String(promptText || '').trim();
  const text = raw.toLowerCase();
  const next = deepClone(basePlan);
  const changes = [];
  const titleParts = [];

  if (!raw) return { name: 'Custom Scenario', plan: next, changes, promptText: '' };

  // 1. Retire at specific age (e.g. "retire at 58", "retire at age 62")
  const retAt = text.match(/retire(?:\s+(?:at|by))?\s+(?:age\s+)?(\d{2})\b/);
  if (retAt) {
    const age = Math.min(75, Math.max(45, parseInt(retAt[1], 10)));
    const delta = age - next.household.primary.retireAge;
    next.household.primary.retireAge = age;
    if (next.household.includeSpouse) {
      next.household.spouse.retireAge = Math.min(75, Math.max(45, next.household.spouse.retireAge + delta));
    }
    next.strategy.rothStartAge = age;
    changes.push(`Target Retirement Age → ${age}`);
    titleParts.push(`Retire @ ${age}`);
  }

  // 2. Retire X years earlier / later
  const retDelta = text.match(/retire\s+(\d+)\s+years?\s+(earlier|sooner|later)/);
  if (retDelta) {
    const n = parseInt(retDelta[1], 10);
    const dir = retDelta[2] === 'later' ? 1 : -1;
    next.household.primary.retireAge = Math.min(75, Math.max(45, next.household.primary.retireAge + dir * n));
    if (next.household.includeSpouse) {
      next.household.spouse.retireAge = Math.min(75, Math.max(45, next.household.spouse.retireAge + dir * n));
    }
    next.strategy.rothStartAge = next.household.primary.retireAge;
    changes.push(`Retire ${n} yr ${retDelta[2]} → Age ${next.household.primary.retireAge}`);
    titleParts.push(`Retire ${n}yr ${dir < 0 ? 'Earlier' : 'Later'}`);
  }

  // 3. Relocate to US State (name or 2-letter code)
  const moveMatch = text.match(/(?:move|relocate|retire)\s+(?:to|in)\s+([a-z\s]{2,24})/);
  if (moveMatch) {
    const candidate = moveMatch[1]
      .trim()
      .replace(/[,.;].*$/, '')
      .replace(/\b(in|at|with|and|or|for|to|shift|cut|add|claim|fill)\b.*$/, '')
      .trim();
    for (const [code, info] of Object.entries(STATE_DATA)) {
      if (candidate === info.name.toLowerCase() || candidate === code.toLowerCase()) {
        next.household.retirementState = code;
        changes.push(`Retirement State → ${info.name} (${(info.rate * 100).toFixed(1)}%)`);
        titleParts.push(`Move to ${code}`);
        break;
      }
    }
  } else if (/0%\s*tax\s*state|no\s*income\s*tax\s*state/.test(text)) {
    next.household.retirementState = 'FL';
    changes.push('Retirement State → Florida (0.0%)');
    titleParts.push('Move to FL');
  }

  // 4. Spending adjustments (cut/reduce/increase spending by X%, or +/- $X/yr)
  const spendPct = text.match(/(cut|reduce|lower|trim|increase|boost|raise)\s+(?:annual\s+)?(?:spending|expenses)\s+(?:by\s+)?(\d{1,2})%/);
  if (spendPct) {
    const pct = parseInt(spendPct[2], 10) / 100;
    const mult = /cut|reduce|lower|trim/.test(spendPct[1]) ? 1 - pct : 1 + pct;
    for (const b of next.expenses.buckets) {
      if (!b.syncedToPrimary) b.annual = Math.round(b.annual * mult);
    }
    const sign = mult < 1 ? '-' : '+';
    changes.push(`Annual Spending ${sign}${Math.round(pct * 100)}%`);
    titleParts.push(`Spend ${sign}${Math.round(pct * 100)}%`);
  }
  const spendDollar = text.match(/(?:spend|spending|expenses)\s+(?:\+|up\s+by|more\s+by|add)\s*\$?([\d,.]+)\s*(k|m)?/i);
  if (spendDollar) {
    const amt = parseDollarToken(spendDollar[1], spendDollar[2]);
    const travel = next.expenses.buckets.find((b) => !b.essential) || next.expenses.buckets[0];
    if (travel && amt > 0) {
      travel.annual = Math.round(travel.annual + amt);
      changes.push(`Discretionary Spending +$${amt.toLocaleString()}/yr`);
      titleParts.push(`+${fmtShortDollar(amt)}/yr Spend`);
    }
  }

  // 5. Social Security claiming age
  const ssMatch = text.match(/(?:claim\s+)?(?:social\s*security|ss)\s+(?:at\s+)?(?:age\s+)?(6[2-9]|70)\b/);
  if (ssMatch) {
    const ssAge = parseInt(ssMatch[1], 10);
    next.household.primary.ssClaimAge = ssAge;
    if (next.household.includeSpouse) next.household.spouse.ssClaimAge = ssAge;
    changes.push(`Social Security Claiming → Age ${ssAge}`);
    titleParts.push(`SS @ ${ssAge}`);
  }

  // 6. Roth Conversion policy
  if (/no\s+roth|stop\s+roth|disable\s+roth/.test(text)) {
    next.strategy.rothPolicy = 'none';
    changes.push('Roth Conversions → Off');
    titleParts.push('No Roth');
  } else if (/fill\s*24%.*irmaa|24%.*irmaa/.test(text)) {
    next.strategy.rothPolicy = 'fill24_irmaa2';
    changes.push('Roth Policy → Fill 24% (IRMAA Tier 2 Cap)');
    titleParts.push('Fill 24% IRMAA');
  } else if (/fill\s*24%|24%\s*roth/.test(text)) {
    next.strategy.rothPolicy = 'fill24_full';
    changes.push('Roth Policy → Fill 24% Roth Bracket');
    titleParts.push('Fill 24% Roth Bracket');
  } else if (/fill\s*22%.*irmaa|irmaa\s*roth|22%.*irmaa/.test(text)) {
    next.strategy.rothPolicy = 'fill22_irmaa1';
    changes.push('Roth Policy → Fill 22% (IRMAA Tier 1 Cap)');
    titleParts.push('Fill 22% IRMAA');
  } else if (/fill\s*22%|22%\s*roth/.test(text)) {
    next.strategy.rothPolicy = 'fill22_full';
    changes.push('Roth Policy → Fill 22% Full');
    titleParts.push('Fill 22% Roth');
  } else if (/fill\s*12%|12%\s*roth/.test(text)) {
    next.strategy.rothPolicy = 'fill12';
    changes.push('Roth Policy → Fill 12%');
    titleParts.push('Fill 12% Roth');
  }

  // 7. Spending Policy, Drawdown Order & 3-Bucket Downside Buffer (3 independent levers)
  if (/risk[- ]?based\s+guardrail|income\s+lab|total[- ]?risk\s+guardrail/.test(text)) {
    next.strategy.spendingPolicy = 'risk_based_guardrails';
    changes.push('Spending Policy → Risk-Based Guardrails (80% target / 95%–60% triggers)');
    titleParts.push('Risk Guardrails');
  } else if (/guardrail|guyton/.test(text)) {
    next.strategy.spendingPolicy = 'guyton_klinger';
    next.strategy.withdrawalMethod = 'guardrails';
    changes.push('Spending Policy → Guyton-Klinger Guardrails');
    titleParts.push('GK Guardrails');
  }
  if (/3[- ]?bucket|three[- ]?bucket|downturn\s+shield/.test(text)) {
    next.strategy.threeBucketShield = true;
    next.strategy.withdrawalMethod = 'three_bucket';
    changes.push('Downside Buffer → 3-Bucket Downturn Shield ON');
    titleParts.push('3-Bucket Shield');
  }
  if (/aca[- ]?aware|stay\s+under\s+400%|aca\s+cliff/.test(text)) {
    next.strategy.drawdownOrder = 'aca_aware';
    next.strategy.acaCliffGuard = true;
    changes.push('Drawdown Order → ACA-Aware Pre-65 + 400% FPL Cliff Guard');
    titleParts.push('ACA-Aware');
  } else if (/pro[- ]?rata/.test(text)) {
    next.strategy.drawdownOrder = 'pro_rata';
    changes.push('Drawdown Order → Pro-Rata Blended');
    titleParts.push('Pro-Rata');
  } else if (/bracket[- ]?fill/.test(text)) {
    next.strategy.drawdownOrder = 'bracket_fill';
    next.strategy.withdrawalMethod = 'bracket_fill';
    changes.push('Drawdown Order → Bracket-Fill Pre-Tax');
    titleParts.push('Bracket-Fill');
  }

  // 8. Target equity mix (e.g. "shift to 70% equities", "50% stocks", "80/20 portfolio")
  const mixMatch = text.match(/(\d{2})\/(\d{2})|(\d{2})%\s*(?:stocks|equities|equity)/);
  if (mixMatch) {
    const eq = Math.min(95, Math.max(20, parseInt(mixMatch[1] || mixMatch[3], 10)));
    next.portfolio.targetEquityPct = eq;
    next.portfolio.targetBondPct = Math.max(0, 95 - eq);
    next.portfolio.targetCashPct = 5;
    changes.push(`Retirement Target Mix → ${eq}% Equities / ${next.portfolio.targetBondPct}% Bonds`);
    titleParts.push(`${eq}% Eq`);
  }

  // 9. Market return shift ("1% lower returns", "-2% returns")
  const retShift = text.match(/(\d(?:\.\d)?)%\s*(lower|worse|higher|better)\s*returns?/);
  if (retShift) {
    const val = parseFloat(retShift[1]) / 100;
    const sign = /lower|worse/.test(retShift[2]) ? -1 : 1;
    next.portfolio.returnShift = sign * val;
    changes.push(`Expected Market Returns ${sign < 0 ? '-' : '+'}${(val * 100).toFixed(1)}%/yr`);
    titleParts.push(`${sign < 0 ? '-' : '+'}${(val * 100).toFixed(1)}% Ret`);
  }

  // 10. Market crash stress test (generic "30% market crash at retirement" OR named historical crashes)
  const pctCrash = text.match(/(\d{2})%\s*(?:market\s+|equity\s+|stock\s+)?crash(?:\s+at\s+(?:age\s+)?(\d{2}|retirement))?/);
  if (pctCrash) {
    const drop = Math.min(60, Math.max(10, parseInt(pctCrash[1], 10)));
    const ageTok = pctCrash[2];
    const crashAge = ageTok && /^\d{2}$/.test(ageTok)
      ? parseInt(ageTok, 10)
      : next.household.primary.retireAge;
    next.strategy.crashPctAtRetirement = drop;
    next.strategy.crashAge = crashAge;
    changes.push(`${drop}% Market Crash at Age ${crashAge}`);
    titleParts.push(`-${drop}% Crash`);
  } else if (/1966|stagflation/.test(text)) {
    next.strategy.crashOverride = '1966_stagflation';
    changes.push('Crash Replay → 1966–1981 Stagflation');
    titleParts.push('1966 Stagflation');
  } else if (/2000|lost\s*decade/.test(text)) {
    next.strategy.crashOverride = '2000_lost_decade';
    changes.push('Crash Replay → 2000–2009 Lost Decade');
    titleParts.push('2000 Lost Decade');
  } else if (/1929|depression/.test(text)) {
    next.strategy.crashOverride = '1929_depression';
    changes.push('Crash Replay → 1929 Great Depression');
    titleParts.push('1929 Crash');
  } else if (/2022|dual\s*drawdown/.test(text)) {
    next.strategy.crashOverride = '2022_dual_drawdown';
    changes.push('Crash Replay → 2022 Stock & Bond Drawdown');
    titleParts.push('2022 Drawdown');
  }

  // 11. Long-Term Care shock (e.g. "3-year LTC shock", "long-term care")
  const ltcYearsMatch = text.match(/(\d)\s*[- ]?years?\s*(?:ltc|long[- ]?term\s*care|nursing)/);
  if (ltcYearsMatch || /ltc|long[- ]?term\s*care|nursing\s*home/.test(text)) {
    const yrs = ltcYearsMatch ? Math.min(8, Math.max(1, parseInt(ltcYearsMatch[1], 10))) : 3;
    next.strategy.simulateLtcShock = true;
    next.strategy.ltcShockYears = yrs;
    changes.push(`Simulate ${yrs}-Year LTC Shock → ON`);
    titleParts.push(`${yrs}yr LTC`);
  }

  // 12. Downsize home (e.g. "downsize home at 70 for $400k")
  const downsizeMatch = text.match(/downsize(?:\s+(?:primary\s+)?home)?(?:\s+at\s+(?:age\s+)?(\d{2}))?(?:\s+(?:for|netting|proceeds(?:\s+of)?)\s+\$?([\d,.]+)\s*(k|m)?)?/);
  if (downsizeMatch) {
    next.realEstate.primary.planDownsize = true;
    if (downsizeMatch[1]) {
      next.realEstate.primary.downsizeAge = Math.min(95, Math.max(55, parseInt(downsizeMatch[1], 10)));
    }
    if (downsizeMatch[2]) {
      const proceeds = parseDollarToken(downsizeMatch[2], downsizeMatch[3]);
      if (proceeds > 0) next.realEstate.primary.downsizeNetProceeds = proceeds;
    }
    const amtLabel = fmtShortDollar(next.realEstate.primary.downsizeNetProceeds || 0);
    changes.push(`Downsize Home at Age ${next.realEstate.primary.downsizeAge} (${amtLabel} net proceeds)`);
    titleParts.push(`Downsize @ ${next.realEstate.primary.downsizeAge}`);
  }

  // 13. Sell rental property (supports "sell rental 1 at age 65", "sell rental 2 at 68", "sell rental at 65")
  const sellRental = text.match(/sell\s+rental(?:\s+#?(\d))?(?:\s+at\s+(?:age\s+)?(\d{2}))?/);
  if (sellRental && next.realEstate.rentals.length > 0) {
    const rIdx = sellRental[1]
      ? Math.min(next.realEstate.rentals.length - 1, Math.max(0, parseInt(sellRental[1], 10) - 1))
      : 0;
    const sellAge = sellRental[2] ? parseInt(sellRental[2], 10) : next.household.primary.retireAge + 5;
    next.realEstate.rentals[rIdx].sellAge = sellAge;
    changes.push(`Sell ${next.realEstate.rentals[rIdx].name} at Age ${sellAge}`);
    titleParts.push(`Sell Rental @ ${sellAge}`);
  }

  // 14. Consulting / part-time income (both "$35k/yr consulting from age 60 to 65" and "consulting $35k")
  const consultBefore = text.match(/\$?([\d,.]+)\s*(k|m)?(?:\s*\/\s*yr|\s+per\s+year|\s+a\s+year)?\s+(?:in\s+)?(?:consulting|part[- ]?time|advisory)(?:\s+income)?(?:\s+(?:from\s+)?(?:ages?\s+)?(\d{2})\s*(?:to|-|–)\s*(?:age\s+)?(\d{2}))?/i);
  const consultAfter = text.match(/(?:consulting|part[- ]?time|advisory)(?:\s+income)?\s+(?:of\s+)?\$?([\d,.]+)\s*(k|m)?(?:\s*\/\s*yr|\s+per\s+year)?(?:\s+(?:from\s+)?(?:ages?\s+)?(\d{2})\s*(?:to|-|–)\s*(?:age\s+)?(\d{2}))?/i);
  const cm = consultBefore || consultAfter;
  if (cm) {
    const amt = parseDollarToken(cm[1], cm[2]);
    if (amt > 0) {
      const startAge = cm[3] ? parseInt(cm[3], 10) : next.household.primary.retireAge;
      const endAge = cm[4] ? parseInt(cm[4], 10) : startAge + 5;
      next.otherIncome.push({
        id: `inc_nl_${Date.now()}`,
        name: 'Part-Time Consulting',
        annual: amt,
        startAge,
        endAge: Math.max(startAge, endAge),
        growthRate: 0.02,
        taxType: 'ordinary',
      });
      changes.push(`Add ${fmtShortDollar(amt)}/yr Consulting (Ages ${startAge}–${Math.max(startAge, endAge)})`);
      titleParts.push(`+${fmtShortDollar(amt)}/yr Consult`);
    }
  }

  // 15. One-time gift / expense OR windfall / inheritance (e.g. "add $150k one-time gift at age 68")
  const oneTimeGift = text.match(/(?:add\s+)?\$?([\d,.]+)\s*(k|m)?\s+(?:one[- ]?time\s+)?(gift|expense|purchase|wedding|tuition|remodel|car|donation)(?:\s+at\s+(?:age\s+)?(\d{2}))?/i);
  if (oneTimeGift) {
    const amt = parseDollarToken(oneTimeGift[1], oneTimeGift[2]);
    if (amt > 0) {
      const kind = oneTimeGift[3].charAt(0).toUpperCase() + oneTimeGift[3].slice(1);
      const evtAge = oneTimeGift[4] ? parseInt(oneTimeGift[4], 10) : next.household.primary.retireAge + 3;
      next.expenses.oneTimeEvents = next.expenses.oneTimeEvents || [];
      next.expenses.oneTimeEvents.push({
        id: `evt_nl_${Date.now()}`,
        name: `One-Time ${kind}`,
        age: evtAge,
        amount: amt,
      });
      changes.push(`Add ${fmtShortDollar(amt)} One-Time ${kind} at Age ${evtAge}`);
      titleParts.push(`${fmtShortDollar(amt)} ${kind}`);
    }
  }

  const windfallMatch = text.match(/(?:add\s+)?\$?([\d,.]+)\s*(k|m)?\s+(?:one[- ]?time\s+)?(windfall|inheritance|bonus|payout)(?:\s+at\s+(?:age\s+)?(\d{2}))?/i);
  if (windfallMatch) {
    const amt = parseDollarToken(windfallMatch[1], windfallMatch[2]);
    if (amt > 0) {
      const kind = windfallMatch[3].charAt(0).toUpperCase() + windfallMatch[3].slice(1);
      const wAge = windfallMatch[4] ? parseInt(windfallMatch[4], 10) : next.household.primary.retireAge + 2;
      next.otherIncome = next.otherIncome || [];
      next.otherIncome.push({
        id: `inc_wf_${Date.now()}`,
        name: `One-Time ${kind}`,
        annual: amt,
        startAge: wAge,
        endAge: wAge,
        growthRate: 0,
        taxType: 'taxFree',
      });
      changes.push(`Add ${fmtShortDollar(amt)} Tax-Free ${kind} at Age ${wAge}`);
      titleParts.push(`+${fmtShortDollar(amt)} ${kind}`);
    }
  }

  // 16. Inflation shock
  const infMatch = text.match(/(\d(?:\.\d)?)%\s*inflation/);
  if (infMatch) {
    const inf = Math.min(0.08, Math.max(0.015, parseFloat(infMatch[1]) / 100));
    next.expenses.inflationRate = inf;
    changes.push(`Baseline Inflation → ${(inf * 100).toFixed(1)}%/yr`);
    titleParts.push(`${(inf * 100).toFixed(1)}% CPI`);
  }

  // 17. Longevity stress
  const lonMatch = text.match(/live\s+(?:to|until)\s+(?:age\s+)?(\d{2,3})/);
  if (lonMatch) {
    const lon = Math.min(105, Math.max(75, parseInt(lonMatch[1], 10)));
    next.household.primary.longevityAge = lon;
    if (next.household.includeSpouse) next.household.spouse.longevityAge = lon;
    changes.push(`Longevity Horizon → Age ${lon}`);
    titleParts.push(`Live to ${lon}`);
  }

  // Record original prompt on the branched plan for side-by-side comparison table provenance
  next.meta = {
    ...(next.meta || {}),
    nlPrompt: raw,
  };

  const shortTitle =
    titleParts.length > 0
      ? titleParts.slice(0, 3).join(' + ').slice(0, 72)
      : changes.length > 0
      ? changes.slice(0, 2).join(' + ').slice(0, 72)
      : raw.slice(0, 56);

  return { name: shortTitle, plan: next, changes, promptText: raw };
}
