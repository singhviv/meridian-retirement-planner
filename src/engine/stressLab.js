import { runMonteCarlo } from './monteCarlo.js';
import { resolveWithdrawalConfig } from '../data/defaults.js';
import { fmtCompact } from '../ui/format.js';

export const DEFAULT_STRESS_CONFIG = {
  crashPct: 20,
  crashTiming: 'immediate', // 'immediate' (Year 0) | 'retirement' (Day 1 of retirement)
  taxIncreasePct: 20,
  ssCutPct: 20,
  longevityExtraYears: 5,
  inflationShiftPct: 1.0,
  healthcareIncreasePct: 20,
  assetReturnDropPct: 1.0,
  trials: 250,
};

export const STRESS_PRESETS = [
  {
    id: 'rc_standard',
    name: 'Balanced Risk Check',
    badge: 'Standard',
    description: '-20% market drop, +20% taxes, -20% SS, +5 yrs life, +1% CPI, +20% healthcare, -1% return.',
    config: { ...DEFAULT_STRESS_CONFIG },
  },
  {
    id: 'stagflation',
    name: '1970s / 2022 Stagflation',
    badge: 'Inflation + Crash',
    description: '-20% immediate equity drop, +2.5%/yr persistent inflation, -1.5%/yr return, +15% healthcare.',
    config: {
      crashPct: 20,
      crashTiming: 'immediate',
      taxIncreasePct: 0,
      ssCutPct: 0,
      longevityExtraYears: 0,
      inflationShiftPct: 2.5,
      healthcareIncreasePct: 15,
      assetReturnDropPct: 1.5,
      trials: 250,
    },
  },
  {
    id: 'policy_shock',
    name: 'Tax Hike + SS Shortfall',
    badge: 'Legislative',
    description: '+25% higher income taxes & -23% Social Security benefit cut (SSA trust fund exhaustion scenario).',
    config: {
      crashPct: 0,
      crashTiming: 'immediate',
      taxIncreasePct: 25,
      ssCutPct: 23,
      longevityExtraYears: 3,
      inflationShiftPct: 0.5,
      healthcareIncreasePct: 15,
      assetReturnDropPct: 0,
      trials: 250,
    },
  },
  {
    id: 'longevity_care',
    name: 'Super-Centenarian + Care',
    badge: 'Longevity + Health',
    description: '+8 yrs longer horizon, +35% higher medical & LTC costs, +1% inflation, -1% asset return.',
    config: {
      crashPct: 10,
      crashTiming: 'retirement',
      taxIncreasePct: 10,
      ssCutPct: 10,
      longevityExtraYears: 8,
      inflationShiftPct: 1.0,
      healthcareIncreasePct: 35,
      assetReturnDropPct: 1.0,
      trials: 250,
    },
  },
  {
    id: 'severe_sequence',
    name: 'Severe Early Bear',
    badge: 'Sequence Risk',
    description: '-35% market crash on day 1 of retirement, -1.5%/yr lower return, +1.5% inflation.',
    config: {
      crashPct: 35,
      crashTiming: 'retirement',
      taxIncreasePct: 10,
      ssCutPct: 15,
      longevityExtraYears: 5,
      inflationShiftPct: 1.5,
      healthcareIncreasePct: 20,
      assetReturnDropPct: 1.5,
      trials: 250,
    },
  },
];

export function normalizeStressConfig(raw = {}) {
  const c = { ...DEFAULT_STRESS_CONFIG, ...(raw || {}) };
  return {
    crashPct: Math.max(0, Math.min(60, Math.round(Number(c.crashPct) || 0))),
    crashTiming: c.crashTiming === 'retirement' ? 'retirement' : 'immediate',
    taxIncreasePct: Math.max(0, Math.min(60, Math.round(Number(c.taxIncreasePct) || 0))),
    ssCutPct: Math.max(0, Math.min(60, Math.round(Number(c.ssCutPct) || 0))),
    longevityExtraYears: Math.max(0, Math.min(12, Math.round(Number(c.longevityExtraYears) || 0))),
    inflationShiftPct: Math.max(0, Math.min(5, Math.round((Number(c.inflationShiftPct) || 0) * 10) / 10)),
    healthcareIncreasePct: Math.max(0, Math.min(80, Math.round(Number(c.healthcareIncreasePct) || 0))),
    assetReturnDropPct: Math.max(0, Math.min(5, Math.round((Number(c.assetReturnDropPct) || 0) * 10) / 10)),
    trials: Math.max(80, Math.min(1000, Math.round(Number(c.trials) || 250))),
  };
}

