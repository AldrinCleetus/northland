import { describe, expect, it } from 'vitest';
import {
  applyRulesToTransaction,
  buildRuleFromTransaction,
  dedupeIncomingTransactions,
  DEFAULT_RECURRING_SEED,
  DEFAULT_SEED_RULES,
  Transaction,
} from '../core';
import { createSyntheticDataset } from './fixtures';

describe('Dedupe and possible-duplicate detection', () => {
  it('dedupes by UTR and by origin + txn_id without overwriting existing rows', () => {
    const ds = createSyntheticDataset();
    const existing = ds.transactions;

    const incoming: Transaction[] = [
      // Duplicate by UTR
      {
        id: 'utr:UTR1001',
        tags: ['finance', 'expense'],
        date: '2026-10-05',
        amount: 320,
        type: 'expense',
        name: 'SHOULD BE SKIPPED',
        category: 'Food',
        account: 'HDFC-UPI',
        origin: 'phonepe',
        txn_id: 'DIFFERENT_ID',
        utr: 'UTR1001',
        status: 'review',
      },
      // Duplicate by origin + txn_id (no UTR)
      {
        id: 'txnid:phonepe:T26102001',
        tags: ['finance', 'refund'],
        date: '2026-10-20',
        amount: 70,
        type: 'refund',
        name: 'DUP BY TXN ID',
        category: 'Food',
        account: 'HDFC-UPI',
        origin: 'phonepe',
        txn_id: 'T26102001',
        status: 'review',
      },
      // Same txn_id from different origin -> NOT a duplicate
      {
        id: 'txnid:gpay:T26102001',
        tags: ['finance', 'expense'],
        date: '2026-10-21',
        amount: 99,
        type: 'expense',
        name: 'Different Origin',
        category: 'Food',
        account: 'HDFC-UPI',
        origin: 'gpay',
        txn_id: 'T26102001',
        status: 'review',
      },
    ];

    const res = dedupeIncomingTransactions(existing, incoming);
    expect(res.skippedDuplicates).toHaveLength(2);
    expect(res.newRows).toHaveLength(1);
    expect(res.newRows[0].name).toBe('Different Origin');
  });

  it('flags no-ID existing rows matching on date + amount as possible_duplicate in review', () => {
    const ds = createSyntheticDataset();
    // Gadget EMI Payment is origin: notion, no utr, no txn_id, date: 2026-10-10, amount: 2000
    const incoming: Transaction[] = [
      {
        id: 'utr:UTR9999',
        tags: ['finance', 'expense'],
        date: '2026-10-10',
        amount: 2000,
        type: 'expense',
        name: 'HDFC Loan Payment',
        category: 'Debt',
        account: 'HDFC-UPI',
        origin: 'phonepe',
        txn_id: 'T9999',
        utr: 'UTR9999',
        status: 'review',
      },
    ];

    const res = dedupeIncomingTransactions(ds.transactions, incoming);
    expect(res.newRows).toHaveLength(0);
    expect(res.skippedDuplicates).toHaveLength(0);
    expect(res.possibleDuplicates).toHaveLength(1);
    expect(res.possibleDuplicates[0].status).toBe('review');
    expect(res.possibleDuplicates[0].reviewReason).toBe('possible_duplicate');
  });
});

