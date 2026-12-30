import { BASE_YEAR } from './taxTables2026.js';

export const CURRENT_SCHEMA_VERSION = 265;

export const CUSTOM_BUCKET_PRESETS = [
  {
    id: 'preset_529',
    label: '+ 529 Plan',
    name: '529 College Savings',
    taxType: 'roth',
    balance: 95000,
    annualContrib: 6000,
    costBasisPct: 100,
    spendable: false,
    owner: 'Joint',
  },
  {
    id: 'preset_rsu',
    label: '+ RSUs / Stock',
    name: 'Company Stock / RSUs / ESPP',
    taxType: 'brokerage',
    balance: 180000,
    annualContrib: 25000,
    costBasisPct: 75,
    spendable: true,
    owner: 'Primary',
  },
  {
    id: 'preset_nqdc',
    label: '+ Deferred Comp',
    name: 'Deferred Comp / 457(b)',
    taxType: 'preTax',
    balance: 120000,
    annualContrib: 15000,
    costBasisPct: 0,
    spendable: true,
    owner: 'Primary',
  },
  {
    id: 'preset_alt',
    label: '+ Crypto / Gold',
    name: 'Crypto / Gold / Private Equity',
    taxType: 'brokerage',
    balance: 60000,
    annualContrib: 0,
    costBasisPct: 50,
    spendable: true,
    owner: 'Joint',
  },
  {
    id: 'preset_ibonds',
    label: '+ I-Bonds / CDs',
    name: 'I-Bonds / T-Bills / CD Ladder',
    taxType: 'cash',
    balance: 50000,
    annualContrib: 0,
    costBasisPct: 100,
    spendable: true,
    owner: 'Joint',
  },
];

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function createDemoPlan() {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    household: {
      state: 'CA',
      retirementState: 'CA',
      filingStatus: 'mfj',
      heirMarginalRate: 0.32,
      includeSpouse: true,
      longevityMode: 'fixed', // 'fixed' (plan to longevity ages) | 'stochastic' (Gompertz mortality in Monte Carlo)
      primary: {
        name: 'Alex',
        dob: '1977-04-15',
        retireAge: 60,
        longevityAge: 92,
        salary: 225000,
        salaryGrowth: 0.03,
        ssFraMonthly: 3650,
        ssClaimAge: 70,
        contribPreTax: 24500,
        employerMatch: 10000,
        contribRoth: 7500,
        contribBrokerage: 18000,
        contribHsa: 4300,
        ruleOf55: false, // separated from employer in/after the year of turning 55 → penalty-free 401(k) access
        sepp72tAnnual: 0, // 72(t) substantially-equal periodic payment from IRA (0 = none)
      },
      spouse: {
        name: 'Maya',
        dob: '1979-09-22',
        retireAge: 58,
        longevityAge: 95,
        salary: 165000,
        salaryGrowth: 0.03,
        ssFraMonthly: 3150,
        ssClaimAge: 67,
        contribPreTax: 24500,
        employerMatch: 7500,
        contribRoth: 7500,
        contribBrokerage: 12000,
        contribHsa: 4250,
        ruleOf55: false,
        sepp72tAnnual: 0,
      },
      dependents: [
        { id: 'dep_1', name: 'Leo', age: 16, annualCost: 14000, supportUntilAge: 22 },
        { id: 'dep_2', name: 'Nora', age: 13, annualCost: 12000, supportUntilAge: 22 },
      ],
    },
    expenses: {
      curve: 'smile', // 'smile' | 'flat' | 'custom'
      inflationRate: 0.026,
      healthcareInflation: 0.052,
      propertyTaxInflation: null, // optional separate property-tax inflation (e.g. 0.02 CA Prop-13 cap)
      goGoPct: 105,
      slowGoPct: 88,
      noGoPct: 78,
      buckets: [
        { id: 'exp_housing', name: 'Housing, Property Tax & Maint.', annual: 32000, essential: true, syncedToPrimary: true },
        { id: 'exp_living', name: 'Food, Utilities & Everyday Living', annual: 26000, essential: true },
        { id: 'exp_health', name: 'Healthcare, Dental & Out-of-Pocket', annual: 8500, essential: true },
        { id: 'exp_transport', name: 'Vehicles, Insurance & Transport', annual: 11500, essential: true },
        { id: 'exp_travel', name: 'Travel, Dining & Hobbies', annual: 22000, essential: false },
        { id: 'exp_family', name: 'Family, Gifts & Charity', annual: 14000, essential: false },
      ],
      oneTimeEvents: [
        { id: 'evt_1', name: 'College Tuition Support', age: 51, amount: 90000, years: 4 },
        { id: 'evt_2', name: 'Kitchen & Roof Refresh', age: 62, amount: 55000, years: 1 },
      ],
    },
    otherIncome: [
      {
        id: 'inc_1',
        name: 'Advisory / Consulting Retainer',
        annual: 18500,
        startAge: 60,
        endAge: 66,
        growthRate: 0.02,
        taxType: 'ordinary', // 'ordinary' | 'ltcg' | 'taxFree'
      },
    ],
    accounts: {
      snapshotDate: new Date().toISOString().slice(0, 10),
      preTax: 1280000,
      roth: 310000,
      brokerage: 640000,
      brokerageBasisPct: 60,
      cash: 145000,
      hsa: 82000,
      hsaShoeboxReceipts: 0, // unreimbursed medical receipts saved ("shoebox") for tax- & MAGI-free pre-65 HSA pulls
      hsaReceiptFolderUrl: '', // optional Google Drive folder URL holding saved medical receipts
      hsaReceiptFolderOwner: '', // admin/owner responsible for the Drive receipt folder
      owners: {
        preTax: 'Primary',
        roth: 'Joint',
        brokerage: 'Joint',
        cash: 'Joint',
        hsa: 'Primary',
      },
      customBuckets: [],
      rothBasisPct: 40, // share of Roth balance that is contributions (withdrawable any time, tax/penalty-free)
      jointSplitPrimaryPct: 50, // how 'Joint'-owned IRA/Roth balances are attributed for per-owner RMDs & 59½ rules
    },
    portfolio: {
      currentEquityPct: 75,
      currentBondPct: 20,
      currentCashPct: 5,
      targetEquityPct: 60,
      targetBondPct: 35,
      targetCashPct: 5,
      maintainUntilAge: 80,
      postTargetEquityPct: 45,
      reverseGlideOnFloor: false,
      reverseGlideFloorPct: 60,
      reverseGlideEquityPct: 75,
      holdings: [],
      useBondTent: true,
      bondTentYears: 5,
      bondTentExtraBondsPct: 15,
      preRetireGlide5Yr: false, // gradually glide from current mix to target mix over the final 5 working years
      rebalanceMode: 'fixed_mix', // 'fixed_mix' | 'shortfall_guardrails' (Bucket-1 5-8 yr opportunistic rebalancing)
      shortfallLowerYrs: 5,
      shortfallUpperYrs: 8,
      shortfallRefillYrs: 7,
      shortfallTrimYrs: 6,
      returnShift: 0, // +/- annual nominal return shift for what-if testing
      projectionBasis: 'median', // 'median' (geometric, 50th-percentile path) | 'average' (arithmetic, optimistic)
      assetLocation: 'uniform', // 'uniform' (same mix everywhere) | 'tax_efficient' (bonds in IRA, stocks in Roth/taxable)
      dividendYield: 1.6, // % qualified dividends thrown off by taxable equities (taxed yearly)
      bondYield: 4.0, // % interest thrown off by taxable bonds (taxed yearly as ordinary income)
      mcReturnModel: 'normal', // 'normal' | 'fat_tail' | 'bootstrap'
      mcTrials: 500,
    },
    realEstate: {
      primary: {
        address: '',
        zillowUrl: '',
        zestimateDate: '2026-12-01',
        yearPurchased: 2015,
        purchasePrice: 720000,
        marketValue: 1150000,
        appreciationRate: 0.032,
        mortgageBalance: 240000,
        mortgageRate: 3.75,
        mortgagePayoffYear: 2033,
        syncToHousingBucket: true,
        expenseBreakdown: {
          mortgagePI: 28800,
          propertyTax: 14000,
          insurance: 3200,
          hoa: 1800,
          repairs: 8000,
          management: 0,
          utilities: 5000,
        },
        planDownsize: false,
        downsizeAge: 72,
        downsizeNetProceeds: 350000,
        ltcBackstop: true,
      },
      rentals: [
        {
          id: 'rent_1',
          name: 'Austin Duplex',
          address: '412 East 38th St, Austin, TX 78705',
          zillowUrl: '',
          zestimateDate: '2026-12-01',
          yearPurchased: 2019,
          purchasePrice: 440000,
          marketValue: 560000,
          appreciationRate: 0.035,
          mortgageBalance: 240000,
          mortgageRate: 4.125,
          mortgagePayoffYear: 2039,
          grossMonthlyRent: 3450,
          rentGrowthRate: 0,
          sellAge: 0,
          expenseBreakdown: {
            mortgagePI: 16200,
            propertyTax: 7800,
            insurance: 2400,
            hoa: 600,
            repairs: 4200,
            management: 3300,
            utilities: 1100,
          },
        },
      ],
    },
    strategy: {
      rothPolicy: 'fill22_irmaa1', // 'none' | 'fill12' | 'fill22_irmaa1' | 'fill22_full' | 'fill24_irmaa2' | 'fill24_full'
      rothStartAge: 60,
      rothEndAge: 74,
      rothTaxSource: 'brokerage', // 'brokerage' | 'ira'
      targetPreTaxAt75: 200000, // target 401k/IRA balance by age 75 to prevent RMD & widow tax spikes
      preservePreTaxFloor: true, // keep at least target floor in Pre-Tax to soak up 0% Standard/Senior deductions, QCDs & LTC offsets
      irmaaBuffer: 4000,
      acaCliffGuard: false, // cap pre-65 Roth conversions below 400% FPL
      acaBuffer: 2000,
      qcdAnnual: 10000,
      qcdStartAge: 71,
      // Decoupled 3-layer withdrawal architecture:
      drawdownOrder: 'standard', // 'standard' | 'bracket_fill' | 'pro_rata' | 'aca_aware'
      threeBucketShield: true, // independent 2-year Cash downturn buffer (allocation/liquidity policy)
      spendingPolicy: 'fixed', // 'fixed' | 'guyton_klinger' | 'risk_based_guardrails'
      riskGuardrails: {
        targetSuccess: 80,
        upperSuccess: 95,
        lowerSuccess: 60,
        maxAnnualChangePct: 10,
        floorAtEssential: true,
      },
      // Legacy compatibility mirror (kept synced on write/migration)
      withdrawalMethod: 'three_bucket',
      medicareBridge: 'aca_bronze_hsa', // 'aca_silver' | 'aca_bronze_hsa' | 'cobra' | 'spouse_plan'
      ltcStrategy: 'self_insure', // 'self_insure' | 'hybrid' | 'traditional' | 'medicaid_trust'
      simulateLtcShock: false,
      ltcShockAge: 84,
      ltcShockYears: 3,
      ltcLivingOffsetPct: 35,
      crashOverride: null, // optional crash id for NL scenarios
      ssHaircutPct: 0, // Social Security trust-fund shortfall haircut (e.g. 23 = 23% cut)
      ssHaircutYear: 2034,
      ssColaMode: 'cpi', // 'cpi' (match CPI inflation, statutory SSA COLA) | 'custom'
      ssColaRate: 0.026, // custom annual SS COLA when ssColaMode === 'custom'
      helocAcaBridge: false, // use temporary HELOC liquidity to avoid breaching ACA 400% FPL cliff pre-65
      helocRate: 0.075, // annual HELOC interest rate
      acaBenchmark40Monthly: 625, // benchmark silver premium for a 40-year-old in your rating area ($/mo)
      ltcgHarvest: false, // harvest gains in the 0% LTCG bracket each year (resets basis tax-free)
      taxLawScenario: 'current', // 'current' (OBBBA permanent) | 'higher_rates' (brackets +3pts from 2030)
      taxYearMode: 'auto', // 'auto' (detected calendar year) | '2026' | '2027' | ...
    },
    annuities: [], // SPIA / pension / TIPS-ladder income floors: { id, name, type, owner, annual, startAge, cola, survivorPct, purchasePrice, taxablePct }
    customReminders: [
      {
        id: 'rem_1',
        title: 'Annual Roth Conversion Headroom Review',
        date: `${BASE_YEAR}-11-15`,
        category: 'tax',
        notes: 'Check YTD income, realized gains, and IRMAA Tier 1 headroom before Dec 31 conversion deadline.',
      },
    ],
  };
}

