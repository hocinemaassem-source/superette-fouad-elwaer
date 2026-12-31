import { describe, it, expect, vi } from 'vitest';
import { UTF8_BOM, buildCsvContent, generateReportCsv } from '../services/exportCsv';
import {
  buildActivityFeed,
  countUrgentLowStock,
  filterActivityFeed,
} from '../features/dashboard/dashboardUtils';
import { CREDIT_TX_TYPES } from '../config/appConfig';

describe('Ticket 4 — Owner Dashboard, UTF-8 BOM CSV Export & Packaging', () => {
  it('generates UTF-8 with BOM CSV with clean Arabic headers and RFC-4180 escaping', () => {
    const csv = buildCsvContent(
      ['الاسم', 'ملاحظة'],
      [['كريم بن يوسف', 'سلعة, "مهم"']]
    );
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain('الاسم,ملاحظة');
    expect(csv).toContain('"سلعة, ""مهم"""');
  });

  it('generates all 5 Owner CSV reports (comprehensive, credits, suppliers, expenses, shifts)', () => {
    const now = new Date(2026, 6, 15, 10, 0, 0);
    const dataset = {
      customers: [{ fullName: 'أمين', phone: '0555123456', currentBalance: 3000, creditLimit: 5000 }],
      transactions: [{ id: 't1', customerName: 'أمين', type: CREDIT_TX_TYPES.DEBT, amount: 3000, staffName: 'أحمد', createdAt: now }],
      invoices: [{ id: 'i1', supplierName: 'موزع الحليب', totalAmount: 15000, paidAmount: 10000, remainingDebt: 5000, createdByName: 'أحمد', createdAt: now }],
      expenses: [{ id: 'e1', category: 'خبز', amount: 1200, staffName: 'أحمد', createdAt: now }],
      shiftClosings: [{ id: 's1', cashInDrawer: 40000, todaysCreditPayments: 5000, todaysSupplierPaid: 10000, todaysExpenses: 1200, netShiftBalance: 33800, createdByName: 'أحمد', createdAt: now }],
    };

    for (const reportType of ['comprehensive', 'credits', 'suppliers', 'expenses', 'shifts']) {
      const result = generateReportCsv({ reportType, ...dataset });
      expect(result.csv.startsWith(UTF8_BOM)).toBe(true);
      expect(result.filename.endsWith('.csv')).toBe(true);
      expect(result.rowCount).toBeGreaterThan(0);
    }
  });

  it('merges chronological activity feed and filters by today/week/month and staff name', () => {
    const today = new Date(2026, 6, 15, 15, 0, 0);
    const threeDaysAgo = new Date(2026, 6, 12, 10, 0, 0);
    const tenDaysAgo = new Date(2026, 6, 5, 10, 0, 0);

    const feed = buildActivityFeed({
      transactions: [
        { id: 't1', customerName: 'أمين', type: CREDIT_TX_TYPES.PAYMENT, amount: 1000, staffName: 'أحمد', createdAt: today },
      ],
      invoices: [
        { id: 'i1', supplierName: 'موزع', totalAmount: 9000, createdByName: 'سعيد', createdAt: threeDaysAgo },
      ],
      expenses: [
        { id: 'e1', category: 'كهرباء', amount: 4000, staffName: 'أحمد', createdAt: tenDaysAgo },
      ],
      shiftClosings: [],
    });

    expect(feed[0].id).toBe('tx-t1');
    expect(filterActivityFeed(feed, { range: 'today', referenceDate: today })).toHaveLength(1);
    expect(filterActivityFeed(feed, { range: 'week', referenceDate: today })).toHaveLength(2);
    expect(filterActivityFeed(feed, { range: 'month', referenceDate: today })).toHaveLength(3);
    expect(
      filterActivityFeed(feed, { range: 'month', staffName: 'سعيد', referenceDate: today })
    ).toHaveLength(1);
  });

  it('counts unresolved urgent low-stock items accurately', () => {
    expect(
      countUrgentLowStock([
        { id: '1', urgency: 'عاجل', resolved: false },
        { id: '2', urgency: 'عادي', resolved: false },
        { id: '3', urgency: 'عاجل', resolved: true },
      ])
    ).toBe(1);
  });
});