function summarizeMcBar(id, label, shortLabel, detail, color, mc, base, extra = {}) {
  const sum = mc.base?.summary || {};
  const inflEnd = sum.finalInflFactor || 1;
  const deltaSuccess = Math.round((mc.successRate - base.successRate) * 10) / 10;
  return {
    id,
    label,
    shortLabel,
    detail,
    color,
    successRate: mc.successRate,
    successCi95: mc.successCi95,
    deltaSuccess,
    medianEndingReal: mc.medianEndingReal,
    deltaMedianReal: mc.medianEndingReal - base.medianEndingReal,
    p10EndingReal: mc.p10EndingReal,
    deltaP10Real: mc.p10EndingReal - base.p10EndingReal,
    lifetimeTaxReal: sum.lifetimeTaxPlusIrmaaReal || 0,
    deltaTaxReal: (sum.lifetimeTaxPlusIrmaaReal || 0) - (base.base?.summary?.lifetimeTaxPlusIrmaaReal || 0),
    inflEnd,
    ...extra,
  };
}

// Runs 9 synchronized Monte Carlo evaluations (using identical RNG seed for apples-to-apples delta):
//   1. Baseline
//   2–8. Each of the 7 individual stress levers independently
//   9. Combined Compound Shock (all active levers simultaneously)
export function runStressSuite(plan, rawConfig = {}, options = {}) {
  const cfg = normalizeStressConfig(rawConfig);
  const trials = Math.max(40, Math.min(1000, Number(options.trials) || cfg.trials || 250));
  const seed = options.seed || 20260415;

  const baseMc =
    options.baseMc && options.baseMc.trials === trials
      ? options.baseMc
      : runMonteCarlo(plan, { trials, seed });

  const defs = [
    {
      id: 'market_drop',
      label: cfg.crashTiming === 'retirement' ? 'Retire Crash' : 'Market Drop',
      shortLabel: cfg.crashTiming === 'retirement' ? ['Retire', 'crash'] : ['Market drop', 'immediately'],
      detail: `-${cfg.crashPct}% equity drop ${cfg.crashTiming === 'retirement' ? 'at retirement' : 'in Year 0'}`,
      color: '#2563eb',
      active: cfg.crashPct > 0,
      opts: { crashShockPct: cfg.crashPct, crashShockTiming: cfg.crashTiming },
    },
    {
      id: 'taxes',
      label: 'Higher Taxes',
      shortLabel: ['Taxes', `+${cfg.taxIncreasePct}%`],
      detail: `Income taxes +${cfg.taxIncreasePct}% every year`,
      color: '#0891b2',
      active: cfg.taxIncreasePct > 0,
      opts: { taxIncreasePct: cfg.taxIncreasePct },
    },
    {
      id: 'social_security',
      label: 'Social Security Cut',
      shortLabel: ['Social', 'security'],
      detail: `SS benefits reduced -${cfg.ssCutPct}%`,
      color: '#16a34a',
      active: cfg.ssCutPct > 0,
      opts: { ssCutOverridePct: cfg.ssCutPct },
    },
    {
      id: 'longevity',
      label: 'Longer Life',
      shortLabel: ['Longevity', `+${cfg.longevityExtraYears}y`],
      detail: `Primary & spouse live +${cfg.longevityExtraYears} yrs longer`,
      color: '#0d9488',
      active: cfg.longevityExtraYears > 0,
      opts: { longevityExtraYears: cfg.longevityExtraYears },
    },
    {
      id: 'inflation',
      label: 'Higher Inflation',
      shortLabel: ['Inflation', `+${cfg.inflationShiftPct}%`],
      detail: `CPI inflation +${cfg.inflationShiftPct.toFixed(1)}%/yr higher`,
      color: '#d97706',
      active: cfg.inflationShiftPct > 0,
      opts: { inflationShift: cfg.inflationShiftPct / 100 },
    },
    {
      id: 'healthcare',
      label: 'Healthcare Shock',
      shortLabel: ['Health', 'care'],
      detail: `Medical, ACA, Medicare & LTC +${cfg.healthcareIncreasePct}%`,
      color: '#dc2626',
      active: cfg.healthcareIncreasePct > 0,
      opts: { healthcareIncreasePct: cfg.healthcareIncreasePct },
    },
    {
      id: 'asset_return',
      label: 'Lower Returns',
      shortLabel: ['Asset', 'return'],
      detail: `All asset returns -${cfg.assetReturnDropPct.toFixed(1)}%/yr lower`,
      color: '#9333ea',
      active: cfg.assetReturnDropPct > 0,
      opts: { assetReturnShift: -(cfg.assetReturnDropPct / 100) },
    },
  ];

  const bars = [
    summarizeMcBar('baseline', 'Baseline', ['Baseline'], 'Current plan assumptions', '#4f46e5', baseMc, baseMc, {
      isBaseline: true,
    }),
  ];

  const combinedOpts = {};
  for (const d of defs) {
    const mc = d.active ? runMonteCarlo(plan, { ...d.opts, trials, seed }) : baseMc;
    bars.push(summarizeMcBar(d.id, d.label, d.shortLabel, d.detail, d.color, mc, baseMc));
    if (d.active) Object.assign(combinedOpts, d.opts);
  }

  const activeCount = defs.filter((d) => d.active).length;
  const combinedMc = activeCount > 0 ? runMonteCarlo(plan, { ...combinedOpts, trials, seed }) : baseMc;
  bars.push(
    summarizeMcBar(
      'combined',
      'Combined Compound',
      ['Combined', 'all risks'],
      activeCount > 0 ? `All ${activeCount} active shocks combined` : 'No shocks enabled',
      '#b91c1c',
      combinedMc,
      baseMc,
      { isCombined: true }
    )
  );

  const singleBars = bars.filter((b) => !b.isBaseline && !b.isCombined);
  const topRisks = [...singleBars].sort(
    (a, b) => a.deltaSuccess - b.deltaSuccess || a.deltaP10Real - b.deltaP10Real
  );

  return {
    config: cfg,
    trials,
    bars,
    topRisks,
    biggestRisk: topRisks[0] || bars[0],
    baseline: bars[0],
    combined: bars[bars.length - 1],
  };
}