export function createBlankPlan() {
  const base = createDemoPlan();
  base.household.primary.name = 'Primary';
  base.household.primary.salary = 150000;
  base.household.primary.ssFraMonthly = 3000;
  base.household.primary.contribPreTax = 20000;
  base.household.primary.employerMatch = 6000;
  base.household.primary.contribRoth = 7000;
  base.household.primary.contribBrokerage = 10000;
  base.household.primary.contribHsa = 4000;

  base.household.spouse.name = 'Spouse';
  base.household.spouse.salary = 100000;
  base.household.spouse.ssFraMonthly = 2400;
  base.household.spouse.contribPreTax = 15000;
  base.household.spouse.employerMatch = 4000;
  base.household.spouse.contribRoth = 7000;
  base.household.spouse.contribBrokerage = 5000;
  base.household.spouse.contribHsa = 0;
  base.household.dependents = [];

  base.accounts.preTax = 500000;
  base.accounts.roth = 100000;
  base.accounts.brokerage = 150000;
  base.accounts.cash = 50000;
  base.accounts.hsa = 25000;
  base.accounts.customBuckets = [];

  base.expenses.buckets = [
    { id: 'exp_housing', name: 'Housing (Tax, Ins, HOA, Maint, Util)', annual: 20000, essential: true, syncedToPrimary: true },
    { id: 'exp_living', name: 'Food & Everyday Living', annual: 20000, essential: true },
    { id: 'exp_health', name: 'Healthcare & Dental', annual: 6000, essential: true },
    { id: 'exp_travel', name: 'Travel & Discretionary', annual: 14000, essential: false },
  ];
  base.expenses.oneTimeEvents = [];
  base.otherIncome = [];

  base.realEstate.primary.marketValue = 600000;
  base.realEstate.primary.purchasePrice = 420000;
  base.realEstate.primary.mortgageBalance = 180000;
  base.realEstate.primary.expenseBreakdown = {
    mortgagePI: 19200,
    propertyTax: 7200,
    insurance: 2200,
    hoa: 600,
    repairs: 5000,
    management: 0,
    utilities: 5000,
  };
  base.realEstate.rentals = [];
  base.customReminders = [];
  return base;
}