describe('Rules engine (high / medium / review, transfers, credits)', () => {
  const ctx = {
    rules: DEFAULT_SEED_RULES,
    accounts: [{ name: 'HDFC-UPI', kind: 'bank' as const, instrument_match: 'HDFC' }],
    recurring: DEFAULT_RECURRING_SEED,
  };

  function makeTx(partial: Partial<Transaction>): Transaction {
    return {
      id: 'test:1',
      tags: ['finance', 'expense'],
      date: '2026-11-01',
      amount: 100,
      type: 'expense',
      name: 'Raw',
      category: 'Shopping',
      account: 'HDFC Bank',
      counterparty: 'RAW MERCHANT',
      origin: 'phonepe',
      status: 'review',
      ...partial,
    };
  }

  it('marks high confidence rules as auto and links recurring/debt', () => {
    const spotify = applyRulesToTransaction(makeTx({ counterparty: 'SPOTIFY INDIA', amount: 119 }), ctx);
    expect(spotify.status).toBe('auto');
    expect(spotify.name).toBe('Spotify Premium');
    expect(spotify.recurring).toBe('Spotify Premium');
    expect(spotify.account).toBe('HDFC-UPI');

    const ather = applyRulesToTransaction(makeTx({ counterparty: 'ATHER ENERGY', amount: 250 }), ctx);
    expect(ather.status).toBe('auto');
    expect(ather.category).toBe('EV Charging');
  });

  it('marks medium confidence rules as review', () => {
    const swiggy = applyRulesToTransaction(makeTx({ counterparty: 'SWIGGY INSTA', amount: 280 }), ctx);
    expect(swiggy.status).toBe('review');
    expect(swiggy.name).toBe('Dinner - Swiggy');
    expect(swiggy.category).toBe('Food');

    const zudio = applyRulesToTransaction(makeTx({ counterparty: 'ZUDIO KOCHI', amount: 999 }), ctx);
    expect(zudio.status).toBe('review');
    expect(zudio.name).toBe('Zudio Kochi');
    expect(zudio.category).toBe('Apparel');
  });

  it('routes Ultima, >5000, personal names, and unresolved Transfer digits to review', () => {
    const ultima = applyRulesToTransaction(makeTx({ counterparty: 'ULTIMA AEROSKY', amount: 2200 }), ctx);
    expect(ultima.status).toBe('review');
    expect(ultima.category).toBe('Utilities');

    const bigUnknown = applyRulesToTransaction(makeTx({ counterparty: 'CHROME BOOKS AND CO', amount: 7500 }), ctx);
    expect(bigUnknown.status).toBe('review');
    expect(bigUnknown.name).toBe('Chrome Books and Co');

    const smallPerson = applyRulesToTransaction(makeTx({ counterparty: 'RAJU KUMAR', amount: 120 }), ctx);
    expect(smallPerson.status).toBe('review');
    expect(smallPerson.name).toBe('Uber');
    expect(smallPerson.category).toBe('Transport');

    const transferUnresolved = applyRulesToTransaction(
      makeTx({ counterparty: 'Transfer to XXXXXXXX5678', amount: 3000 }),
      ctx
    );
    expect(transferUnresolved.type).toBe('expense');
    expect(transferUnresolved.status).toBe('review');
    expect(transferUnresolved.reviewReason).toBe('unresolved_transfer');
  });

  it('handles credit card bills as transfer and credits properly', () => {
    const ccBill = applyRulesToTransaction(
      makeTx({ counterparty: 'HDFC Credit Card Bill Payment', amount: 4500 }),
      {
        ...ctx,
        accounts: [
          ...ctx.accounts,
          { name: 'HDFC-CC', kind: 'credit_card', instrument_match: 'CC XX9999' },
        ],
      }
    );
    expect(ccBill.type).toBe('transfer');
    expect(ccBill.to_account).toBe('HDFC-CC');
    expect(ccBill.status).toBe('auto');

    const salary = applyRulesToTransaction(
      makeTx({ type: 'income', counterparty: 'NETSTRATUM TECHNOLOGIES', amount: 30000 }),
      ctx
    );
    expect(salary.type).toBe('income');
    expect(salary.source).toBe('Netstratum');
    expect(salary.status).toBe('auto');

    const albi = applyRulesToTransaction(
      makeTx({ type: 'income', counterparty: 'Received from Albi', amount: 500 }),
      ctx
    );
    expect(albi.type).toBe('income');
    expect(albi.status).toBe('review');
  });

  it('saves a new high-confidence rule from an edited review transaction', () => {
    const edited = makeTx({
      counterparty: 'ULTIMA AEROSKY',
      name: 'Apartment Maintenance',
      category: 'Utilities',
      status: 'confirmed',
    });
    const newRule = buildRuleFromTransaction(edited, 'high')!;
    const after = applyRulesToTransaction(makeTx({ counterparty: 'ULTIMA AEROSKY', amount: 2200 }), {
      ...ctx,
      rules: [newRule, ...ctx.rules],
    });
    expect(after.status).toBe('auto');
    expect(after.name).toBe('Apartment Maintenance');
  });
});
