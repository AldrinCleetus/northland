import { Account, RecurringEntry, Rule, Transaction } from './types';
import { buildTransactionTags } from './markdown';

/**
 * Default seed rules from spec section 5.
 */
export const DEFAULT_SEED_RULES: Rule[] = [
  { match: 'ather', name: 'Ather Wallet', category: 'EV Charging', confidence: 'high' },
  {
    match: 'spotify',
    name: 'Spotify Premium',
    category: 'Digital Assets and Services',
    recurring: 'Spotify Premium',
    confidence: 'high',
  },
  { match: 'valve corporation', name: 'Steam Game', category: 'Gaming', confidence: 'high' },
  {
    match: 'jio prepaid',
    name: 'Jio Recharge',
    category: 'Utilities',
    recurring: 'Jio Recharge',
    confidence: 'high',
  },
  {
    match: 'broadband|landline',
    name: 'Internet Bill',
    category: 'Utilities',
    recurring: 'Internet Bill',
    confidence: 'high',
  },
  { match: 'electricity bill', name: 'Electricity', category: 'Utilities', confidence: 'high' },
  {
    match: 'loan installment',
    name: 'Education Loan',
    category: 'Debt',
    debt: 'Education Loan',
    confidence: 'high',
  },
  {
    match: '^pappa$',
    name: 'Family Tax',
    category: 'Family',
    recurring: 'Family Tax',
    confidence: 'high',
  },
  {
    match: 'friends motor driving school',
    name: 'Driving Training',
    category: 'Education',
    confidence: 'high',
  },
  {
    match: 'bigtree entertainment|pvr inox|bookmyshow',
    name: 'Movie Ticket',
    category: 'Entertainment',
    confidence: 'high',
  },
  // Medium confidence
  { match: 'zepto', name: 'Zepto Order', category: 'Shopping', confidence: 'medium' },
  { match: 'blinkit', name: 'Groceries - Blinkit', category: 'Shopping', confidence: 'medium' },
  { match: 'swiggy', name: 'Dinner - Swiggy', category: 'Food', confidence: 'medium' },
  { match: 'zomato', name: 'Zomato - Dinner', category: 'Food', confidence: 'medium' },
  { match: 'apollo pharmacy', name: 'Apollo Pharmacy', category: 'Health', confidence: 'medium' },
  { match: 'amazon', name: 'Amazon Order', category: 'Shopping', confidence: 'medium' },
  { match: 'confirmtkt', name: 'Train Ticket', category: 'Transport', confidence: 'medium' },
  { match: 'max retail|zudio', name: '<title-cased merchant>', category: 'Apparel', confidence: 'medium' },
  { match: 'zerodha', name: 'Zerodha', category: 'Stocks', confidence: 'medium' },
  { match: 'district dining', name: 'Lunch', category: 'Food', confidence: 'medium' },
];

export const DEFAULT_RECURRING_SEED: RecurringEntry[] = [
  { name: 'Spotify Premium', kind: 'subscription', amount: 119, cadence: 'monthly', match: 'spotify', status: 'active', category: 'Digital Assets and Services' },
  { name: 'Family Tax', kind: 'bill', amount: 0, cadence: 'monthly', match: '^pappa$', status: 'active', category: 'Family' },
  { name: 'Ultima', kind: 'bill', amount: 0, cadence: 'monthly', match: 'ultima', status: 'active', category: 'Utilities' },
  { name: 'Jio Recharge', kind: 'bill', amount: 0, cadence: 'monthly', match: 'jio prepaid', status: 'active', category: 'Utilities' },
  { name: 'Internet Bill', kind: 'bill', amount: 0, cadence: 'monthly', match: 'broadband|landline', status: 'active', category: 'Utilities' },
];

/**
 * Title-case a merchant string, replacing standalone AND with lowercase 'and'.
 */