export function getOperatingExpenseTotal(breakdown) {
  if (!breakdown) return 0;
  return (
    (Number(breakdown.propertyTax) || 0) +
    (Number(breakdown.insurance) || 0) +
    (Number(breakdown.hoa) || 0) +
    (Number(breakdown.repairs) || 0) +
    (Number(breakdown.management) || 0) +
    (Number(breakdown.utilities) || 0)
  );
}

export function getRentalNetCashFlow(rental, year = BASE_YEAR) {
  const grossAnnual = (Number(rental.grossMonthlyRent) || 0) * 12;
  const opex = getOperatingExpenseTotal(rental.expenseBreakdown);
  const payoffYear = Number(rental.mortgagePayoffYear) || 0;
  const mortgagePI =
    (Number(rental.mortgageBalance) > 0 && payoffYear >= year)
      ? (Number(rental.expenseBreakdown?.mortgagePI) || 0)
      : 0;
  return {
    grossAnnual,
    opex,
    mortgagePI,
    netNow: grossAnnual - opex - mortgagePI,
    netPostPayoff: grossAnnual - opex,
  };
}

export function reconcileBreakdownToTotal(breakdown, targetTotal) {
  const b = {
    mortgagePI: Number(breakdown?.mortgagePI) || 0,
    propertyTax: Number(breakdown?.propertyTax) || 0,
    insurance: Number(breakdown?.insurance) || 0,
    hoa: Number(breakdown?.hoa) || 0,
    repairs: Number(breakdown?.repairs) || 0,
    management: Number(breakdown?.management) || 0,
    utilities: Number(breakdown?.utilities) || 0,
  };
  const currentOpex = getOperatingExpenseTotal(b);
  const diff = Math.round((Number(targetTotal) || 0) - currentOpex);
  if (diff !== 0) {
    b.utilities = Math.max(0, b.utilities + diff);
  }
  return b;
}

