// Social Security Benefit Engine (Ages 62-70, Spousal Top-Up, 100% Survivor Rule, 9x9 Heatmap)

export function getSsAdjustmentFactor(claimAge, fra = 67) {
  const monthsDiff = Math.round((claimAge - fra) * 12);
  if (monthsDiff === 0) return 1.0;
  if (monthsDiff > 0) {
    // Delayed retirement credits: +8% per year (+2/3% per month) up to age 70
    return 1 + (monthsDiff / 12) * 0.08;
  }
  // Early claiming reduction: 5/9 of 1% per month for first 36 months, 5/12 of 1% beyond
  const earlyMonths = Math.abs(monthsDiff);
  const first36 = Math.min(36, earlyMonths);
  const beyond36 = Math.max(0, earlyMonths - 36);
  const reduction = first36 * (5 / 900) + beyond36 * (5 / 1200);
  return Math.max(0.7, 1 - reduction);
}

// Spousal benefit reduction (SSA): 25/36 of 1% per month for the first 36 months early, 5/12 of 1% beyond
// (max 35% at 62). Spousal benefits earn NO delayed retirement credits after FRA.
export function getSpousalAdjustmentFactor(claimAge, fra = 67) {
  const monthsEarly = Math.max(0, Math.round((fra - claimAge) * 12));
  if (monthsEarly === 0) return 1.0;
  const first36 = Math.min(36, monthsEarly);
  const beyond36 = Math.max(0, monthsEarly - 36);
  return Math.max(0.65, 1 - first36 * (25 / 3600) - beyond36 * (5 / 1200));
}

export function getAnnualSsBenefit(fraMonthly, claimAge) {
  return Math.max(0, Number(fraMonthly) || 0) * 12 * getSsAdjustmentFactor(claimAge);
}

// Evaluate combined lifetime real payout and survivor monthly income for a given pair of claiming ages
export function evaluateSsPair(plan, pClaimAge, sClaimAge) {
  const p = plan.household.primary;
  const s = plan.household.spouse;
  const hasSpouse = !!plan.household.includeSpouse;

  const pOwnAnnual = getAnnualSsBenefit(p.ssFraMonthly, pClaimAge);
  const sOwnAnnual = hasSpouse ? getAnnualSsBenefit(s.ssFraMonthly, sClaimAge) : 0;

  // Spousal top-up: up to 50% of higher earner's FRA if own FRA is smaller (reduced if claimed early)
  const pSpousalBoost = hasSpouse
    ? Math.max(0, s.ssFraMonthly * 0.5 - p.ssFraMonthly) * 12 * getSpousalAdjustmentFactor(pClaimAge)
    : 0;
  const sSpousalBoost = hasSpouse
    ? Math.max(0, p.ssFraMonthly * 0.5 - s.ssFraMonthly) * 12 * getSpousalAdjustmentFactor(sClaimAge)
    : 0;

  const pLon = Math.max(pClaimAge, Number(p.longevityAge) || 92);
  const sLon = hasSpouse ? Math.max(sClaimAge, Number(s.longevityAge) || 95) : pLon;

  const pBirthYear = parseInt(String(p.dob || '1977-01-01').slice(0, 4), 10) || 1977;
  const sBirthYear = parseInt(String(s.dob || '1979-01-01').slice(0, 4), 10) || 1979;
  const pDeathYear = pBirthYear + pLon;
  const sDeathYear = hasSpouse ? sBirthYear + sLon : pDeathYear;
  const startYear = Math.min(pBirthYear + 62, hasSpouse ? sBirthYear + 62 : pBirthYear + 62);
  const endYear = Math.max(pDeathYear, sDeathYear);

  const ssColaMode = plan.strategy?.ssColaMode || 'cpi';
  const inflRate = Number(plan.expenses?.inflationRate) || 0.026;
  const customCola = Number(plan.strategy?.ssColaRate);
  const realColaRatio =
    ssColaMode === 'custom' && Number.isFinite(customCola)
      ? (1 + customCola) / Math.max(0.5, 1 + inflRate)
      : 1.0;

  let cumulativeReal = 0;
  const survivorAnnual = Math.max(pOwnAnnual, sOwnAnnual);
  const firstClaimYear = Math.min(pBirthYear + pClaimAge, hasSpouse ? sBirthYear + sClaimAge : Infinity);

  for (let yr = startYear; yr <= endYear; yr++) {
    const pAge = yr - pBirthYear;
    const sAge = yr - sBirthYear;
    const pAlive = pAge <= pLon;
    const sAlive = hasSpouse && sAge <= sLon;
    const colaAdj = realColaRatio === 1 ? 1 : Math.pow(realColaRatio, Math.max(0, yr - firstClaimYear));

    if (pAlive && sAlive) {
      const pClaiming = pAge >= pClaimAge;
      const sClaiming = sAge >= sClaimAge;
      if (pClaiming) cumulativeReal += (pOwnAnnual + (sClaiming ? pSpousalBoost : 0)) * colaAdj;
      if (sClaiming) cumulativeReal += (sOwnAnnual + (pClaiming ? sSpousalBoost : 0)) * colaAdj;
    } else if (pAlive && !sAlive) {
      if (pAge >= pClaimAge) {
        cumulativeReal += (hasSpouse ? Math.max(pOwnAnnual, sOwnAnnual) : pOwnAnnual) * colaAdj;
      }
    } else if (!pAlive && sAlive) {
      if (sAge >= sClaimAge) {
        cumulativeReal += Math.max(pOwnAnnual, sOwnAnnual) * colaAdj;
      }
    }
  }

  // Break-even vs claiming at 62 for primary
  const p62 = getAnnualSsBenefit(p.ssFraMonthly, 62);
  const diff = pOwnAnnual - p62;
  const breakEvenAge =
    pClaimAge <= 62 || diff <= 0
      ? 62
      : Math.round(pClaimAge + (p62 * (pClaimAge - 62)) / diff);

  return {
    pClaimAge,
    sClaimAge,
    pMonthly: Math.round(pOwnAnnual / 12),
    sMonthly: Math.round(sOwnAnnual / 12),
    survivorMonthly: Math.round(survivorAnnual / 12),
    cumulativeReal: Math.round(cumulativeReal),
    breakEvenAge,
  };
}

