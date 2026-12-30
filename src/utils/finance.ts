import {
  CURRENCIES,
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type SettlementRecord,
  type Traveller,
  type Trip,
} from '../types/trip';

export function getCurrencySymbol(code: string): string {
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? code + ' ';
}

export function formatMoney(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'JPY' ? 0 : Math.abs(safe % 1) < 0.005 ? 0 : 2,
    }).format(safe);
  } catch {
    return `${getCurrencySymbol(currency)}${Math.round(safe).toLocaleString()}`;
  }
}

/**
 * Computes exact per-traveller share map (Record<travellerId, owedAmount>)
 * for any expense supporting equal, exact, percent, and shares split modes
 * across any subset of travellers.
 */
export function computeExpenseShares(expense: Expense): Record<string, number> {
  const shares: Record<string, number> = {};
  const ids = expense.participants.length > 0 ? expense.participants : [];
  if (ids.length === 0 || expense.amount <= 0) return shares;

  if (expense.splitMode === 'equal') {
    const each = expense.amount / ids.length;
    for (const id of ids) shares[id] = each;
    return shares;
  }

  if (expense.splitMode === 'exact') {
    for (const id of ids) {
      const entry = expense.splits.find((s) => s.travellerId === id);
      shares[id] = Math.max(0, entry?.value ?? 0);
    }
    return shares;
  }

  if (expense.splitMode === 'percent') {
    const totalPct = ids.reduce((acc, id) => {
      const entry = expense.splits.find((s) => s.travellerId === id);
      return acc + Math.max(0, entry?.value ?? 0);
    }, 0);
    if (totalPct <= 0) {
      const each = expense.amount / ids.length;
      for (const id of ids) shares[id] = each;
      return shares;
    }
    for (const id of ids) {
      const entry = expense.splits.find((s) => s.travellerId === id);
      shares[id] = (Math.max(0, entry?.value ?? 0) / totalPct) * expense.amount;
    }
    return shares;
  }

  // shares mode
  const totalShares = ids.reduce((acc, id) => {
    const entry = expense.splits.find((s) => s.travellerId === id);
    return acc + Math.max(0, entry?.value ?? 1);
  }, 0);
  if (totalShares <= 0) {
    const each = expense.amount / ids.length;
    for (const id of ids) shares[id] = each;
    return shares;
  }
  for (const id of ids) {
    const entry = expense.splits.find((s) => s.travellerId === id);
    shares[id] = (Math.max(0, entry?.value ?? 1) / totalShares) * expense.amount;
  }
  return shares;
}

export interface TravellerBalance {
  travellerId: string;
  name: string;
  color: string;
  paid: number;
  owed: number;
  settledOut: number;
  settledIn: number;
  net: number; // positive = owed money (creditor), negative = owes money (debtor)
}

export function computeBalances(
  travellers: Traveller[],
  expenses: Expense[],
  settlements: SettlementRecord[]
): TravellerBalance[] {
  const map: Record<string, TravellerBalance> = {};
  for (const t of travellers) {
    map[t.id] = {
      travellerId: t.id,
      name: t.name,
      color: t.color,
      paid: 0,
      owed: 0,
      settledOut: 0,
      settledIn: 0,
      net: 0,
    };
  }

  for (const e of expenses) {
    if (map[e.paidById]) {
      map[e.paidById].paid += e.amount;
    }
    const shares = computeExpenseShares(e);
    for (const [tid, amt] of Object.entries(shares)) {
      if (map[tid]) {
        map[tid].owed += amt;
      }
    }
  }

  for (const s of settlements) {
    if (map[s.fromId]) map[s.fromId].settledOut += s.amount;
    if (map[s.toId]) map[s.toId].settledIn += s.amount;
  }

  return travellers.map((t) => {
    const b = map[t.id];
    b.net = b.paid - b.owed + b.settledOut - b.settledIn;
    return b;
  });
}

export interface SuggestedTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
}

/**
 * Greedy minimum-transfer debt simplifier: matches largest debtor with largest
 * creditor to settle the entire group in as few transfers as possible.
 */
export function simplifyDebts(balances: TravellerBalance[]): SuggestedTransfer[] {
  const debtors = balances
    .filter((b) => b.net < -0.5)
    .map((b) => ({ id: b.travellerId, name: b.name, amount: -b.net }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter((b) => b.net > 0.5)
    .map((b) => ({ id: b.travellerId, name: b.name, amount: b.net }))
    .sort((a, b) => b.amount - a.amount);

  const transfers: SuggestedTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const pay = Math.min(d.amount, c.amount);
    if (pay > 0.5) {
      transfers.push({
        fromId: d.id,
        fromName: d.name,
        toId: c.id,
        toName: c.name,
        amount: Math.round(pay * 100) / 100,
      });
    }
    d.amount -= pay;
    c.amount -= pay;
    if (d.amount < 0.5) i++;
    if (c.amount < 0.5) j++;
  }

  return transfers;
}

export function computeCategoryTotals(
  expenses: Expense[]
): Record<ExpenseCategory, number> {
  const totals: Record<ExpenseCategory, number> = {
    transport: 0,
    fuel_tolls: 0,
    stay: 0,
    food: 0,
    activities: 0,
    shopping: 0,
    misc: 0,
  };
  for (const e of expenses) {
    if (e.category in totals) {
      totals[e.category] += e.amount;
    }
  }
  return totals;
}

function escapeCsvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadExpensesCsv(trip: Trip): void {
  const nameById: Record<string, string> = {};
  for (const t of trip.travellers) nameById[t.id] = t.name;

  const header = [
    'Date',
    'Day',
    'Title',
    'Category',
    'Amount',
    'Currency',
    'Paid By',
    'Split Mode',
    'Participants',
    'Notes',
  ];

  const rows = trip.expenses.map((e) => [
    e.date,
    e.day ? `Day ${e.day}` : '',
    e.title,
    EXPENSE_CATEGORIES.find((c) => c.key === e.category)?.label ?? e.category,
    e.amount,
    trip.currency,
    nameById[e.paidById] ?? 'Unknown',
    e.splitMode,
    e.participants.map((id) => nameById[id] ?? id).join('; '),
    e.notes ?? '',
  ]);

  const csv = [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
  triggerDownload(csv, `${slugify(trip.name)}-expenses.csv`, 'text/csv;charset=utf-8');
}

export function downloadTripJson(trip: Trip): void {
  const json = JSON.stringify(trip, null, 2);
  triggerDownload(json, `${slugify(trip.name)}-backup.json`, 'application/json;charset=utf-8');
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'wayline-trip'
  );
}

function triggerDownload(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