export function getBucketOwnerOptions(plan) {
  const pName = plan?.household?.primary?.name || 'Primary';
  const opts = [
    { value: 'Primary', label: pName },
  ];
  if (plan?.household?.includeSpouse) {
    const sName = plan?.household?.spouse?.name || 'Spouse';
    opts.push({ value: 'Spouse', label: sName });
    opts.push({ value: 'Joint', label: `Joint (${pName} & ${sName})` });
  } else {
    opts.push({ value: 'Joint', label: 'Joint / Trust' });
  }
  for (const dep of plan?.household?.dependents || []) {
    if (dep.name) {
      opts.push({ value: `Dep:${dep.id}`, label: `${dep.name} (Dependent)` });
    }
  }
  return opts;
}

// Aggregates core 5 buckets + spendable custom buckets for engine math, plus earmarked buckets separately
export function getEffectiveAccounts(plan) {
  const a = plan.accounts || {};
  const result = {
    preTax: Number(a.preTax) || 0,
    roth: Number(a.roth) || 0,
    brokerage: Number(a.brokerage) || 0,
    brokerageBasis: (Number(a.brokerage) || 0) * ((Number(a.brokerageBasisPct) || 60) / 100),
    cash: Number(a.cash) || 0,
    hsa: Number(a.hsa) || 0,
    earmarked: 0,
    extraContrib: { preTax: 0, roth: 0, brokerage: 0, cash: 0, hsa: 0, earmarked: 0 },
    byOwner: {},
  };

  const addOwner = (ownerKey, amount) => {
    const key = ownerKey || 'Joint';
    result.byOwner[key] = (result.byOwner[key] || 0) + (Number(amount) || 0);
  };

  const owners = a.owners || {};
  addOwner(owners.preTax || 'Primary', result.preTax);
  addOwner(owners.roth || 'Joint', result.roth);
  addOwner(owners.brokerage || 'Joint', result.brokerage);
  addOwner(owners.cash || 'Joint', result.cash);
  addOwner(owners.hsa || 'Primary', result.hsa);

  for (const cb of a.customBuckets || []) {
    const bal = Math.max(0, Number(cb.balance) || 0);
    const contrib = Math.max(0, Number(cb.annualContrib) || 0);
    addOwner(cb.owner || 'Joint', bal);

    if (cb.spendable === false) {
      result.earmarked += bal;
      result.extraContrib.earmarked += contrib;
    } else {
      const t = cb.taxType || 'brokerage';
      if (t === 'preTax') {
        result.preTax += bal;
        result.extraContrib.preTax += contrib;
      } else if (t === 'roth') {
        result.roth += bal;
        result.extraContrib.roth += contrib;
      } else if (t === 'cash') {
        result.cash += bal;
        result.extraContrib.cash += contrib;
      } else if (t === 'hsa') {
        result.hsa += bal;
        result.extraContrib.hsa += contrib;
      } else {
        result.brokerage += bal;
        result.brokerageBasis += bal * ((Number(cb.costBasisPct) || 70) / 100);
        result.extraContrib.brokerage += contrib;
      }
    }
  }

  result.spendableTotal = result.preTax + result.roth + result.brokerage + result.cash + result.hsa;
  result.totalInvestable = result.spendableTotal + result.earmarked;
  result.brokerageBasisRatio = result.brokerage > 0 ? Math.min(1, Math.max(0, result.brokerageBasis / result.brokerage)) : 0.6;
  return result;
}

