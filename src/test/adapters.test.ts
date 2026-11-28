import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import {
  UnsupportedAdapterError,
  parseStatementFile,
} from '../core';

describe('Source adapters (PhonePe CSV/Excel & GPay stub)', () => {
  it('parses PhonePe CSV with tolerant headers and skips ATM/cash withdrawals', async () => {
    const csv = [
      'Account Statement - Synthetic',
      'Date,Time,Transaction Details,Transaction ID,UTR,Transaction Type,Credit/debit instrument,Amount',
      'Nov 03 2026,02:32 pm,Paid to Swiggy,T26110301,UTR5001,DEBIT,HDFC Bank XX1234,"₹240.00"',
      '04-11-2026,11:00,ATM Cash Withdrawal,T26110401,UTR5002,DEBIT,HDFC Bank XX1234,"₹2,000.00"',
      '2026-11-05,18:15,Received from Netstratum,T26110501,UTR5003,CREDIT,HDFC Bank XX1234,15000',
    ].join('\n');

    const res = await parseStatementFile({
      fileName: 'PhonePe_Statement_Nov2026.csv',
      bytes: new TextEncoder().encode(csv),
    });

    expect(res.origin).toBe('phonepe');
    expect(res.skippedCashCount).toBe(1);
    expect(res.transactions).toHaveLength(2);
    expect(res.transactions[0].date).toBe('2026-11-03');
    expect(res.transactions[0].time).toBe('14:32');
    expect(res.transactions[0].amount).toBe(240);
    expect(res.transactions[0].type).toBe('expense');
    expect(res.transactions[1].type).toBe('income');
  });

  it('parses PhonePe Excel (.xlsx) statements', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Statement');
    ws.addRow(['Transaction Date', 'Transaction Time', 'Details', 'Txn ID', 'UTR No', 'Type', 'Paid By', 'Amount (INR)']);
    ws.addRow(['2026-11-06', '09:45', 'Paid to Spotify', 'T26110601', 'UTR6001', 'DEBIT', 'HDFC-UPI', 119]);
    const buf = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);

    const res = await parseStatementFile({
      fileName: 'phonepe-nov.xlsx',
      bytes: buf,
    });

    expect(res.transactions).toHaveLength(1);
    expect(res.transactions[0].utr).toBe('UTR6001');
    expect(res.transactions[0].amount).toBe(119);
  });

  it('throws clear message for GPay stub adapter', async () => {
    await expect(
      parseStatementFile({
        fileName: 'gpay_export.csv',
        bytes: new TextEncoder().encode('Date,Amount\n2026-11-01,100'),
      })
    ).rejects.toThrowError(UnsupportedAdapterError);

    await expect(
      parseStatementFile({
        fileName: 'gpay_export.csv',
        bytes: new TextEncoder().encode('Date,Amount\n2026-11-01,100'),
      })
    ).rejects.toThrow('GPay format not supported yet');
  });
});
