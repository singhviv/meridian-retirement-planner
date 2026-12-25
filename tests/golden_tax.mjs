// Golden tax tests: hand-computed returns checked to the dollar against published 2026/2027 IRS,
// CMS and HHS tables. Every expected value below is derived in the comment beside it, so a
// reviewer can re-check the arithmetic with a calculator.
import './_pinYear.mjs';
import assert from 'node:assert/strict';
import {
  computeAnnualTaxes,
  calcTaxableSocialSecurity,
  calcIrmaa,
  calcAcaAnnualCost,
  getAcaAgeFactor,
  calcSeniorBonusDeduction,
} from '../src/engine/taxEngine.js';
import { getAcaFpl, BASE_YEAR, getTaxTable } from '../src/data/taxTables2026.js';

assert.equal(BASE_YEAR, 2026, 'tests are pinned to the 2026 base year');

let passed = 0;
const near = (actual, expected, label, tol = 0.51) => {
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: expected ${expected}, got ${actual}`);
  passed++;
};
const tax = (o) =>
  computeAnnualTaxes({
    stateCode: 'FL', spouseAlive: true, inflFactor: 1, year: 2026,
    wagesAndOrdinary: 0, iraAndRothConv: 0, ltcgIncome: 0, ssGross: 0, ...o,
  });

// G1  MFJ, both 45, wages $150,000 (2026)
//     taxable = 150,000 − 32,200 = 117,800
//     10% × 24,800 = 2,480; 12% × 76,000 = 9,120; 22% × 17,000 = 3,740 → 15,340
near(tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 150000 }).federalTax, 15340, 'G1 MFJ $150k wages');

// G2  Single, 40, wages $60,000 → taxable 43,900 → 1,240 + 12% × 31,500 (3,780) = 5,020
near(tax({ filingStatus: 'single', primaryAge: 40, spouseAge: 0, spouseAlive: false, wagesAndOrdinary: 60000 }).federalTax, 5020, 'G2 single $60k');

// G3  MFJ both 66, pension $100,000. Deduction 32,200 + 2×1,650 aged + 2×6,000 OBBBA senior = 47,500
//     taxable 52,500 → 2,480 + 12% × 27,700 (3,324) = 5,804
near(tax({ filingStatus: 'mfj', primaryAge: 66, spouseAge: 66, wagesAndOrdinary: 100000 }).federalTax, 5804, 'G3 seniors + OBBBA deduction');

// G4  MFJ 45/45, ordinary 80,000 + LTCG 50,000 → taxable ordinary 47,800 → 2,480 + 12% × 23,000 = 5,240
//     0% LTCG room = 98,900 − 47,800 = 51,100 ≥ 50,000 → LTCG tax 0; NIIT 0 (MAGI < 250k)
near(tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 80000, ltcgIncome: 50000 }).federalTax, 5240, 'G4 0% LTCG stacking');

// G5  MFJ 45/45, ordinary 200,000 + LTCG 100,000
//     taxable ordinary 167,800 → 2,480 + 9,120 + 22% × 67,000 (14,740) = 26,340
//     LTCG 15% × 100,000 = 15,000; NIIT 3.8% × min(100,000, 300,000 − 250,000) = 1,900 → 43,240
const g5 = tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 200000, ltcgIncome: 100000 });
near(g5.federalOrdinaryTax, 26340, 'G5 ordinary');
near(g5.ltcgTax, 15000, 'G5 LTCG 15%');
near(g5.niit, 1900, 'G5 NIIT');
near(g5.federalTax, 43240, 'G5 total');

// G6  Social Security torpedo. MFJ 67/67, SS 40,000, IRA 30,000 → provisional 50,000
//     taxable SS = 0.85 × (50,000 − 44,000) + min(0.5 × 40,000, 6,000) = 5,100 + 6,000 = 11,100
near(calcTaxableSocialSecurity(40000, 30000, 0, 'mfj'), 11100, 'G6 taxable SS');
//     AGI 41,100 < deduction 47,500 → federal tax 0
near(tax({ filingStatus: 'mfj', primaryAge: 67, spouseAge: 67, iraAndRothConv: 30000, ssGross: 40000 }).federalTax, 0, 'G6 no federal tax');

// G7  IRMAA 2-year lookback cliffs (2026 MFJ Tier 1 starts above 218,000; 1,148.40/person)
assert.equal(calcIrmaa(218000, 'mfj', 2, 1, 2026).tier, 0); passed++;
near(calcIrmaa(218001, 'mfj', 2, 1, 2026).surcharge, 2296.8, 'G7 IRMAA tier 1 both spouses');
assert.equal(calcIrmaa(224000, 'mfj', 2, 1, 2027).tier, 0, 'G7 2027 tier-1 threshold 224k'); passed++;

// G8  Early IRA withdrawal, single age 50, FL: 20,000 IRA → taxable 3,900 → 390 + 10% penalty 2,000 = 2,390
near(tax({ filingStatus: 'single', primaryAge: 50, spouseAge: 0, spouseAlive: false, iraAndRothConv: 20000, penaltyIncome: 20000 }).federalTax, 2390, 'G8 10% early-withdrawal penalty');
// G9  Same in CA adds the 2.5% CA early-distribution tax (500) on top of CA income tax
const g9fl = tax({ filingStatus: 'single', primaryAge: 50, spouseAge: 0, spouseAlive: false, iraAndRothConv: 20000, penaltyIncome: 0, stateCode: 'CA' });
const g9 = tax({ filingStatus: 'single', primaryAge: 50, spouseAge: 0, spouseAlive: false, iraAndRothConv: 20000, penaltyIncome: 20000, stateCode: 'CA' });
near(g9.stateTax - g9fl.stateTax, 500, 'G9 CA 2.5% early-distribution tax');

// G10 OBBBA senior deduction phase-out (6% of MAGI over 150k, per person; gone at 250k joint)
near(calcSeniorBonusDeduction({ filingStatus: 'mfj', primaryAge: 66, spouseAge: 66, spouseAlive: true, magi: 200000, year: 2026 }), 6000, 'G10 phase-out at 200k');
near(calcSeniorBonusDeduction({ filingStatus: 'mfj', primaryAge: 66, spouseAge: 66, spouseAlive: true, magi: 250000, year: 2026 }), 0, 'G10 fully phased out at 250k');
near(calcSeniorBonusDeduction({ filingStatus: 'mfj', primaryAge: 66, spouseAge: 66, spouseAlive: true, magi: 100000, year: 2029 }), 0, 'G10 expires after 2028');
//     MFJ 66/66 ordinary 200,000: deduction 32,200 + 3,300 + 6,000 = 41,500 → taxable 158,500
//     2,480 + 9,120 + 22% × 57,700 (12,694) = 24,294
near(tax({ filingStatus: 'mfj', primaryAge: 66, spouseAge: 66, wagesAndOrdinary: 200000 }).federalTax, 24294, 'G10 tax with partial senior deduction');

// G11 2027 tables: MFJ 45/45 wages 150,000 → taxable 116,800
//     10% × 25,600 = 2,560; 12% × 78,450 = 9,414; 22% × 12,750 = 2,805 → 14,779
near(tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 150000, year: 2027 }).federalTax, 14779, 'G11 2027 brackets');

// G12 Years past the latest table index the latest table: 2030 with 10% cumulative inflation
//     std deduction 33,200 × 1.1 = 36,520; wages 36,520 → taxable 0
near(tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 36520, year: 2030, inflFactor: 1.1 }).federalTax, 0, 'G12 indexed std deduction');

// G13 ACA 2026 coverage uses 2025 HHS FPL: household of 2 = 21,150 → 400% = 84,600; family of 4 = 128,600
near(getAcaFpl(2026, 2), 21150, 'G13 FPL 2');
near(getAcaFpl(2026, 4) * 4, 128600, 'G13 400% FPL family of 4');
//     MAGI 80,000 (378% FPL) → required contribution 9.96% = 7,968 → silver net premium 7,968
const silver2 = 2 * 625 * 12 * getAcaAgeFactor(60) / getAcaAgeFactor(40);
const aca1 = calcAcaAnnualCost({ magi: 80000, householdSize: 2, adultsCovered: 2, adultAges: [60, 60], bridgeType: 'aca_silver', premiumIdx: 1, fplIdx: 1, year: 2026 });
near(aca1.premium, 7968, 'G13 ACA silver net premium at 378% FPL');
//     MAGI 85,000 > 84,600 → subsidy cliff: full age-rated silver premium
const aca2 = calcAcaAnnualCost({ magi: 85000, householdSize: 2, adultsCovered: 2, adultAges: [60, 60], bridgeType: 'aca_silver', premiumIdx: 1, fplIdx: 1, year: 2026 });
assert.equal(aca2.overCliff, true); passed++;
near(aca2.premium, silver2, 'G13 ACA full premium above cliff', 1);

// G14 Tax-law scenario: +3 pts above the 10% bracket. G1 → 3% × (117,800 − 24,800) = 2,790 extra
near(tax({ filingStatus: 'mfj', primaryAge: 45, spouseAge: 45, wagesAndOrdinary: 150000, federalRateBump: 0.03 }).federalTax, 15340 + 2790, 'G14 higher-rates scenario');

// G15 Published limits sanity (Notice 2025-67 / Rev. Proc. 2025-19)
const lim = getTaxTable(2026).contributionLimits;
assert.equal(lim.k401, 24500); assert.equal(lim.ira, 7500); assert.equal(lim.hsaFamily, 8750); passed += 3;

console.log(`GOLDEN TAX TESTS PASSED (${passed} hand-computed checks)`);