export function buildZillowUrl(address, directUrl) {
  if (directUrl && /^https?:\/\//i.test(directUrl.trim())) {
    return directUrl.trim();
  }
  const clean = String(address || '').trim();
  if (!clean) return 'https://www.zillow.com/how-much-is-my-home-worth/';
  const slug = clean.replace(/[^a-zA-Z0-9\s-]/g, '').trim().replace(/\s+/g, '-');
  return `https://www.zillow.com/homes/${encodeURIComponent(slug)}_rb/`;
}

export function migratePlanSchema(raw) {
  const fallback = createDemoPlan();
  if (!raw || typeof raw !== 'object') return fallback;
  const plan = deepClone(raw);

  plan.schemaVersion = CURRENT_SCHEMA_VERSION;
  plan.household = { ...fallback.household, ...(plan.household || {}) };
  plan.household.primary = { ...fallback.household.primary, ...(plan.household.primary || {}) };
  plan.household.spouse = { ...fallback.household.spouse, ...(plan.household.spouse || {}) };
  plan.household.dependents = Array.isArray(plan.household.dependents) ? plan.household.dependents : [];

  plan.expenses = { ...fallback.expenses, ...(plan.expenses || {}) };
  plan.expenses.goGoPct = Number.isFinite(Number(plan.expenses.goGoPct)) ? Number(plan.expenses.goGoPct) : 105;
  plan.expenses.slowGoPct = Number.isFinite(Number(plan.expenses.slowGoPct)) ? Number(plan.expenses.slowGoPct) : 88;
  plan.expenses.noGoPct = Number.isFinite(Number(plan.expenses.noGoPct)) ? Number(plan.expenses.noGoPct) : 78;
  plan.expenses.buckets = Array.isArray(plan.expenses.buckets) ? plan.expenses.buckets : fallback.expenses.buckets;
  plan.expenses.oneTimeEvents = Array.isArray(plan.expenses.oneTimeEvents)
    ? plan.expenses.oneTimeEvents.map((ev, idx) => ({
        id: ev.id || `evt_${idx + 1}`,
        name: ev.name || 'Planned Milestone',
        age: Number(ev.age) || 65,
        amount: Number(ev.amount) || 0,
        years: Math.max(1, Math.round(Number(ev.years) || 1)),
      }))
    : [];

  plan.otherIncome = Array.isArray(plan.otherIncome) ? plan.otherIncome : [];
  plan.annuities = Array.isArray(plan.annuities) ? plan.annuities : [];

  plan.accounts = { ...fallback.accounts, ...(plan.accounts || {}) };
  plan.accounts.snapshotDate =
    typeof raw.accounts?.snapshotDate === 'string'
      ? raw.accounts.snapshotDate
      : fallback.accounts.snapshotDate;
  plan.accounts.owners = { ...fallback.accounts.owners, ...(plan.accounts.owners || {}) };
  plan.accounts.customBuckets = Array.isArray(plan.accounts.customBuckets) ? plan.accounts.customBuckets : [];

  plan.portfolio = { ...fallback.portfolio, ...(plan.portfolio || {}) };

  plan.realEstate = { ...fallback.realEstate, ...(plan.realEstate || {}) };
  plan.realEstate.primary = { ...fallback.realEstate.primary, ...(plan.realEstate.primary || {}) };
  plan.realEstate.primary.expenseBreakdown = {
    ...fallback.realEstate.primary.expenseBreakdown,
    ...(plan.realEstate.primary.expenseBreakdown || {}),
  };
  plan.realEstate.rentals = Array.isArray(plan.realEstate.rentals)
    ? plan.realEstate.rentals.map((r, idx) => {
        const rental = {
          id: r.id || `rent_${idx + 1}`,
          name: r.name || `Rental Property ${idx + 1}`,
          address: r.address || '',
          zillowUrl: r.zillowUrl || '',
          zestimateDate: r.zestimateDate || '',
          yearPurchased: Number(r.yearPurchased) || 2020,
          purchasePrice: Number(r.purchasePrice) || Number(r.marketValue) || 350000,
          marketValue: Number(r.marketValue) || 400000,
          appreciationRate:
            r.appreciationRate != null && Number.isFinite(Number(r.appreciationRate))
              ? Number(r.appreciationRate)
              : 0.03,
          mortgageBalance: Number(r.mortgageBalance) || 0,
          mortgageRate: Number(r.mortgageRate) || 4.5,
          mortgagePayoffYear: Number(r.mortgagePayoffYear) || 2040,
          grossMonthlyRent: Number(r.grossMonthlyRent) || 0,
          rentGrowthRate:
            r.rentGrowthRate != null && Number.isFinite(Number(r.rentGrowthRate))
              ? Number(r.rentGrowthRate)
              : 0,
          sellAge: Number(r.sellAge) || 0,
          expenseBreakdown: {
            mortgagePI: Number(r.expenseBreakdown?.mortgagePI) || 0,
            propertyTax: Number(r.expenseBreakdown?.propertyTax) || 0,
            insurance: Number(r.expenseBreakdown?.insurance) || 0,
            hoa: Number(r.expenseBreakdown?.hoa) || 0,
            repairs: Number(r.expenseBreakdown?.repairs) || 0,
            management: Number(r.expenseBreakdown?.management) || 0,
            utilities: Number(r.expenseBreakdown?.utilities) || 0,
          },
        };
        return rental;
      })
    : [];

  // Keep Tab 3 housing bucket in sync with Primary Residence operating expenses when enabled
  if (plan.realEstate.primary.syncToHousingBucket) {
    const housing = plan.expenses.buckets.find((b) => b.syncedToPrimary || b.id === 'exp_housing');
    if (housing) {
      housing.syncedToPrimary = true;
      housing.annual = getOperatingExpenseTotal(plan.realEstate.primary.expenseBreakdown);
    }
  }

  const rawStrat = raw.strategy || {};
  plan.strategy = { ...fallback.strategy, ...rawStrat };
  plan.strategy.riskGuardrails = {
    ...fallback.strategy.riskGuardrails,
    ...(rawStrat.riskGuardrails || {}),
  };

  // Seamless migration from legacy single withdrawalMethod into 3 orthogonal layers
  if (!rawStrat.drawdownOrder && !rawStrat.spendingPolicy && rawStrat.withdrawalMethod) {
    const legacy = rawStrat.withdrawalMethod;
    if (legacy === 'bracket_fill') {
      plan.strategy.drawdownOrder = 'bracket_fill';
      plan.strategy.threeBucketShield = false;
      plan.strategy.spendingPolicy = 'fixed';
    } else if (legacy === 'guardrails') {
      plan.strategy.drawdownOrder = 'standard';
      plan.strategy.threeBucketShield = false;
      plan.strategy.spendingPolicy = 'guyton_klinger';
    } else if (legacy === 'three_bucket') {
      plan.strategy.drawdownOrder = 'standard';
      plan.strategy.threeBucketShield = true;
      plan.strategy.spendingPolicy = 'fixed';
    } else {
      plan.strategy.drawdownOrder = 'standard';
      plan.strategy.threeBucketShield = false;
      plan.strategy.spendingPolicy = 'fixed';
    }
  }

  plan.customReminders = Array.isArray(plan.customReminders) ? plan.customReminders : [];
  return plan;
}

