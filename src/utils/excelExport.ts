import ExcelJS from 'exceljs';
import { EXPENSE_CATEGORIES, type Trip } from '../types/trip';
import {
  computeBalances,
  computeIndividualSummaries,
  getCurrencySymbol,
  roundCurrency,
  slugify,
} from './finance';

// Wayline visual palette (ARGB hex for ExcelJS)
const COLORS = {
  slate900: 'FF0F172A',
  slate800: 'FF1E293B',
  slate700: 'FF334155',
  slate600: 'FF475569',
  slate500: 'FF64748B',
  slate200: 'FFE2E8F0',
  slate100: 'FFF1F5F9',
  slate50: 'FFF8FAFC',
  teal800: 'FF115E59',
  teal700: 'FF0F766E',
  teal100: 'FFCCFBF1',
  teal50: 'FFF0FDFA',
  rose700: 'FFBE123C',
  rose50: 'FFFFF1F2',
  amber800: 'FF92400E',
  amber50: 'FFFFFBEB',
  white: 'FFFFFFFF',
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.slate200 } },
  left: { style: 'thin', color: { argb: COLORS.slate200 } },
  bottom: { style: 'thin', color: { argb: COLORS.slate200 } },
  right: { style: 'thin', color: { argb: COLORS.slate200 } },
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: COLORS.teal700 } },
  bottom: { style: 'double', color: { argb: COLORS.teal700 } },
  left: { style: 'thin', color: { argb: COLORS.slate200 } },
  right: { style: 'thin', color: { argb: COLORS.slate200 } },
};

function colLetter(index1Based: number): string {
  let n = index1Based;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function getCurrencyFormat(code: string): string {
  if (code === 'INR') return '"₹"#,##0.00';
  if (code === 'USD') return '"$"#,##0.00';
  if (code === 'EUR') return '"€"#,##0.00';
  if (code === 'GBP') return '"£"#,##0.00';
  if (code === 'JPY') return '"¥"#,##0';
  const sym = getCurrencySymbol(code).trim();
  return `"${sym}"#,##0.00`;
}

function applyBanner(
  ws: ExcelJS.Worksheet,
  lastCol: number,
  title: string,
  subtitle: string
): void {
  ws.mergeCells(1, 1, 1, lastCol);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: COLORS.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slate900 } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(2, 1, 2, lastCol);
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { name: 'Calibri', size: 10, color: { argb: COLORS.teal100 } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.teal800 } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 10;
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number, bg = COLORS.slate800): void {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  }
}

/**
 * Generates and downloads a professionally formatted Excel workbook (.xlsx)
 * containing the Individual Expense Summary Matrix with dynamic Excel formulas
 * and currency formatting.
 */