// Build full 9x9 Social Security Claiming Heatmap (ages 62-70 x 62-70)
export function buildSocialSecurityHeatmap(plan) {
  const ages = [62, 63, 64, 65, 66, 67, 68, 69, 70];
  const hasSpouse = !!plan.household.includeSpouse;
  const cells = [];
  let best = null;
  let minVal = Infinity;
  let maxVal = -Infinity;

  if (!hasSpouse) {
    for (const pAge of ages) {
      const res = evaluateSsPair(plan, pAge, 67);
      cells.push(res);
      if (!best || res.cumulativeReal > best.cumulativeReal) best = res;
      if (res.cumulativeReal < minVal) minVal = res.cumulativeReal;
      if (res.cumulativeReal > maxVal) maxVal = res.cumulativeReal;
    }
    return { ages, hasSpouse: false, grid: [cells], best, minVal, maxVal };
  }

  const grid = [];
  for (const pAge of ages) {
    const row = [];
    for (const sAge of ages) {
      const res = evaluateSsPair(plan, pAge, sAge);
      row.push(res);
      if (!best || res.cumulativeReal > best.cumulativeReal) best = res;
      if (res.cumulativeReal < minVal) minVal = res.cumulativeReal;
      if (res.cumulativeReal > maxVal) maxVal = res.cumulativeReal;
    }
    grid.push(row);
  }

  return { ages, hasSpouse: true, grid, best, minVal, maxVal };
}

// Early-Retirement 35-Year AIME & 2026 Bend-Point PIA Estimator (per SSA statutory formula)
// Helps early retirees see how fewer than 35 working years affects monthly FRA (Age 67) benefit.
export function estimateEarlyRetirementPia({
  avgIndexedSalaryAnnual = 120000,
  workingYears = 30,
  bend1 = 1226,
  bend2 = 7391,
  claimAge = 67,
} = {}) {
  const yrs = Math.max(0, Math.min(35, Number(workingYears) || 0));
  const salary = Math.max(0, Number(avgIndexedSalaryAnnual) || 0);
  const aime = (salary * yrs) / 420; // 35 years × 12 months = 420 divisor
  let pia = 0;
  if (aime <= bend1) {
    pia = aime * 0.9;
  } else if (aime <= bend2) {
    pia = bend1 * 0.9 + (aime - bend1) * 0.32;
  } else {
    pia = bend1 * 0.9 + (bend2 - bend1) * 0.32 + (aime - bend2) * 0.15;
  }
  const full35Aime = (salary * 35) / 420;
  let full35Pia = 0;
  if (full35Aime <= bend1) full35Pia = full35Aime * 0.9;
  else if (full35Aime <= bend2) full35Pia = bend1 * 0.9 + (full35Aime - bend1) * 0.32;
  else full35Pia = bend1 * 0.9 + (bend2 - bend1) * 0.32 + (full35Aime - bend2) * 0.15;

  const zeroYears = Math.max(0, 35 - yrs);
  const adjFactor = getSsAdjustmentFactor(claimAge, 67);
  return {
    aime: Math.round(aime),
    fraMonthlyPia: Math.round(pia),
    claimedMonthly: Math.round(pia * adjFactor),
    full35FraMonthlyPia: Math.round(full35Pia),
    earlyRetirePenaltyPct: full35Pia > 0 ? Math.round(((full35Pia - pia) / full35Pia) * 100) : 0,
    zeroYears,
    bend1,
    bend2,
  };
}

