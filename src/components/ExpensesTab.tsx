import { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseReceipt,
  type Trip,
} from '../types/trip';
import { downloadExpensesExcel } from '../utils/excelExport';
import {
  computeCategoryTotals,
  formatMoney,
  getExpenseBreakdownText,
  getUniqueParticipants,
  roundCurrency,
} from '../utils/finance';
import { ExpenseFormModal } from './ExpenseFormModal';

interface ExpensesTabProps {
  trip: Trip;
  onAddExpense: (expense: Omit<Expense, 'id' | 'createdAt'>) => void;
  onUpdateExpense: (id: string, expense: Omit<Expense, 'id' | 'createdAt'>) => void;
  onDeleteExpense: (id: string) => void;
  onNotify: (msg: string) => void;
}

type SortKey = 'newest' | 'oldest' | 'amount_desc' | 'day_asc';

export function ExpensesTab({
  trip,
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onNotify,
}: ExpensesTabProps) {
  // Always select a specific traveller (defaults to the first traveller in the trip)
  const [selectedView, setSelectedView] = useState<string>(
    trip.travellers[0]?.id ?? ''
  );

  // Ledger filters & sort
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [expandedExpenseId, setExpandedExpenseId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<{
    title: string;
    receipt: ExpenseReceipt;
  } | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Keep activeTravellerId valid if travellers change
  const activeTravellerId = trip.travellers.some((t) => t.id === selectedView)
    ? selectedView
    : trip.travellers[0]?.id ?? '';

  const nameById = useMemo(() => {
    const rec: Record<string, string> = {};
    trip.travellers.forEach((t) => (rec[t.id] = t.name));
    return rec;
  }, [trip.travellers]);

  const colorById = useMemo(() => {
    const rec: Record<string, string> = {};
    trip.travellers.forEach((t) => (rec[t.id] = t.color));
    return rec;
  }, [trip.travellers]);

  // Individual spending stats computed strictly from actual recorded transactions
  const individualSpending = useMemo(() => {
    return trip.travellers.map((t) => {
      const owned = trip.expenses.filter((e) => e.paidById === t.id);
      const totalPaid = roundCurrency(
        owned.reduce((sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0), 0)
      );
      return {
        travellerId: t.id,
        name: t.name,
        color: t.color,
        totalPaid,
        transactionCount: owned.length,
        categoryTotals: computeCategoryTotals(owned),
      };
    });
  }, [trip.travellers, trip.expenses]);

  const activeSummary = useMemo(
    () =>
      individualSpending.find((s) => s.travellerId === activeTravellerId) ??
      individualSpending[0] ??
      null,
    [activeTravellerId, individualSpending]
  );

  // Combined trip expenditure = sum of every traveller's recorded expenses
  const totalTripExpenditure = useMemo(
    () =>
      roundCurrency(
        trip.expenses.reduce(
          (sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0),
          0
        )
      ),
    [trip.expenses]
  );

  const activeCatTotals = activeSummary
    ? activeSummary.categoryTotals
    : computeCategoryTotals([]);
  const activeCatDenominator = activeSummary ? activeSummary.totalPaid : 0;

  const scopedExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = trip.expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (dayFilter !== 'all' && String(e.day ?? '') !== dayFilter) return false;
      if (q) {
        const payer = (nameById[e.paidById] ?? '').toLowerCase();
        const titleMatch = e.title.toLowerCase().includes(q);
        const notesMatch = (e.notes ?? '').toLowerCase().includes(q);
        const payerMatch = payer.includes(q);
        if (!titleMatch && !notesMatch && !payerMatch) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === 'amount_desc') return b.amount - a.amount;
      if (sortBy === 'day_asc') {
        const dDiff = (a.day ?? 999) - (b.day ?? 999);
        if (dDiff !== 0) return dDiff;
        return a.date.localeCompare(b.date);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [trip.expenses, categoryFilter, dayFilter, searchQuery, sortBy, nameById]);

  const filteredSum = useMemo(
    () => roundCurrency(scopedExpenses.reduce((s, e) => s + e.amount, 0)),
    [scopedExpenses]
  );

  // Individual Expense Breakdown matrix (pure spending contribution, no settlement fields)
  const breakdownExpenses = useMemo(() => {
    return [...trip.expenses].sort((a, b) => {
      const dayDiff = (a.day ?? 999) - (b.day ?? 999);
      if (dayDiff !== 0) return dayDiff;
      const dateDiff = a.date.localeCompare(b.date);
      if (dateDiff !== 0) return dateDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [trip.expenses]);

  const breakdownTotalsByTraveller = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const t of trip.travellers) {
      totals[t.id] = 0;
    }
    for (const exp of breakdownExpenses) {
      if (exp.paidById in totals) {
        totals[exp.paidById] = roundCurrency(
          totals[exp.paidById] + (Number.isFinite(exp.amount) ? exp.amount : 0)
        );
      }
    }
    return totals;
  }, [trip.travellers, breakdownExpenses]);

  const breakdownGrandTotal = useMemo(
    () =>
      roundCurrency(
        trip.travellers.reduce(
          (sum, t) => sum + (breakdownTotalsByTraveller[t.id] ?? 0),
          0
        )
      ),
    [trip.travellers, breakdownTotalsByTraveller]
  );

  const openLogModal = (preferredPayerId?: string) => {
    setEditingExpense(null);
    if (preferredPayerId && trip.travellers.some((t) => t.id === preferredPayerId)) {
      setSelectedView(preferredPayerId);
    }
    setModalOpen(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExpense(exp);
    setModalOpen(true);
  };

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      await downloadExpensesExcel(trip);
      onNotify('Downloaded Excel expense workbook (.xlsx)');
    } catch {
      onNotify('Could not generate Excel workbook. Please try again.');
    } finally {
      setExportingExcel(false);
    }
  };

  const defaultModalPayer = activeTravellerId || trip.travellers[0]?.id;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Expenses
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Select any traveller to record or inspect their expenses inside one shared trip ledger.
          </p>
        </div>

        <button
          type="button"
          disabled={exportingExcel}
          onClick={() => void handleExportExcel()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
          {exportingExcel ? 'Building Excel…' : 'Export Excel'}
        </button>
      </div>

      {/* Prominent Total Trip Expenditure Summary Card (Always Visible) */}
      <section className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-300">
            TOTAL TRIP EXPENDITURE
          </p>
          <p className="text-3xl sm:text-4xl font-bold font-mono tabular-nums mt-1">
            {formatMoney(totalTripExpenditure, trip.currency)}
          </p>
          <p className="text-xs text-slate-300 mt-1.5 tabular-nums">
            {trip.expenses.length} recorded transaction
            {trip.expenses.length === 1 ? '' : 's'} across {trip.travellers.length}{' '}
            traveller{trip.travellers.length === 1 ? '' : 's'}
          </p>
        </div>

        {activeSummary && (
          <button
            type="button"
            onClick={() => openLogModal(activeSummary.travellerId)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-xs sm:text-sm font-semibold rounded-lg cursor-pointer transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            Log expense for {activeSummary.name}
          </button>
        )}
      </section>

      {/* Individual Traveller Selection Tabs (No "All Expenses") */}
      {trip.travellers.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center text-sm text-slate-500">
          Add travellers in the Crew tab to start logging individual expenses.
        </div>
      ) : (
        <div className="flex items-center gap-2 overflow-x-auto thin-scroll pb-1 -mx-1 px-1">
          {individualSpending.map((s) => {
            const active = activeTravellerId === s.travellerId;
            return (
              <button
                key={s.travellerId}
                type="button"
                onClick={() => setSelectedView(s.travellerId)}
                className={`shrink-0 inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-teal-400'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                  style={{ backgroundColor: active ? '#FFFFFF' : s.color }}
                />
                <div>
                  <p className="text-xs font-semibold leading-tight max-w-[150px] truncate">
                    {s.name}
                  </p>
                  <p
                    className={`text-[11px] font-mono tabular-nums leading-tight mt-0.5 ${
                      active ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {formatMoney(s.totalPaid, trip.currency)} · {s.transactionCount}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Traveller Personal Spending & Category Breakdown */}
      {activeSummary && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white border border-teal-200 rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeSummary.color }}
                />
                <span>{activeSummary.name}&apos;s personal spending</span>
              </div>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                {formatMoney(activeSummary.totalPaid, trip.currency)}
              </p>
              <p className="text-xs text-slate-500 tabular-nums">
                {activeSummary.transactionCount} transaction
                {activeSummary.transactionCount === 1 ? '' : 's'} paid by {activeSummary.name}
              </p>
            </div>

            <button
              type="button"
              onClick={() => openLogModal(activeSummary.travellerId)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Log expense for {activeSummary.name}
            </button>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              {activeSummary.name}&apos;s spending by category
            </h3>
            <div className="space-y-2.5">
              {EXPENSE_CATEGORIES.map((cat) => {
                const spent = activeCatTotals[cat.key];
                const pct =
                  activeCatDenominator > 0
                    ? Math.round((spent / activeCatDenominator) * 100)
                    : 0;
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
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: activeSummary.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Individual Expense Breakdown (Pure Spending Contribution Matrix) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Individual Expense Breakdown
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Spending contribution by traveller — each expense is listed exclusively under the person who paid. Click a traveller&apos;s name to view their expense history.
            </p>
          </div>
          <div className="text-left sm:text-right bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 shrink-0">
            <p className="text-[11px] text-slate-500 leading-tight">
              Overall group expenditure
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 leading-tight mt-0.5">
              {formatMoney(breakdownGrandTotal, trip.currency)}
            </p>
          </div>
        </div>

        {trip.travellers.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Add travellers in the Crew tab to build the breakdown table.
          </div>
        ) : breakdownExpenses.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-500">
              No expenses recorded yet. Each expense you log will appear here under the traveller who paid.
            </p>
            {activeSummary && (
              <button
                type="button"
                onClick={() => openLogModal(activeSummary.travellerId)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log expense for {activeSummary.name}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto thin-scroll">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="sticky left-0 z-10 bg-slate-50 py-3 px-5 text-left text-xs font-semibold text-slate-600 min-w-[200px] border-r border-slate-200/70">
                      Expense
                    </th>
                    {trip.travellers.map((t) => {
                      const isFocused = activeTravellerId === t.id;
                      return (
                        <th
                          key={t.id}
                          className={`py-3 px-4 text-right text-xs font-semibold min-w-[130px] whitespace-nowrap transition-colors ${
                            isFocused ? 'bg-teal-50 text-teal-900' : 'text-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedView(t.id)}
                            title={`Inspect ${t.name}'s complete expense history`}
                            className="inline-flex items-center gap-1.5 hover:text-teal-700 hover:underline cursor-pointer"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: t.color }}
                            />
                            <span>{t.name}</span>
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {breakdownExpenses.map((exp, idx) => {
                    const rowBg = idx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white';
                    const stickyBg = idx % 2 === 1 ? 'bg-slate-50' : 'bg-white';
                    const catLabel =
                      EXPENSE_CATEGORIES.find((c) => c.key === exp.category)?.label ??
                      exp.category;
                    return (
                      <tr key={exp.id} className={`${rowBg} hover:bg-slate-50`}>
                        <td
                          className={`sticky left-0 z-10 ${stickyBg} py-2.5 px-5 border-r border-slate-200/70`}
                        >
                          <p className="font-medium text-slate-900 text-sm">
                            {exp.title}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {catLabel}
                            {exp.day ? ` · Day ${exp.day}` : ''} · {exp.date}
                          </p>
                        </td>
                        {trip.travellers.map((t) => {
                          const paidByThis = exp.paidById === t.id;
                          const isFocused = activeTravellerId === t.id;
                          return (
                            <td
                              key={t.id}
                              className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                                paidByThis
                                  ? 'font-semibold text-teal-800 bg-teal-50/60'
                                  : isFocused
                                  ? 'text-slate-400 bg-teal-50/20'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatMoney(paidByThis ? exp.amount : 0, trip.currency)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-teal-700 bg-teal-50/80">
                    <td className="sticky left-0 z-10 bg-teal-50 py-3.5 px-5 text-xs font-bold tracking-wide text-slate-900 uppercase border-r border-teal-200/80">
                      TOTAL SPENT
                    </td>
                    {trip.travellers.map((t) => {
                      const colSum = breakdownTotalsByTraveller[t.id] ?? 0;
                      return (
                        <td
                          key={t.id}
                          className="py-3.5 px-4 text-right font-mono font-bold text-sm tabular-nums text-slate-900 whitespace-nowrap"
                        >
                          {formatMoney(colSum, trip.currency)}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="tabular-nums">
                {breakdownExpenses.length} expense
                {breakdownExpenses.length === 1 ? '' : 's'} · {trip.travellers.length}{' '}
                traveller{trip.travellers.length === 1 ? '' : 's'}
              </span>
              <span className="tabular-nums">
                Overall group expenditure:{' '}
                <strong className="font-mono font-bold text-slate-900">
                  {formatMoney(breakdownGrandTotal, trip.currency)}
                </strong>
              </span>
            </div>
          </>
        )}
      </section>

      {/* Overall Trip Expense Ledger (All Travellers) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Overall trip expense ledger
              </h3>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                Showing {scopedExpenses.length} transaction
                {scopedExpenses.length === 1 ? '' : 's'} · Total:{' '}
                <strong className="font-mono text-slate-800">
                  {formatMoney(filteredSum, trip.currency)}
                </strong>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-5 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, notes, or payer…"
                className="w-full h-8 pl-8 pr-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="sm:col-span-3 h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
            >
              <option value="all">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={dayFilter}
              onChange={(e) => setDayFilter(e.target.value)}
              className="sm:col-span-2 h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
            >
              <option value="all">All days</option>
              {Array.from({ length: trip.totalDays }, (_, i) => i + 1).map((d) => (
                <option key={d} value={String(d)}>
                  Day {d}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="sm:col-span-2 h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:border-teal-600"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="amount_desc">Highest amount</option>
              <option value="day_asc">Trip day order</option>
            </select>
          </div>
        </div>

        {scopedExpenses.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">
              {trip.expenses.length === 0
                ? 'No expenses logged yet. Add hotels, FASTag, fuel, food, or tickets to start tracking.'
                : 'No expenses match your current filters.'}
            </p>
            {activeSummary && trip.expenses.length === 0 && (
              <button
                type="button"
                onClick={() => openLogModal(activeSummary.travellerId)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Log expense for {activeSummary.name}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-100 bg-slate-50/70">
                    <th className="py-2.5 px-5 font-medium">Expense</th>
                    <th className="py-2.5 px-3 font-medium">Paid by</th>
                    <th className="py-2.5 px-3 font-medium">Split</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-4 font-medium w-24 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedExpenses.map((e) => {
                    const participants = getUniqueParticipants(e);
                    const expanded = expandedExpenseId === e.id;
                    const catLabel =
                      EXPENSE_CATEGORIES.find((c) => c.key === e.category)?.label ??
                      e.category;
                    return (
                      <tr key={e.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3 px-5">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-slate-900">{e.title}</p>
                            {e.receipt && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewReceipt({ title: e.title, receipt: e.receipt! })
                                }
                                title={`View receipt: ${e.receipt.name}`}
                                className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:text-teal-900 bg-teal-50 px-1.5 py-0.5 rounded cursor-pointer"
                              >
                                <Paperclip className="w-3 h-3" />
                                Receipt
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {catLabel}
                            {e.day ? ` · Day ${e.day}` : ''} · {e.date}
                          </p>
                          {e.notes && (
                            <p className="text-xs text-slate-600 mt-1 italic">
                              {e.notes}
                            </p>
                          )}
                          {expanded && (
                            <p className="text-[11px] text-slate-600 mt-1.5 bg-slate-100/80 rounded px-2.5 py-1.5">
                              <strong className="font-semibold">Shares:</strong>{' '}
                              {getExpenseBreakdownText(e, nameById, trip.currency)}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => setSelectedView(e.paidById)}
                            className="inline-flex items-center gap-1.5 text-slate-800 hover:text-teal-700 font-medium text-xs cursor-pointer"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: colorById[e.paidById] ?? '#64748B' }}
                            />
                            {nameById[e.paidById] ?? 'Unknown'}
                          </button>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-500">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedExpenseId((curr) => (curr === e.id ? null : e.id))
                            }
                            className="capitalize hover:text-teal-700 underline decoration-dotted cursor-pointer"
                          >
                            {e.splitMode} · {participants.length}{' '}
                            {participants.length === 1 ? 'person' : 'people'}
                          </button>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {formatMoney(e.amount, trip.currency)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === e.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteExpense(e.id);
                                  setConfirmDeleteId(null);
                                  onNotify(`Deleted "${e.title}"`);
                                }}
                                className="px-2 py-1 bg-rose-600 text-white text-[11px] font-medium rounded cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-slate-500 text-[11px] cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditModal(e)}
                                aria-label={`Edit ${e.title}`}
                                className="p-1 text-slate-400 hover:text-teal-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(e.id)}
                                aria-label={`Delete ${e.title}`}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {scopedExpenses.map((e) => {
                const participants = getUniqueParticipants(e);
                const catLabel =
                  EXPENSE_CATEGORIES.find((c) => c.key === e.category)?.label ??
                  e.category;
                const expanded = expandedExpenseId === e.id;
                return (
                  <div key={e.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 truncate">
                          {e.title}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {catLabel}
                          {e.day ? ` · Day ${e.day}` : ''} · {e.date}
                        </p>
                      </div>
                      <p className="font-mono font-bold text-sm tabular-nums text-slate-900 shrink-0">
                        {formatMoney(e.amount, trip.currency)}
                      </p>
                    </div>

                    {e.notes && (
                      <p className="text-xs text-slate-600 italic">{e.notes}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedView(e.paidById)}
                          className="inline-flex items-center gap-1.5 text-slate-800 font-medium cursor-pointer"
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: colorById[e.paidById] ?? '#64748B' }}
                          />
                          Paid by {nameById[e.paidById] ?? 'Unknown'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedExpenseId((curr) => (curr === e.id ? null : e.id))
                          }
                          className="text-slate-500 capitalize underline decoration-dotted cursor-pointer"
                        >
                          {e.splitMode} · {participants.length}
                        </button>
                        {e.receipt && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewReceipt({ title: e.title, receipt: e.receipt! })
                            }
                            className="inline-flex items-center gap-1 text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded cursor-pointer"
                          >
                            <Paperclip className="w-3 h-3" />
                            Receipt
                          </button>
                        )}
                      </div>

                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openEditModal(e)}
                          className="text-slate-500 hover:text-teal-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        {confirmDeleteId === e.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteExpense(e.id);
                              setConfirmDeleteId(null);
                              onNotify(`Deleted "${e.title}"`);
                            }}
                            className="px-2 py-0.5 bg-rose-600 text-white rounded text-[11px] font-medium cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(e.id)}
                            className="text-slate-400 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                        <strong className="font-semibold">Shares:</strong>{' '}
                        {getExpenseBreakdownText(e, nameById, trip.currency)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Create / Edit Expense Modal */}
      <ExpenseFormModal
        open={modalOpen}
        trip={trip}
        initialExpense={editingExpense}
        defaultPaidById={defaultModalPayer}
        lockPayer={!editingExpense}
        onClose={() => {
          setModalOpen(false);
          setEditingExpense(null);
        }}
        onSave={(payload, editingId) => {
          if (editingId) {
            onUpdateExpense(editingId, payload);
          } else {
            onAddExpense(payload);
          }
        }}
      />

      {/* Receipt Preview Modal */}
      {previewReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPreviewReceipt(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Receipt — {previewReceipt.title}
                </h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {previewReceipt.receipt.name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewReceipt.receipt.dataUrl}
                  download={previewReceipt.receipt.name}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewReceipt(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex items-center justify-center bg-slate-50 min-h-[260px]">
              {previewReceipt.receipt.type.startsWith('image/') ? (
                <img
                  src={previewReceipt.receipt.dataUrl}
                  alt={previewReceipt.receipt.name}
                  className="max-h-[70vh] w-auto rounded-lg shadow"
                />
              ) : (
                <div className="text-center space-y-3 py-10">
                  <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                  <p className="text-sm font-medium text-slate-700">
                    {previewReceipt.receipt.name}
                  </p>
                  <a
                    href={previewReceipt.receipt.dataUrl}
                    download={previewReceipt.receipt.name}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PDF receipt
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