export async function downloadExpensesExcel(trip: Trip): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Wayline';
  wb.created = new Date();
  wb.modified = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const numFmt = getCurrencyFormat(trip.currency);
  const nameById: Record<string, string> = {};
  for (const t of trip.travellers) nameById[t.id] = t.name;

  const catLabelByKey: Record<string, string> = {};
  for (const c of EXPENSE_CATEGORIES) catLabelByKey[c.key] = c.label;

  // Chronological order for cleaner spreadsheet auditing
  const orderedExpenses = [...trip.expenses].sort((a, b) => {
    const dayDiff = (a.day ?? 0) - (b.day ?? 0);
    if (dayDiff !== 0) return dayDiff;
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const balances = computeBalances(trip.travellers, trip.expenses, trip.settlements);
  const summaries = computeIndividualSummaries(trip.travellers, trip.expenses, balances);
  const totalSpent = roundCurrency(trip.expenses.reduce((s, e) => s + e.amount, 0));
  const generatedStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const subtitle = `${trip.name}  ·  ${trip.totalDays} days  ·  ${trip.travellers.length} traveller${trip.travellers.length === 1 ? '' : 's'}  ·  Currency: ${trip.currency}  ·  Generated ${generatedStr}`;

  const matrixSheet = wb.addWorksheet('Individual Expense Summary', {
    properties: { tabColor: { argb: COLORS.slate900 } },
  });

  // =========================================================================
  // Individual Expense Summary (Matrix: Expenses × Travellers)
  // =========================================================================
  const matrixCols = 4 + trip.travellers.length + 1; // Date, Day, Expense, Category, ...travellers, Row Total
  applyBanner(
    matrixSheet,
    matrixCols,
    'Individual Expense Summary (Payer Matrix)',
    `${subtitle}  ·  Each row credits the traveller who paid for that expense`
  );

  const mHeaderRow = 4;
  const mFirstDataRow = 5;
  const mLastDataRow =
    orderedExpenses.length > 0 ? mFirstDataRow + orderedExpenses.length - 1 : mFirstDataRow;

  const mHeader = matrixSheet.getRow(mHeaderRow);
  mHeader.getCell(1).value = 'Date';
  mHeader.getCell(2).value = 'Day';
  mHeader.getCell(3).value = 'Expense';
  mHeader.getCell(4).value = 'Category';
  trip.travellers.forEach((t, idx) => {
    mHeader.getCell(5 + idx).value = t.name;
  });
  mHeader.getCell(matrixCols).value = 'Row Total';
  styleHeaderRow(mHeader, matrixCols);

  if (trip.travellers.length > 0) {
    // Highlight individual traveller column headers in Wayline teal
    trip.travellers.forEach((_, idx) => {
      const cell = mHeader.getCell(5 + idx);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.teal700 } };
    });
  }

  const firstTravellerColLetter = colLetter(5);
  const lastTravellerColLetter = colLetter(4 + trip.travellers.length);

  if (orderedExpenses.length === 0) {
    const emptyRow = matrixSheet.getRow(mFirstDataRow);
    matrixSheet.mergeCells(mFirstDataRow, 1, mFirstDataRow, matrixCols);
    const ec = emptyRow.getCell(1);
    ec.value = 'No expenses recorded yet.';
    ec.font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.slate500 } };
    ec.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyRow.height = 24;
  } else {
    orderedExpenses.forEach((exp, idx) => {
      const rNum = mFirstDataRow + idx;
      const row = matrixSheet.getRow(rNum);
      row.getCell(1).value = exp.date;
      row.getCell(2).value = exp.day ? `Day ${exp.day}` : '';
      row.getCell(3).value = exp.title;
      row.getCell(4).value = catLabelByKey[exp.category] ?? exp.category;

      const bg = idx % 2 === 1 ? COLORS.slate50 : COLORS.white;
      for (let c = 1; c <= 4; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Calibri', size: 10, color: { argb: COLORS.slate900 } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.border = THIN_BORDER;
        cell.alignment = { vertical: 'middle', horizontal: c === 2 ? 'center' : 'left' };
      }

      trip.travellers.forEach((t, tIdx) => {
        const c = 5 + tIdx;
        const val = exp.paidById === t.id ? roundCurrency(exp.amount) : 0;
        const cell = row.getCell(c);
        cell.value = val;
        cell.numFmt = numFmt;
        cell.border = THIN_BORDER;
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        if (val > 0) {
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.teal800 } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.teal50 } };
        } else {
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        }
      });

      const rtCell = row.getCell(matrixCols);
      rtCell.value =
        trip.travellers.length > 0
          ? {
              formula: `SUM(${firstTravellerColLetter}${rNum}:${lastTravellerColLetter}${rNum})`,
              result: roundCurrency(exp.amount),
            }
          : roundCurrency(exp.amount);
      rtCell.numFmt = numFmt;
      rtCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.slate900 } };
      rtCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slate100 } };
      rtCell.border = THIN_BORDER;
      rtCell.alignment = { vertical: 'middle', horizontal: 'right' };
      row.height = 20;
    });
  }

  // Highlighted TOTAL row with automatic SUM formulas for EVERY traveller column
  const mTotalRowNum = mLastDataRow + 1;
  const mtRow = matrixSheet.getRow(mTotalRowNum);
  mtRow.height = 26;
  matrixSheet.mergeCells(mTotalRowNum, 1, mTotalRowNum, 4);
  mtRow.getCell(1).value = 'TOTAL PAID PER TRAVELLER';

  trip.travellers.forEach((t, tIdx) => {
    const c = 5 + tIdx;
    const colL = colLetter(c);
    const tTotal = summaries.find((s) => s.travellerId === t.id)?.totalPaid ?? 0;
    const cell = mtRow.getCell(c);
    cell.value =
      orderedExpenses.length > 0
        ? { formula: `SUM(${colL}${mFirstDataRow}:${colL}${mLastDataRow})`, result: tTotal }
        : 0;
    cell.numFmt = numFmt;
  });

  const mGrandColL = colLetter(matrixCols);
  mtRow.getCell(matrixCols).value =
    orderedExpenses.length > 0
      ? { formula: `SUM(${mGrandColL}${mFirstDataRow}:${mGrandColL}${mLastDataRow})`, result: totalSpent }
      : 0;
  mtRow.getCell(matrixCols).numFmt = numFmt;

  for (let c = 1; c <= matrixCols; c++) {
    const cell = mtRow.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: c >= 5 && c < matrixCols ? COLORS.teal100 : COLORS.amber50 },
    };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.slate900 } };
    cell.border = TOTAL_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: c >= 5 ? 'right' : 'left', indent: c === 1 ? 1 : 0 };
  }

  // Secondary row: Transactions paid count per traveller
  const mCountRowNum = mTotalRowNum + 1;
  const mcRow = matrixSheet.getRow(mCountRowNum);
  mcRow.height = 20;
  matrixSheet.mergeCells(mCountRowNum, 1, mCountRowNum, 4);
  mcRow.getCell(1).value = 'Transactions Paid (count)';
  trip.travellers.forEach((t, tIdx) => {
    const c = 5 + tIdx;
    const colL = colLetter(c);
    const cnt = summaries.find((s) => s.travellerId === t.id)?.transactionCount ?? 0;
    mcRow.getCell(c).value =
      orderedExpenses.length > 0
        ? { formula: `COUNTIF(${colL}${mFirstDataRow}:${colL}${mLastDataRow},">0")`, result: cnt }
        : 0;
    mcRow.getCell(c).numFmt = '0';
  });
  mcRow.getCell(matrixCols).value =
    orderedExpenses.length > 0
      ? { formula: `SUM(${firstTravellerColLetter}${mCountRowNum}:${lastTravellerColLetter}${mCountRowNum})`, result: orderedExpenses.length }
      : 0;
  mcRow.getCell(matrixCols).numFmt = '0';
  for (let c = 1; c <= matrixCols; c++) {
    const cell = mcRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slate50 } };
    cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.slate700 } };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: c >= 5 ? 'right' : 'left', indent: c === 1 ? 1 : 0 };
  }

  const mColWidths: Array<{ width: number }> = [
    { width: 13 }, // Date
    { width: 9 },  // Day
    { width: 28 }, // Expense
    { width: 22 }, // Category
  ];
  trip.travellers.forEach((t) => {
    mColWidths.push({ width: Math.max(15, Math.min(24, t.name.length + 6)) });
  });
  mColWidths.push({ width: 16 }); // Row Total
  matrixSheet.columns = mColWidths;
  matrixSheet.views = [{ state: 'frozen', xSplit: 4, ySplit: mHeaderRow }];
  matrixSheet.autoFilter = {
    from: { row: mHeaderRow, column: 1 },
    to: { row: mLastDataRow, column: matrixCols },
  };

  // Write and trigger browser download
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugify(trip.name)}-expenses.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