export function buildStressActionItems(plan, suite) {
  if (!suite?.bars?.length) return [];
  const wdCfg = resolveWithdrawalConfig(plan);
  const items = [];
  const risks = suite.topRisks || [];
  const dropFor = (id) => risks.find((r) => r.id === id) || { deltaSuccess: 0, deltaP10Real: 0, detail: '' };

  const mkt = dropFor('market_drop');
  if (mkt.deltaSuccess < 0 || !wdCfg.threeBucketShield || wdCfg.spendingPolicy === 'fixed') {
    if (wdCfg.spendingPolicy === 'fixed') {
      items.push({
        id: 'enable_rbg',
        severity: mkt.deltaSuccess <= -4 ? 'high' : 'med',
        title: 'Switch Spending Policy to Risk-Based Guardrails',
        impact: `Your current plan uses Fixed inflation-adjusted withdrawals. Risk-Based Guardrails trims discretionary draws automatically during bear markets (${mkt.deltaSuccess.toFixed(1)} pts market shock impact).`,
        actionLabel: 'Apply Risk-Based Guardrails',
        applyType: 'enable_rbg',
        view: 'withdrawals',
      });
    }
    if (!wdCfg.threeBucketShield) {
      items.push({
        id: 'enable_3bucket',
        severity: 'med',
        title: 'Activate 3-Bucket Cash Shield (2-Yr Bear Buffer)',
        impact: `Prevents selling equities at a loss when stocks drop (${fmtCompact(Math.abs(mkt.deltaP10Real))} P10 impact under market crash).`,
        actionLabel: 'Enable 3-Bucket Shield',
        applyType: 'enable_3bucket',
        view: 'withdrawals',
      });
    }
  }

  const taxRisk = dropFor('taxes');
  if (taxRisk.deltaSuccess <= -1 || taxRisk.deltaP10Real < -50000) {
    items.push({
      id: 'roth_hedge',
      severity: taxRisk.deltaSuccess <= -4 ? 'high' : 'med',
      title: 'Hedge Higher Future Tax Rates with Roth Conversions',
      impact: `A +${suite.config.taxIncreasePct}% tax hike lowers P10 floor by ${fmtCompact(Math.abs(taxRisk.deltaP10Real))}. Pre-paying at today's known brackets shields future RMDs and survivor years.`,
      actionLabel: 'Open Roth & Tax Map',
      applyType: 'nav',
      view: 'roth',
    });
  }

  const ssRisk = dropFor('social_security');
  const lonRisk = dropFor('longevity');
  if (ssRisk.deltaSuccess <= -1 || lonRisk.deltaSuccess <= -1) {
    items.push({
      id: 'ss_delay',
      severity: ssRisk.deltaSuccess <= -4 || lonRisk.deltaSuccess <= -4 ? 'high' : 'med',
      title: 'Optimize Social Security Delay & Longevity Insurance',
      impact: `SS cut (${ssRisk.deltaSuccess.toFixed(1)} pts) and +${suite.config.longevityExtraYears} yr longevity (${lonRisk.deltaSuccess.toFixed(1)} pts) test your guaranteed inflation-adjusted floor.`,
      actionLabel: 'Open 9×9 SS Claiming Heatmap',
      applyType: 'nav',
      view: 'withdrawals',
    });
  }

  const hcRisk = dropFor('healthcare');
  if (hcRisk.deltaSuccess <= -1 || hcRisk.deltaP10Real < -50000) {
    items.push({
      id: 'hc_review',
      severity: hcRisk.deltaSuccess <= -4 ? 'high' : 'med',
      title: 'Audit ACA Subsidy Cliff & Late-Life LTC Funding',
      impact: `A +${suite.config.healthcareIncreasePct}% healthcare jump shifts P10 ending wealth by ${fmtCompact(Math.abs(hcRisk.deltaP10Real))}. Check ACA 400% FPL cliff exposure and self-fund vs LTC coverage.`,
      actionLabel: 'Open Medicare & LTC',
      applyType: 'nav',
      view: 'medicare',
    });
  }

  const infRisk = dropFor('inflation');
  const retRisk = dropFor('asset_return');
  if (infRisk.deltaSuccess <= -3 || retRisk.deltaSuccess <= -3) {
    items.push({
      id: 'clone_stagflation',
      severity: 'high',
      title: 'Save Combined Stress Case to Scenarios for Side-by-Side Mitigation',
      impact: `Inflation (${infRisk.deltaSuccess.toFixed(1)} pts) and lower returns (${retRisk.deltaSuccess.toFixed(1)} pts) are your major long-term drags. Clone a stressed scenario to test retiring +1–2 yrs later or trimming discretionary spend.`,
      actionLabel: 'Clone Stressed Plan to Scenarios',
      applyType: 'clone_stressed',
      view: 'scenarios',
    });
  }

  if (!items.length) {
    items.push({
      id: 'strong_plan',
      severity: 'low',
      title: 'Plan Shows Strong Resilience Across Single-Factor Shocks',
      impact: `Combined compound shock retains ${suite.combined.successRate}% success (${suite.combined.deltaSuccess >= 0 ? '+' : ''}${suite.combined.deltaSuccess.toFixed(1)} pts vs baseline). Use Scenarios to test bolder lifestyle or legacy goals.`,
      actionLabel: 'Explore Scenarios',
      applyType: 'nav',
      view: 'scenarios',
    });
  }

  return items;
}
