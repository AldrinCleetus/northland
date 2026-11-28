import { ParsedStatementResult, SourceAdapter, StatementInput } from './types';

export class UnsupportedAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedAdapterError';
  }
}

export const gpayAdapter: SourceAdapter = {
  id: 'gpay',
  label: 'Google Pay (GPay)',

  canHandle(fileName: string, previewText?: string): boolean {
    const lower = fileName.toLowerCase();
    if (lower.includes('gpay') || lower.includes('google pay') || lower.includes('googlepay')) {
      return true;
    }
    if (previewText && /google\s*pay|gpay/i.test(previewText)) {
      return true;
    }
    return false;
  },

  async parse(_input: StatementInput): Promise<ParsedStatementResult> {
    throw new UnsupportedAdapterError('GPay format not supported yet');
  },
};
