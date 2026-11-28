import { SourceAdapter, StatementInput, ParsedStatementResult } from './types';
import { phonePeAdapter } from './phonepe';
import { gpayAdapter } from './gpay';
import { TransactionOrigin } from '../types';

export * from './types';
export * from './phonepe';
export * from './gpay';

export const REGISTERED_ADAPTERS: SourceAdapter[] = [gpayAdapter, phonePeAdapter];

export function selectSourceAdapter(
  fileName: string,
  previewText?: string,
  preferredOrigin?: TransactionOrigin
): SourceAdapter {
  if (preferredOrigin) {
    const found = REGISTERED_ADAPTERS.find((a) => a.id === preferredOrigin);
    if (found) return found;
  }
  for (const adapter of REGISTERED_ADAPTERS) {
    if (adapter.canHandle(fileName, previewText)) {
      return adapter;
    }
  }
  return phonePeAdapter;
}

export async function parseStatementFile(
  input: StatementInput,
  preferredOrigin?: TransactionOrigin
): Promise<ParsedStatementResult> {
  const preview =
    input.fileName.toLowerCase().endsWith('.csv')
      ? new TextDecoder('utf-8').decode(input.bytes.slice(0, 1024))
      : undefined;
  const adapter = selectSourceAdapter(input.fileName, preview, preferredOrigin);
  return adapter.parse(input);
}