// Unified resolver for the 3 orthogonal withdrawal dimensions across engines & views
export function resolveWithdrawalConfig(plan, options = {}) {
  const s = plan?.strategy || {};
  let drawdownOrder = options.drawdownOrderOverride ?? s.drawdownOrder ?? 'standard';
  let threeBucketShield =
    options.threeBucketOverride !== undefined
      ? Boolean(options.threeBucketOverride)
      : s.threeBucketShield !== undefined
        ? Boolean(s.threeBucketShield)
        : s.withdrawalMethod === 'three_bucket';
  let spendingPolicy = options.spendingPolicyOverride ?? s.spendingPolicy ?? 'fixed';

  // Backwards-compatible support for legacy withdrawalOverride option
  if (options.withdrawalOverride) {
    const ov = options.withdrawalOverride;
    if (ov === 'standard' || ov === 'bracket_fill' || ov === 'pro_rata' || ov === 'aca_aware') {
      drawdownOrder = ov;
    } else if (ov === 'three_bucket') {
      threeBucketShield = true;
    } else if (ov === 'guardrails' || ov === 'guyton_klinger') {
      spendingPolicy = 'guyton_klinger';
    } else if (ov === 'risk_based_guardrails') {
      spendingPolicy = 'risk_based_guardrails';
    }
  }

  const rebalanceMode = options.rebalanceModeOverride ?? plan?.portfolio?.rebalanceMode ?? 'fixed_mix';
  const helocAcaBridge =
    options.helocAcaBridgeOverride !== undefined
      ? Boolean(options.helocAcaBridgeOverride)
      : Boolean(s.helocAcaBridge);

  return {
    drawdownOrder,
    threeBucketShield,
    spendingPolicy,
    rebalanceMode,
    helocAcaBridge,
    riskGuardrails: s.riskGuardrails || {
      targetSuccess: 80,
      upperSuccess: 95,
      lowerSuccess: 60,
      maxAnnualChangePct: 10,
      floorAtEssential: true,
    },
  };
}
