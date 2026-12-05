// Shared calculator for populating Email Builder "Budget Update" cards
// directly from the church's existing PCO Funds, Budgets, and Detailed Donations.

import type { BudgetRecord, DetailedDonation, PcoFund } from '../types';

export type BudgetUpdatePeriod =
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'ytd'
  | 'annual'
  | 'last_year';

export const BUDGET_UPDATE_PERIODS: { value: BudgetUpdatePeriod; label: string }[] = [
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'ytd', label: 'Year to Date (YTD)' },
  { value: 'annual', label: 'Full Year Goal (YTD vs. Annual)' },
  { value: 'last_year', label: 'Last Year (Full Year)' },
];

export const ALL_FUNDS_KEY = '__ALL__';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface BudgetUpdateComputation {
  currentAmount: number;
  goalAmount: number;
  percent: number;
  periodLabel: string;
  heading: string;
  eyebrow: string;
  note: string;
  donationCount: number;
  hasBudget: boolean;
}

/**
 * Returns deduplicated fund names across PCO Funds, BudgetRecords, and Donations,
 * annotated with whether an active budget exists for the target year.
 */
export function getAvailableGivingFunds(
  funds: PcoFund[],
  budgets: BudgetRecord[],
  donations: DetailedDonation[],
  year = new Date().getFullYear()
): { name: string; hasActiveBudget: boolean }[] {
  const names = new Set<string>();
  const activeBudgetFunds = new Set<string>();

  budgets.forEach(b => {
    if (b.fundName) {
      names.add(b.fundName);
      if (b.year === year && b.isActive) activeBudgetFunds.add(b.fundName);
    }
  });
  funds.forEach(f => {
    if (f.name) names.add(f.name);
  });
  donations.forEach(d => {
    if (d.fundName) names.add(d.fundName);
  });

  return Array.from(names)
    .map(name => ({ name, hasActiveBudget: activeBudgetFunds.has(name) }))
    .sort((a, b) => {
      if (a.hasActiveBudget !== b.hasActiveBudget) return a.hasActiveBudget ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Computes actual giving vs. budgeted goal for a selected fund (or all funds)
 * and time period, leveraging the church's existing `budgets` and `donations`.
 */
export function computeBudgetUpdateMetrics(params: {
  fundName: string; // exact fund name or ALL_FUNDS_KEY
  period: BudgetUpdatePeriod;
  budgets: BudgetRecord[];
  donations: DetailedDonation[];
  now?: Date;
}): BudgetUpdateComputation {
  const now = params.now || new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth(); // 0..11

  let targetYear = curYear;
  let monthIndices: number[] = [];
  let startDate = '';
  let endDate = '';
  let periodLabel = '';
  let useAnnualBudgetGoal = false;

  switch (params.period) {
    case 'this_month': {
      targetYear = curYear;
      monthIndices = [curMonth];
      startDate = toYmd(new Date(curYear, curMonth, 1));
      endDate = toYmd(new Date(curYear, curMonth + 1, 0));
      periodLabel = `${MONTH_NAMES[curMonth]} ${curYear}`;
      break;
    }
    case 'last_month': {
      const prev = new Date(curYear, curMonth - 1, 1);
      targetYear = prev.getFullYear();
      const prevM = prev.getMonth();
      monthIndices = [prevM];
      startDate = toYmd(new Date(targetYear, prevM, 1));
      endDate = toYmd(new Date(targetYear, prevM + 1, 0));
      periodLabel = `${MONTH_NAMES[prevM]} ${targetYear}`;
      break;
    }
    case 'this_quarter': {
      targetYear = curYear;
      const q = Math.floor(curMonth / 3); // 0..3
      const qStart = q * 3;
      monthIndices = [qStart, qStart + 1, qStart + 2];
      startDate = toYmd(new Date(curYear, qStart, 1));
      endDate = toYmd(new Date(curYear, qStart + 3, 0));
      periodLabel = `Q${q + 1} ${curYear}`;
      break;
    }
    case 'annual': {
      targetYear = curYear;
      monthIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      startDate = `${curYear}-01-01`;
      endDate = toYmd(now);
      periodLabel = `${curYear} Annual Goal`;
      useAnnualBudgetGoal = true;
      break;
    }
    case 'last_year': {
      targetYear = curYear - 1;
      monthIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      startDate = `${targetYear}-01-01`;
      endDate = `${targetYear}-12-31`;
      periodLabel = `${targetYear} Year in Review`;
      useAnnualBudgetGoal = true;
      break;
    }
    case 'ytd':
    default: {
      targetYear = curYear;
      monthIndices = Array.from({ length: curMonth + 1 }, (_, i) => i);
      startDate = `${curYear}-01-01`;
      endDate = toYmd(now);
      periodLabel = `${curYear} Year-to-Date`;
      break;
    }
  }

  const isAll = !params.fundName || params.fundName === ALL_FUNDS_KEY;

  // Match budgets for targetYear
  const matchingBudgets = params.budgets.filter(b =>
    b.year === targetYear &&
    b.isActive !== false &&
    (isAll || b.fundName === params.fundName)
  );

  let goalAmount = 0;
  for (const b of matchingBudgets) {
    if (useAnnualBudgetGoal) {
      goalAmount += Number(b.totalAmount || 0) || (b.monthlyAmounts || []).reduce((a, v) => a + Number(v || 0), 0);
    } else {
      const mArr = b.monthlyAmounts || [];
      for (const mIdx of monthIndices) {
        goalAmount += Number(mArr[mIdx] || 0);
      }
    }
  }

  // If "All Funds" and active budgets exist, match donations for those funds (or all donations if no budgets exist)
  const budgetedFundSet = new Set(matchingBudgets.map(b => b.fundName));

  let currentAmount = 0;
  let donationCount = 0;
  for (const d of params.donations) {
    if (!d.date) continue;
    const dateStr = d.date.substring(0, 10);
    if (dateStr < startDate || dateStr > endDate) continue;
    if (isAll) {
      if (budgetedFundSet.size > 0 && !budgetedFundSet.has(d.fundName)) continue;
    } else if (d.fundName !== params.fundName) {
      continue;
    }
    currentAmount += Number(d.amount || 0);
    donationCount++;
  }

  const roundedActual = Math.round(currentAmount);
  const roundedGoal = Math.round(goalAmount);
  const percent = roundedGoal > 0 ? Math.round((roundedActual / roundedGoal) * 100) : 0;

  const displayFund = isAll ? 'Generosity Update' : params.fundName;
  const heading = isAll ? `${periodLabel} Giving` : `${displayFund} — ${periodLabel}`;
  const eyebrow = isAll ? 'GENEROSITY UPDATE' : `${displayFund.toUpperCase()} · ${periodLabel.toUpperCase()}`;

  let note = 'Thank you for your faithful generosity—every gift fuels ministry in our church and community.';
  if (roundedGoal > 0) {
    const diff = roundedActual - roundedGoal;
    if (diff >= 0) {
      note = `We are currently $${diff.toLocaleString()} ahead of our ${periodLabel.toLowerCase()} budget! Thank you for your faithful generosity.`;
    } else {
      note = `We have received ${percent}% of our ${periodLabel.toLowerCase()} budget with $${Math.abs(diff).toLocaleString()} remaining. Thank you for partnering with us!`;
    }
  }

  return {
    currentAmount: roundedActual,
    goalAmount: roundedGoal,
    percent,
    periodLabel,
    heading,
    eyebrow,
    note,
    donationCount,
    hasBudget: matchingBudgets.length > 0 && roundedGoal > 0,
  };
}
