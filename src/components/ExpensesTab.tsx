import { useMemo, useState } from 'react';
import { ArrowRight, Check, Download, Plus, Trash2, X } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type SplitMode,
  type Trip,
} from '../types/trip';
import {
  computeBalances,
  computeCategoryTotals,
  downloadExpensesCsv,
  formatMoney,
  getCurrencySymbol,
  simplifyDebts,
} from '../utils/finance';
import { todayIso } from '../utils/storage';

interface ExpensesTabProps {
  trip: Trip;
  onAddExpense: (expense: Omit<Expense, 'id' | 'createdAt'>) => void;
  onDeleteExpense: (id: string) => void;
  onRecordSettlement: (fromId: string, toId: string, amount: number, method: string) => void;
  onUpdateBudget: (totalBudget: number) => void;
  onNotify: (msg: string) => void;
}

export function ExpensesTab({
  trip,
  onAddExpense,
  onDeleteExpense,
  onRecordSettlement,
  onUpdateBudget,
  onNotify,
}: ExpensesTabProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState(String(trip.totalBudget || ''));
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Form state
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [paidById, setPaidById] = useState(trip.travellers[0]?.id ?? '');
  const [date, setDate] = useState(todayIso());
  const [day, setDay] = useState(1);
  const [splitMode, setSplitMode] = useState<SplitMode>('equal');
  const [participants, setParticipants] = useState<string[]>(
    trip.travellers.map((t) => t.id)
  );
  const [customSplitVals, setCustomSplitVals] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');

  const nameById = useMemo(() => {
    const rec: Record<string, string> = {};
    trip.travellers.forEach((t) => (rec[t.id] = t.name));
    return rec;
  }, [trip.travellers]);

  const totalSpent = useMemo(
    () => trip.expenses.reduce((s, e) => s + e.amount, 0),
    [trip.expenses]
  );
  const equalPerHead =
    trip.travellers.length > 0 ? totalSpent / trip.travellers.length : 0;
  const remaining = trip.totalBudget > 0 ? trip.totalBudget - totalSpent : 0;

  const balances = useMemo(
    () => computeBalances(trip.travellers, trip.expenses, trip.settlements),
    [trip.travellers, trip.expenses, trip.settlements]
  );
  const transfers = useMemo(() => simplifyDebts(balances), [balances]);
  const catTotals = useMemo(
    () => computeCategoryTotals(trip.expenses),
    [trip.expenses]
  );

  const filteredExpenses = useMemo(() => {
    const list =
      categoryFilter === 'all'
        ? trip.expenses
        : trip.expenses.filter((e) => e.category === categoryFilter);
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [trip.expenses, categoryFilter]);

  const toggleParticipant = (id: string) => {
    setParticipants((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((p) => p !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!title.trim() || !Number.isFinite(numAmt) || numAmt <= 0) return;

    const payer = paidById || trip.travellers[0]?.id;
    if (!payer) return;

    const splits = participants.map((id) => ({
      travellerId: id,
      value: Number(customSplitVals[id]) || (splitMode === 'shares' ? 1 : 0),
    }));

    onAddExpense({
      title: title.trim(),
      amount: numAmt,
      category,
      paidById: payer,
      date,
      day,
      splitMode,
      participants,
      splits,
      notes: notes.trim() || undefined,
    });

    setTitle('');
    setAmount('');
    setNotes('');
    setCustomSplitVals({});
    setSplitMode('equal');
    setParticipants(trip.travellers.map((t) => t.id));
    setShowAdd(false);
  };

  const pctUsed =
    trip.totalBudget > 0 ? Math.min(100, Math.round((totalSpent / trip.totalBudget) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Expenses &amp; smart splits
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Split any bill across any subset of travellers using equal, exact, percentage, or share weights.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadExpensesCsv(trip);
              onNotify('Downloaded expenses CSV');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setPaidById(trip.travellers[0]?.id ?? '');
              setParticipants(trip.travellers.map((t) => t.id));
              setShowAdd(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Log expense
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total spent</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(totalSpent, trip.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {trip.expenses.length} bill{trip.expenses.length === 1 ? '' : 's'} recorded
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Avg. per traveller</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(equalPerHead, trip.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Across {trip.travellers.length} people
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">Group budget</p>
            <button
              type="button"
              onClick={() => {
                setBudgetDraft(String(trip.totalBudget || ''));
                setEditingBudget((v) => !v);
              }}
              className="text-[11px] text-teal-700 hover:underline cursor-pointer"
            >
              {editingBudget ? 'Cancel' : 'Edit'}
            </button>
          </div>
          {editingBudget ? (
            <form
              className="flex gap-1.5 mt-1"
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateBudget(Math.max(0, Number(budgetDraft) || 0));
                setEditingBudget(false);
              }}
            >
              <input
                type="number"
                min="0"
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                className="w-full h-8 px-2 border border-slate-200 rounded text-xs font-mono tabular-nums"
              />
              <button
                type="submit"
                className="px-2.5 h-8 bg-slate-900 text-white rounded text-xs cursor-pointer"
              >
                Save
              </button>
            </form>
          ) : (
            <>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {trip.totalBudget > 0 ? formatMoney(trip.totalBudget, trip.currency) : 'Not set'}
              </p>
              {trip.totalBudget > 0 && (
                <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      totalSpent > trip.totalBudget ? 'bg-rose-600' : 'bg-teal-700'
                    }`}
                    style={{ width: `${pctUsed}%` }}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">
            {trip.totalBudget > 0 && remaining < 0 ? 'Over budget by' : 'Remaining budget'}
          </p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              trip.totalBudget > 0 && remaining < 0 ? 'text-rose-600' : 'text-teal-700'
            }`}
          >
            {trip.totalBudget > 0
              ? formatMoney(Math.abs(remaining), trip.currency)
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {transfers.length === 0
              ? 'All settled up'
              : `${transfers.length} transfer${transfers.length === 1 ? '' : 's'} to settle`}
          </p>
        </div>
      </div>

      {/* Balances + Minimum-Transfer Debt Simplifier */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Minimum-transfer settlement plan
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically simplifies messy group IOUs into the fewest payments possible.
            </p>
          </div>

          {transfers.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
              {trip.expenses.length === 0
                ? 'Log your first group bill to calculate who owes whom.'
                : 'Everyone is completely settled up.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {transfers.map((tr) => (
                <div
                  key={`${tr.fromId}-${tr.toId}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{tr.fromName}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-semibold text-slate-900">{tr.toName}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold tabular-nums text-slate-900">
                      {formatMoney(tr.amount, trip.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onRecordSettlement(tr.fromId, tr.toId, tr.amount, 'UPI / Transfer');
                        onNotify(`Marked ${tr.fromName} → ${tr.toName} as settled`);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Settle
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100">
            <h4 className="text-xs font-semibold text-slate-600 mb-2">
              Individual balances
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-100">
                    <th className="py-2 font-medium">Traveller</th>
                    <th className="py-2 font-medium text-right">Paid</th>
                    <th className="py-2 font-medium text-right">Share</th>
                    <th className="py-2 font-medium text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {balances.map((b) => (
                    <tr key={b.travellerId}>
                      <td className="py-2 font-medium text-slate-900">{b.name}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                        {formatMoney(b.paid, trip.currency)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-600">
                        {formatMoney(b.owed, trip.currency)}
                      </td>
                      <td
                        className={`py-2 text-right font-mono font-semibold tabular-nums ${
                          b.net > 0.5
                            ? 'text-teal-700'
                            : b.net < -0.5
                            ? 'text-rose-600'
                            : 'text-slate-500'
                        }`}
                      >
                        {b.net > 0.5 ? '+' : ''}
                        {formatMoney(b.net, trip.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Category breakdown */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Spending by category</h3>
          <div className="space-y-3">
            {EXPENSE_CATEGORIES.map((cat) => {
              const spent = catTotals[cat.key];
              const pct = totalSpent > 0 ? Math.round((spent / totalSpent) * 100) : 0;
              return (
                <div key={cat.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-700 font-medium">{cat.label}</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatMoney(spent, trip.currency)}{' '}
                      <span className="text-slate-400">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-700 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Expense Ledger Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">Expense ledger</h3>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
          >
            <option value="all">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No expenses logged yet. Click <strong>Log expense</strong> to add hotels, fuel, food, or tickets.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/70">
                  <th className="py-2.5 px-5 font-medium">Expense</th>
                  <th className="py-2.5 px-3 font-medium">Paid by</th>
                  <th className="py-2.5 px-3 font-medium">Split</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-5">
                      <p className="font-medium text-slate-900">{e.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {EXPENSE_CATEGORIES.find((c) => c.key === e.category)?.label}
                        {e.day ? ` · Day ${e.day}` : ''} · {e.date}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-slate-700">
                      {nameById[e.paidById] ?? 'Unknown'}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-500 capitalize">
                      {e.splitMode} · {e.participants.length} people
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatMoney(e.amount, trip.currency)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteExpense(e.id)}
                        aria-label={`Delete ${e.title}`}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Log Expense Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Log group expense</h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="p-6 overflow-y-auto thin-scroll space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Description *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Highway dinner, Hotel check-in, Fuel refill"
                  className="w-full h-10 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Amount ({getCurrencySymbol(trip.currency)}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full h-10 px-2.5 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Paid by
                  </label>
                  <select
                    value={paidById}
                    onChange={(e) => setPaidById(e.target.value)}
                    className="w-full h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
                  >
                    {trip.travellers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Day
                  </label>
                  <select
                    value={day}
                    onChange={(e) => setDay(Number(e.target.value))}
                    className="w-full h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
                  >
                    {Array.from({ length: trip.totalDays }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        Day {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-9 px-2 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Split mode */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  How should this be split?
                </label>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['equal', 'exact', 'percent', 'shares'] as SplitMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSplitMode(mode)}
                      className={`py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                        splitMode === mode
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subset participant selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-600">
                    Split between ({participants.length}/{trip.travellers.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setParticipants(trip.travellers.map((t) => t.id))
                    }
                    className="text-[11px] text-teal-700 hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto thin-scroll border border-slate-200 rounded-lg p-2">
                  {trip.travellers.map((t) => {
                    const checked = participants.includes(t.id);
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-slate-50"
                      >
                        <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleParticipant(t.id)}
                            className="accent-teal-700"
                          />
                          {t.name}
                        </label>
                        {checked && splitMode !== 'equal' && (
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder={
                              splitMode === 'percent'
                                ? '%'
                                : splitMode === 'shares'
                                ? '1'
                                : getCurrencySymbol(trip.currency)
                            }
                            value={customSplitVals[t.id] ?? ''}
                            onChange={(e) =>
                              setCustomSplitVals((prev) => ({
                                ...prev,
                                [t.id]: e.target.value,
                              }))
                            }
                            className="w-24 h-7 px-2 border border-slate-200 rounded text-xs font-mono text-right tabular-nums"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Receipt note, UPI ref, or breakdown"
                  className="w-full h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  Save expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
