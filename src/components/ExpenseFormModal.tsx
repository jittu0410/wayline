import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Trash2,
  X,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
  type ExpenseReceipt,
  type Trip,
} from '../types/trip';
import { getCurrencySymbol, roundCurrency } from '../utils/finance';
import { todayIso } from '../utils/storage';

interface ExpenseFormModalProps {
  open: boolean;
  trip: Trip;
  initialExpense?: Expense | null;
  defaultPaidById?: string;
  lockPayer?: boolean;
  onClose: () => void;
  onSave: (
    payload: Omit<Expense, 'id' | 'createdAt'>,
    editingExpenseId?: string
  ) => void;
}

const MAX_PDF_BYTES = 1024 * 1024; // 1 MB
const MAX_IMAGE_DIM = 1280;

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

export function ExpenseFormModal({
  open,
  trip,
  initialExpense,
  defaultPaidById,
  lockPayer = false,
  onClose,
  onSave,
}: ExpenseFormModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [paidById, setPaidById] = useState('');
  const [date, setDate] = useState(todayIso());
  const [day, setDay] = useState(1);
  const [notes, setNotes] = useState('');
  const [receipt, setReceipt] = useState<ExpenseReceipt | undefined>(undefined);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isEditing = Boolean(initialExpense);
  const symbol = getCurrencySymbol(trip.currency);

  // Initialize / reset form whenever modal opens or target expense changes
  useEffect(() => {
    if (!open) return;
    submittingRef.current = false;
    setFormError(null);
    setReceiptError(null);

    if (initialExpense) {
      setTitle(initialExpense.title);
      setAmount(String(initialExpense.amount));
      setCategory(initialExpense.category);
      setPaidById(
        trip.travellers.some((t) => t.id === initialExpense.paidById)
          ? initialExpense.paidById
          : trip.travellers[0]?.id ?? ''
      );
      setDate(initialExpense.date || todayIso());
      setDay(initialExpense.day ?? 1);
      setNotes(initialExpense.notes ?? '');
      setReceipt(initialExpense.receipt);
    } else {
      const preferredPayer =
        defaultPaidById && trip.travellers.some((t) => t.id === defaultPaidById)
          ? defaultPaidById
          : trip.travellers[0]?.id ?? '';
      setTitle('');
      setAmount('');
      setCategory('food');
      setPaidById(preferredPayer);
      setDate(todayIso());
      setDay(1);
      setNotes('');
      setReceipt(undefined);
    }
  }, [open, initialExpense, defaultPaidById, trip.travellers]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const payerName = useMemo(
    () => trip.travellers.find((t) => t.id === paidById)?.name ?? 'Traveller',
    [trip.travellers, paidById]
  );

  const numAmount = Number(amount);
  const hasValidAmount = Number.isFinite(numAmount) && numAmount > 0;

  const handleReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReceiptError(null);

    const isImg = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf';
    if (!isImg && !isPdf) {
      setReceiptError('Please attach an image (JPG, PNG, WebP) or PDF receipt.');
      return;
    }
    if (isPdf && file.size > MAX_PDF_BYTES) {
      setReceiptError('PDF receipts must be under 1 MB.');
      return;
    }

    setUploadingReceipt(true);
    try {
      const dataUrl = isImg
        ? await compressImageToDataUrl(file)
        : await readFileAsDataUrl(file);
      setReceipt({
        name: file.name,
        type: isImg ? 'image/jpeg' : file.type,
        dataUrl,
        size: Math.round((dataUrl.length * 3) / 4),
      });
    } catch {
      setReceiptError('Could not process that receipt file.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Please enter an expense description.');
      return;
    }
    if (!hasValidAmount) {
      setFormError('Please enter an amount greater than 0.');
      return;
    }
    const payer = paidById || trip.travellers[0]?.id;
    if (!payer) {
      setFormError('Add at least one traveller before logging expenses.');
      return;
    }

    submittingRef.current = true;

    onSave(
      {
        title: trimmedTitle,
        amount: roundCurrency(numAmount),
        category,
        paidById: payer,
        date: date || todayIso(),
        day: Math.max(1, Math.min(trip.totalDays, day)),
        splitMode: 'equal',
        participants: [payer],
        splits: [{ travellerId: payer, value: 0 }],
        notes: notes.trim() || undefined,
        receipt,
      },
      initialExpense?.id
    );
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isEditing
                ? 'Edit expense'
                : lockPayer
                ? `Log expense for ${payerName}`
                : 'Log expense'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isEditing
                ? 'Updates sync immediately with individual views, total trip expenditure, and Excel exports.'
                : lockPayer
                ? `Automatically recorded under ${payerName}'s expenses.`
                : 'Assign who paid for this expense.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="p-5 sm:p-6 overflow-y-auto thin-scroll space-y-4 flex-1"
        >
          {/* Step 1: Clear Expense Owner / Paid By */}
          {lockPayer ? (
            <div className="bg-teal-50/70 border border-teal-200/80 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      trip.travellers.find((t) => t.id === paidById)?.color ?? '#0F766E',
                  }}
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-teal-800 uppercase tracking-wide">
                    Paid by
                  </p>
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {payerName}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 bg-white border border-teal-200 px-2.5 py-1 rounded-md shrink-0">
                <Check className="w-3 h-3" />
                Auto-selected
              </span>
            </div>
          ) : (
            <div className="bg-teal-50/60 border border-teal-200/70 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-teal-900">
                  Who paid for this? (Expense owner)
                </label>
                <span className="text-[11px] text-teal-700 font-medium">
                  {payerName}&apos;s list
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {trip.travellers.map((t) => {
                  const selected = t.id === paidById;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setPaidById(t.id);
                        setFormError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-teal-400'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: selected ? '#2DD4BF' : t.color }}
                      />
                      {t.name}
                      {selected && <Check className="w-3 h-3 ml-0.5" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 2: Expense details */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Expense description *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setFormError(null);
                }}
                placeholder="e.g., FASTag toll, Highway lunch, Fuel refill, Hotel stay"
                className="w-full h-10 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Amount ({symbol}) *
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="any"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="0.00"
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

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Trip day
                </label>
                <select
                  value={day}
                  onChange={(e) => setDay(Number(e.target.value))}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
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
                  className="w-full h-9 px-2.5 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>
          </div>

          {/* Notes & Receipt attachment */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="UPI ref, bill number, or remark"
                className="w-full h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Receipt attachment (optional)
              </label>
              {receipt ? (
                <div className="flex items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {receipt.type.startsWith('image/') ? (
                      <img
                        src={receipt.dataUrl}
                        alt={receipt.name}
                        className="w-10 h-10 object-cover rounded border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded bg-white border border-slate-200 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 text-slate-600" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {receipt.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {receipt.type.startsWith('image/') ? (
                          <span className="inline-flex items-center gap-1">
                            <ImageIcon className="w-3 h-3" /> Compressed image
                          </span>
                        ) : (
                          'PDF receipt'
                        )}{' '}
                        · {Math.max(1, Math.round(receipt.size / 1024))} KB
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReceipt(undefined)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label="Remove receipt"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingReceipt}
                  onClick={() => fileRef.current?.click()}
                  className="w-full h-10 px-3 border border-dashed border-slate-300 hover:border-teal-600 hover:bg-teal-50/40 rounded-lg text-xs text-slate-600 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  {uploadingReceipt ? 'Attaching receipt…' : 'Attach receipt photo or PDF'}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={handleReceiptChange}
              />
              {receiptError && (
                <p className="text-[11px] text-rose-600 mt-1">{receiptError}</p>
              )}
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2 px-3 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadingReceipt}
              className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              {isEditing ? 'Save changes' : `Save to ${payerName}'s expenses`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