export function titleCaseMerchant(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Unknown';
  return cleaned
    .split(' ')
    .map((word, idx) => {
      if (idx > 0 && /^and$/i.test(word)) return 'and';
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Heuristic check for whether a raw counterparty string looks like an individual's personal name
 * rather than a business/merchant.
 */
export function looksLikePersonalName(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  const businessHints =
    /(pvt|ltd|llp|inc|corp|store|mart|shop|cafe|coffee|bakery|restaurant|hotel|pharmacy|medical|hospital|clinic|motors|school|academy|telecom|enterprise|services|technologies|solutions|traders|supermarket|hypermarket|bazar|bazaar|mall|cinema|theatre|theater|airlines|railways|metro|fuels|petrol|filling|station|swiggy|zomato|zepto|blinkit|amazon|flipkart|uber|ola|rapido|spotify|netflix|google|apple|microsoft|valve|steam|zerodha|jio|airtel|vodafone|bsnl|kseb|ultima|pappa)/i;
  if (businessHints.test(s)) return false;
  if (/\d{3,}/.test(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;
  return words.every((w) => /^[A-Za-z.]{1,20}$/.test(w));
}

/**
 * Fallback category decision tree per spec section 5.
 */
export function categorizeByDecisionTree(text: string): { category: string; matched: boolean } {
  const s = text.toLowerCase();
  if (/(restaurant|cafe|coffee|bakery|swiggy|zomato|dining|food|eat|kitchen|biryani|pizza|burger|tea|juice|mess|canteen)/.test(s)) {
    return { category: 'Food', matched: true };
  }
  if (/(pharmacy|medical|hospital|clinic|health|doctor|meds|lab|diagnostic)/.test(s)) {
    return { category: 'Health', matched: true };
  }
  if (/(uber|ola|rapido|auto|metro|train|irctc|confirmtkt|bus|taxi|cab|flight|toll|parking)/.test(s)) {
    return { category: 'Transport', matched: true };
  }
  if (/(zepto|blinkit|instamart|bigbasket|supermarket|grocery|groceries|amazon|flipkart|meesho|myntra|ajio)/.test(s)) {
    return { category: 'Shopping', matched: true };
  }
  if (/(spotify|netflix|youtube|google|apple|icloud|aws|cloudflare|domain|namecheap|software|saas|adobe|openai)/.test(s)) {
    return { category: 'Digital Assets and Services', matched: true };
  }
  if (/(movie|cinema|pvr|inox|bookmyshow|bigtree|theatre|theater)/.test(s)) {
    return { category: 'Entertainment', matched: true };
  }
  if (/(exam|university|college|school|driving|tuition|course|udemy|coursera|ktu)/.test(s)) {
    return { category: 'Education', matched: true };
  }
  if (/(bill|recharge|electricity|kseb|broadband|landline|jio|airtel|water|gas|internet|wifi)/.test(s)) {
    return { category: 'Utilities', matched: true };
  }
  if (/(loan|emi|installment|repay|debt)/.test(s)) {
    return { category: 'Debt', matched: true };
  }
  if (/(pappa|mom|dad|amma|achan|mother|father|sister|brother|family)/.test(s)) {
    return { category: 'Family', matched: true };
  }
  if (/(zerodha|groww|upstox|kite|mutual|stock|demat)/.test(s)) {
    return { category: 'Stocks', matched: true };
  }
  return { category: 'Shopping', matched: false };
}

export function cleanDetailPrefixes(raw: string): string {
  return raw
    .trim()
    .replace(/^(paid\s+to|payment\s+to|received\s+from)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanInstrumentPrefixes(raw: string): string {
  return raw
    .trim()
    .replace(/^(paid\s+by|credited\s+to)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface AccountMatchResult {
  account: string;
  ambiguous: boolean;
}

export function matchAccountInstrumentDetailed(
  rawInstrument: string | undefined,
  accounts: Account[]
): AccountMatchResult {
  if (!rawInstrument || !rawInstrument.trim()) {
    return { account: 'unknown', ambiguous: false };
  }
  const trimmed = cleanInstrumentPrefixes(rawInstrument);
  if (!trimmed || trimmed.toLowerCase() === 'unknown') {
    return { account: 'unknown', ambiguous: false };
  }

  const lowerTrimmed = trimmed.toLowerCase();
  const candidates: Array<{ name: string; score: number }> = [];

  for (const acc of accounts) {
    if (acc.name === 'unknown') continue;
    let score = 0;

    if (acc.instrument_match && acc.instrument_match.trim()) {
      const im = acc.instrument_match.trim();
      if (lowerTrimmed.includes(im.toLowerCase())) {
        score = im.length;
      } else {
        try {
          if (new RegExp(im, 'i').test(trimmed)) {
            score = im.length;
          }
        } catch {
          // invalid regex already checked as substring above
        }
      }
    }

    if (score === 0 && acc.name.toLowerCase() === lowerTrimmed) {
      score = acc.name.length;
    }

    if (score > 0) {
      candidates.push({ name: acc.name, score });
    }
  }

  if (candidates.length === 0) {
    return { account: 'unknown', ambiguous: false };
  }

  const maxScore = Math.max(...candidates.map((c) => c.score));
  const top = candidates.filter((c) => c.score === maxScore);
  if (top.length > 1) {
    return { account: 'unknown', ambiguous: true };
  }
  return { account: top[0].name, ambiguous: false };
}

export function matchAccountInstrument(rawInstrument: string | undefined, accounts: Account[]): string {
  return matchAccountInstrumentDetailed(rawInstrument, accounts).account;
}

export interface TransferDigitMatch {
  hasTransferDigits: boolean;
  digits?: string;
  matchedAccount?: string;
  matchCount: number;
}

/**
 * Extract trailing digits from payees like "Transfer to XXXXXXXX1234" and
 * match against configured accounts' `instrument_match`.
 */
export function resolveTransferTargetByDigits(
  target: string,
  sourceAccount: string,
  accounts: Account[]
): TransferDigitMatch {
  const m = target.match(/\btransfer\s+to\s+[x*\s-]*(\d{4,})\b/i);
  if (!m) {
    return { hasTransferDigits: false, matchCount: 0 };
  }
  const digits = m[1];
  const last4 = digits.slice(-4);
  const matches: Account[] = [];

  for (const acc of accounts) {
    if (acc.name === 'unknown' || acc.name === sourceAccount || !acc.instrument_match) continue;
    const im = acc.instrument_match.trim();
    if (!im) continue;
    let isMatch = false;
    if (im.includes(last4) || im.includes(digits)) {
      isMatch = true;
    } else {
      try {
        const re = new RegExp(im, 'i');
        if (re.test(target) || re.test(digits)) {
          isMatch = true;
        }
      } catch {
        // ignore invalid regex
      }
    }
    if (isMatch) matches.push(acc);
  }

  return {
    hasTransferDigits: true,
    digits,
    matchedAccount: matches.length === 1 ? matches[0].name : undefined,
    matchCount: matches.length,
  };
}

export interface RuleEngineContext {
  rules: Rule[];
  accounts: Account[];
  recurring: RecurringEntry[];
}

/**
 * Apply rules, account mapping, recurring auto-linking, credit/transfer rules,
 * and review heuristics to an incoming transaction.
 */
export function applyRulesToTransaction(tx: Transaction, ctx: RuleEngineContext): Transaction {
  const result: Transaction = { ...tx };
  const rawTarget = result.counterparty || result.name || '';
  const target = cleanDetailPrefixes(rawTarget);
  if (result.counterparty) {
    result.counterparty = cleanDetailPrefixes(result.counterparty) || undefined;
  }

  // Preserve cleaned raw instrument text from statement imports before account mapping
  if (result.instrument) {
    result.instrument = cleanInstrumentPrefixes(result.instrument) || undefined;
  } else if (
    result.account &&
    result.account !== 'unknown' &&
    (result.origin === 'phonepe' || result.origin === 'gpay')
  ) {
    result.instrument = cleanInstrumentPrefixes(result.account) || undefined;
  }

  // Map instrument to configured account (longest match wins; ties -> 'unknown' + ambiguous_account)
  const rawToMatch = result.account !== 'unknown' ? result.account : result.instrument;
  const acctMatch = matchAccountInstrumentDetailed(rawToMatch, ctx.accounts);
  result.account = acctMatch.account;

  const isAmbiguousAccount = acctMatch.ambiguous;
  const isUnknownAccount =
    !isAmbiguousAccount &&
    result.account === 'unknown' &&
    (result.origin === 'phonepe' || result.origin === 'gpay' || Boolean(result.instrument));

  // If pairing flagged this transaction as ambiguous, keep it in review untouched
  if (result.reviewReason === 'ambiguous_transfer_pair') {
    result.status = 'review';
    result.tags = buildTransactionTags(result);
    return result;
  }

  // If already merged by dual-leg pairing, preserve transfer & destination
  if (result.type === 'transfer' && result.to_account && result.paired_ids?.length) {
    if (isAmbiguousAccount) {
      result.status = 'review';
      result.reviewReason = 'ambiguous_account';
    } else if (isUnknownAccount) {
      result.status = 'review';
      result.reviewReason = 'unknown_account';
    }
    result.tags = buildTransactionTags(result);
    return result;
  }

  // If already flagged as possible_duplicate, preserve review status
  const isPossibleDup = result.reviewReason === 'possible_duplicate';

  // Special explicit review checks from spec section 5 & 8
  const isUltima = /\bultima(\s+aerosky)?\b/i.test(target);
  const digitTransfer = resolveTransferTargetByDigits(target, result.account, ctx.accounts);
  const isCreditCardBill = /(credit\s*card\s*(bill|payment)|card\s*bill|billdesk.*card|hdfc.*card\s*pay)/i.test(target);
  const isSelfTransfer = /(self\s*transfer|own\s*account|transfer\s+to\s+self)/i.test(target);

  // Find first matching enabled rule
  let matchedRule: Rule | undefined;
  for (const rule of ctx.rules) {
    if (rule.enabled === false) continue;
    if (!rule.match) continue;
    try {
      const re = new RegExp(rule.match, 'i');
      if (re.test(target)) {
        matchedRule = rule;
        break;
      }
    } catch {
      if (target.toLowerCase().includes(rule.match.toLowerCase())) {
        matchedRule = rule;
        break;
      }
    }
  }

  // Handle credits (money in) per section 8
  if (result.type === 'income') {
    if (matchedRule) {
      result.name =
        matchedRule.name === '<title-cased merchant>' ? titleCaseMerchant(target) : matchedRule.name;
      result.category = matchedRule.category;
      result.source = matchedRule.source ?? result.source;
      result.type = matchedRule.type ?? result.type;
      result.to_account = matchedRule.to_account ?? result.to_account;
      result.status = isPossibleDup || matchedRule.confidence !== 'high' ? 'review' : 'auto';
      if (result.status === 'review' && !result.reviewReason) {
        result.reviewReason = 'credit_review';
      }
    } else if (/refund|reversal|cashback/i.test(target)) {
      result.type = 'refund';
      result.name = titleCaseMerchant(target);
      result.status = isPossibleDup ? 'review' : 'auto';
    } else if (/netstratum/i.test(target)) {
      result.name = 'Salary';
      result.source = 'Netstratum';
      result.category = 'Bank';
      result.status = isPossibleDup ? 'review' : 'auto';
    } else {
      // Unruled credit: never count as confirmed income; route to review with unclassified_credit
      result.name = titleCaseMerchant(target);
      result.status = 'review';
      result.reviewReason = result.reviewReason || 'unclassified_credit';
    }
  } else if (isCreditCardBill || isSelfTransfer) {
    // Credit card bill payment or explicit self transfer -> transfer
    result.type = 'transfer';
    result.name = isCreditCardBill ? 'Credit Card Bill' : 'Self Transfer';
    result.category = 'Bank';
    if (!result.to_account && isCreditCardBill) {
      const ccAccounts = ctx.accounts.filter((a) => a.kind === 'credit_card');
      if (ccAccounts.length === 1) {
        result.to_account = ccAccounts[0].name;
      }
    }
    if (result.to_account) {
      result.status = isPossibleDup ? 'review' : 'auto';
    } else {
      result.status = 'review';
      result.reviewReason = result.reviewReason || 'unresolved_transfer';
    }
  } else if (digitTransfer.hasTransferDigits) {
    if (digitTransfer.matchCount === 1 && digitTransfer.matchedAccount) {
      result.type = 'transfer';
      result.to_account = digitTransfer.matchedAccount;
      result.name = `Transfer to ${digitTransfer.matchedAccount}`;
      result.category = 'Savings';
      result.status = isPossibleDup ? 'review' : 'auto';
    } else {
      // Leave type 'expense' until user resolves it so it is never silently lost
      result.type = 'expense';
      result.to_account = undefined;
      result.name = titleCaseMerchant(target);
      result.category = 'Unaccounted';
      result.status = 'review';
      result.reviewReason = result.reviewReason || 'unresolved_transfer';
    }
  } else if (matchedRule) {
    result.name =
      matchedRule.name === '<title-cased merchant>' ? titleCaseMerchant(target) : matchedRule.name;
    result.category = matchedRule.category;
    if (matchedRule.type) result.type = matchedRule.type;
    if (matchedRule.debt) result.debt = matchedRule.debt;
    if (matchedRule.recurring) result.recurring = matchedRule.recurring;
    if (matchedRule.account) result.account = matchedRule.account;
    if (matchedRule.to_account) result.to_account = matchedRule.to_account;

    if (isPossibleDup) {
      result.status = 'review';
    } else if (matchedRule.confidence === 'high') {
      result.status = 'auto';
    } else {
      result.status = 'review';
      result.reviewReason =
        matchedRule.confidence === 'medium' ? 'medium_confidence' : 'rule_review';
    }
  } else if (isUltima) {
    // Section 5 & 13: Ultima always goes to review until a rule exists
    result.name = 'Ultima';
    result.category = 'Utilities';
    result.status = 'review';
    result.reviewReason = result.reviewReason || 'ultima_review';
  } else if (looksLikePersonalName(target)) {
    if (result.amount >= 20 && result.amount <= 300) {
      result.name = 'Uber';
      result.category = 'Transport';
      result.status = 'review';
      result.reviewReason = result.reviewReason || 'personal_small_transport';
    } else {
      result.name = titleCaseMerchant(target);
      result.category = 'Unaccounted';
      result.status = 'review';
      result.reviewReason = result.reviewReason || 'personal_payee';
    }
  } else {
    const tree = categorizeByDecisionTree(target);
    result.name = titleCaseMerchant(target);
    result.category = tree.category;
    result.status = 'review';
    result.reviewReason = result.reviewReason || (tree.matched ? 'medium_confidence' : 'unknown_merchant');
  }

  // Unresolved transfer missing destination must be in review
  if (result.type === 'transfer' && !result.to_account) {
    result.status = 'review';
    result.reviewReason = result.reviewReason || 'unresolved_transfer';
  }

  // Section 5: Any single payment over ₹5,000 always goes to review unless covered by a high-confidence rule
  const isBuiltinHighConfidence =
    matchedRule?.confidence === 'high' ||
    (result.type === 'income' && /netstratum/i.test(target)) ||
    ((isCreditCardBill || isSelfTransfer) && Boolean(result.to_account)) ||
    (digitTransfer.matchCount === 1 && Boolean(result.to_account));
  if (result.amount > 5000 && !isBuiltinHighConfidence) {
    result.status = 'review';
    if (!result.reviewReason) result.reviewReason = 'over_5000';
  }

  // Ambiguous or unmatched statement instrument always forces status 'review' regardless of merchant confidence
  if (isAmbiguousAccount) {
    result.status = 'review';
    if (
      result.reviewReason !== 'possible_duplicate' &&
      result.reviewReason !== 'ambiguous_transfer_pair'
    ) {
      result.reviewReason = 'ambiguous_account';
    }
  } else if (isUnknownAccount) {
    result.status = 'review';
    if (
      !result.reviewReason ||
      result.reviewReason === 'medium_confidence' ||
      result.reviewReason === 'unknown_merchant' ||
      result.reviewReason === 'over_5000'
    ) {
      result.reviewReason = 'unknown_account';
    }
  }

  // Auto-link against active/ended recurring entries
  for (const rec of ctx.recurring) {
    if (!rec.match) continue;
    let matches = false;
    try {
      matches = new RegExp(rec.match, 'i').test(target);
    } catch {
      matches = target.toLowerCase().includes(rec.match.toLowerCase());
    }
    if (matches) {
      result.recurring = rec.name;
      if (rec.status === 'ended') {
        result.status = 'review';
        result.reviewReason = 'charged_after_ended';
      }
      break;
    }
  }

  result.tags = buildTransactionTags(result);
  return result;
}

/**
 * Detect payees charged at a similar amount across 3+ distinct months
 * that are not already tracked in `recurring`.
 */
export interface RecurringSuggestion {
  counterparty: string;
  suggestedName: string;
  amount: number;
  category: string;
  months: string[];
  transactionIds: string[];
}

export function detectRecurringCandidates(
  transactions: Transaction[],
  existingRecurring: RecurringEntry[]
): RecurringSuggestion[] {
  const byPayee = new Map<string, Transaction[]>();

  for (const tx of transactions) {
    if (tx.type !== 'expense' || tx.recurring || tx.debt) continue;
    const key = (tx.counterparty || tx.name || '').trim().toLowerCase();
    if (!key) continue;
    // Skip if already matched by an existing recurring rule
    const alreadyTracked = existingRecurring.some((r) => {
      if (r.name.toLowerCase() === tx.name.toLowerCase()) return true;
      if (!r.match) return false;
      try {
        return new RegExp(r.match, 'i').test(key);
      } catch {
        return key.includes(r.match.toLowerCase());
      }
    });
    if (alreadyTracked) continue;

    const list = byPayee.get(key) ?? [];
    list.push(tx);
    byPayee.set(key, list);
  }

  const suggestions: RecurringSuggestion[] = [];
  for (const [, list] of byPayee.entries()) {
    const months = new Set(list.map((t) => t.date.slice(0, 7)));
    if (months.size < 3) continue;

    // Check if amounts are similar (within 20% of median)
    const sorted = list.map((t) => t.amount).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median <= 0) continue;
    const similar = list.filter((t) => Math.abs(t.amount - median) / median <= 0.2);
    const similarMonths = new Set(similar.map((t) => t.date.slice(0, 7)));
    if (similarMonths.size < 3) continue;

    const sample = similar[similar.length - 1];
    suggestions.push({
      counterparty: sample.counterparty || sample.name,
      suggestedName: sample.name,
      amount: Math.round(median * 100) / 100,
      category: sample.category,
      months: Array.from(similarMonths).sort(),
      transactionIds: similar.map((t) => t.id),
    });
  }

  return suggestions;
}

export function buildRuleFromTransaction(
  tx: Transaction,
  confidence: Rule['confidence'] = 'high'
): Rule | null {
  const raw = (tx.counterparty || tx.name || '').trim();
  if (!raw) return null;
  // Escape regex metacharacters for exact-substring safe rule
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    match: escaped,
    name: tx.name,
    category: tx.category,
    confidence,
    ...(tx.type !== 'expense' ? { type: tx.type } : {}),
    ...(tx.debt ? { debt: tx.debt } : {}),
    ...(tx.recurring ? { recurring: tx.recurring } : {}),
    ...(tx.account && tx.account !== 'unknown' ? { account: tx.account } : {}),
    ...(tx.type === 'transfer' && tx.to_account ? { to_account: tx.to_account } : {}),
    ...(tx.type === 'income' && tx.source ? { source: tx.source } : {}),
  };
}

export function validateRulePattern(pattern: string): string | null {
  const trimmed = pattern.trim();
  if (!trimmed) {
    return 'Match regex pattern cannot be empty.';
  }
  try {
    new RegExp(trimmed, 'i');
    return null;
  } catch (err) {
    return `Invalid regex: ${err instanceof Error ? err.message : String(err)}`;
  }
}

export function findMatchingTransactionsForRule(
  pattern: string,
  transactions: Transaction[]
): Transaction[] {
  const trimmed = pattern.trim();
  if (!trimmed) return [];
  let re: RegExp;
  try {
    re = new RegExp(trimmed, 'i');
  } catch {
    return [];
  }
  return transactions.filter((tx) => {
    const target = cleanDetailPrefixes(tx.counterparty || tx.name || '');
    return target ? re.test(target) : false;
  });
}

function transactionSnapshotEquals(a: Transaction, b: Transaction): boolean {
  return (
    a.name === b.name &&
    a.category === b.category &&
    a.type === b.type &&
    a.status === b.status &&
    (a.reviewReason ?? '') === (b.reviewReason ?? '') &&
    (a.account ?? '') === (b.account ?? '') &&
    (a.to_account ?? '') === (b.to_account ?? '') &&
    (a.debt ?? '') === (b.debt ?? '') &&
    (a.recurring ?? '') === (b.recurring ?? '') &&
    (a.source ?? '') === (b.source ?? '')
  );
}

/**
 * Re-apply current rules to existing review-queue rows ONLY.
 * Confirmed or auto rows are never modified.
 */
export function applyRulesToReviewRows(
  transactions: Transaction[],
  ctx: RuleEngineContext
): { transactions: Transaction[]; updatedIds: string[] } {
  const preserveReasons = new Set<string>([
    'possible_duplicate',
    'ambiguous_transfer_pair',
    'self_transfer_after_merge',
  ]);
  const configuredAccountSet = new Set(
    ctx.accounts.map((a) => a.name).filter((n) => n !== 'unknown')
  );
  const updatedIds: string[] = [];

  const nextTransactions = transactions.map((tx) => {
    if (tx.status !== 'review') return tx;

    const prepared: Transaction = {
      ...tx,
      reviewReason:
        tx.reviewReason && preserveReasons.has(tx.reviewReason) ? tx.reviewReason : undefined,
    };
    const applied = applyRulesToTransaction(prepared, ctx);

    // If tx already had a valid configured account before re-applying and didn't lose it via rule override,
    // keep it if applyRulesToTransaction mapped it elsewhere only by accident.
    const matchedEnabledRule = ctx.rules.find((r) => {
      if (r.enabled === false || !r.match) return false;
      const target = cleanDetailPrefixes(tx.counterparty || tx.name || '');
      try {
        return new RegExp(r.match, 'i').test(target);
      } catch {
        return target.toLowerCase().includes(r.match.toLowerCase());
      }
    });
    if (
      configuredAccountSet.has(tx.account) &&
      !matchedEnabledRule?.account &&
      applied.account !== tx.account
    ) {
      applied.account = tx.account;
      applied.tags = buildTransactionTags(applied);
    }

    if (!transactionSnapshotEquals(tx, applied)) {
      updatedIds.push(tx.id);
      return applied;
    }
    return tx;
  });

  return { transactions: nextTransactions, updatedIds };
}

/**
 * Ensure all newly imported PhonePe statement rows land in the Review Queue
 * (even high-confidence rule matches & paired transfers) so users can tweak or approve them.
 */
export function queuePhonePeForReview(tx: Transaction): Transaction {
  if (tx.origin !== 'phonepe' || tx.status === 'review') return tx;
  return {
    ...tx,
    status: 'review',
    reviewReason: tx.reviewReason ?? 'high_confidence',
  };
}
