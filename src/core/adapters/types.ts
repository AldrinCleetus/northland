import { Transaction, TransactionOrigin } from '../types';

export interface ParsedStatementResult {
  origin: TransactionOrigin;
  totalRowsRead: number;
  transactions: Transaction[];
  skippedCashCount: number;
  skippedInvalidCount: number;
  warnings: string[];
}

export interface StatementInput {
  fileName: string;
  bytes: Uint8Array;
}

export interface SourceAdapter {
  id: TransactionOrigin;
  label: string;
  canHandle(fileName: string, previewText?: string): boolean;
  parse(input: StatementInput): Promise<ParsedStatementResult>;
}
