import React, { useEffect, useState } from 'react';
import { Link2, Pencil } from 'lucide-react';
import {
  RecurringEntry,
  RecurringInsights,
  RecurringKind,
  RecurringSuggestion,
  RecurringSummary,
  todayIso,
} from '../../core';
import { formatINR } from './OverviewStats';
import { EntitySelectWithAdd } from './EntitySelectWithAdd';

interface RecurringViewProps {
  summaries: RecurringSummary[];
  insights: RecurringInsights;
  suggestions: RecurringSuggestion[];
  categories: string[];
  draftFromTx: Partial<RecurringEntry> | null;
  onClearDraft: () => void;
  onAddRecurring: (entry: RecurringEntry, linkTransactionIds?: string[]) => void;
  onUpdateRecurring: (originalName: string, updated: RecurringEntry) => void;
  onLinkMatching: (name: string) => void;
  onToggleStatus: (name: string, endedDate?: string) => void;
  onQuickAddCategory: (name: string) => void;
}

export const RecurringView: React.FC<RecurringViewProps> = ({
  summaries,
  insights,
  suggestions,
  categories,
  draftFromTx,
  onClearDraft,
  onAddRecurring,
  onUpdateRecurring,
  onLinkMatching,
  onToggleStatus,
  onQuickAddCategory,
}) => {
  const [editingOriginalName, setEditingOriginalName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<RecurringKind>('subscription');
  const [amount, setAmount] = useState('');
  const [cadence, setCadence] = useState('monthly');
  const [match, setMatch] = useState('');
  const [category, setCategory] = useState('Digital Assets and Services');
  const [started, setStarted] = useState(todayIso());
  const [ended, setEnded] = useState('');

  useEffect(() => {
    if (!draftFromTx) return;
    setEditingOriginalName(null);
    setName(draftFromTx.name ?? '');
    setKind(draftFromTx.kind ?? 'subscription');
    setAmount(draftFromTx.amount ? String(draftFromTx.amount) : '');
    setCadence(draftFromTx.cadence ?? 'monthly');
    setMatch(draftFromTx.match ?? '');
    setCategory(draftFromTx.category ?? 'Digital Assets and Services');
    setStarted(draftFromTx.started ?? todayIso());
    setEnded('');
  }, [draftFromTx]);

  const activeSummaries = summaries.filter((s) => s.entry.status === 'active');
  const monthlyCommitted = activeSummaries.reduce((acc, s) => acc + s.monthlyEquivalent, 0);
  const missedCount = activeSummaries.filter((s) => s.missedCharge).length;

  const resetForm = () => {
    setEditingOriginalName(null);
    setName('');
    setKind('subscription');
    setAmount('');
    setCadence('monthly');
    setMatch('');
    setCategory('Digital Assets and Services');
    setStarted(todayIso());
    setEnded('');
    onClearDraft();
  };

  const startEdit = (entry: RecurringEntry) => {
    setEditingOriginalName(entry.name);
    setName(entry.name);
    setKind(entry.kind);
    setAmount(String(entry.amount ?? 0));
    setCadence(entry.cadence);
    setMatch(entry.match ?? '');
    setCategory(entry.category ?? 'Digital Assets and Services');
    setStarted(entry.started ?? '');
    setEnded(entry.ended ?? '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const existing = editingOriginalName
      ? summaries.find((s) => s.entry.name === editingOriginalName)?.entry
      : undefined;

    const entry: RecurringEntry = {
      ...(existing ?? {}),
      name: name.trim(),
      kind,
      amount: Math.max(0, Number(amount) || 0),
      cadence,
      match: match.trim() || undefined,
      status: existing?.status ?? 'active',
      started: started || undefined,
      ended: ended || undefined,
      category,
    };

    if (editingOriginalName) {
      onUpdateRecurring(editingOriginalName, entry);
    } else {
      onAddRecurring(entry);
    }
    resetForm();
  };

  return (
    <div>
      <div className="kpi-grid">
        <div className="kpi-card" data-testid="recurring-committed-card">
          <div className="kpi-label">Monthly Committed</div>
          <div className="kpi-value">{formatINR(monthlyCommitted)}</div>
          <div className="kpi-sub">
            Subs {formatINR(insights.subscriptionMonthly)} · Bills {formatINR(insights.billMonthly)} ({activeSummaries.length} active)
          </div>
        </div>
        <div className="kpi-card" data-testid="recurring-annualized-card">
          <div className="kpi-label">Annualized Cost</div>
          <div className="kpi-value">{formatINR(insights.annualizedCost)}</div>
          <div className="kpi-sub">
            {insights.pctOfIncome !== null
              ? `${insights.pctOfIncome}% of monthly income`
              : 'No income in selected range'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Alerts</div>
          <div
            className="kpi-value"
            style={{ color: missedCount > 0 ? 'var(--amber)' : 'var(--green)' }}
          >
            {missedCount}
          </div>
          <div className="kpi-sub">Missed cycle flags</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Auto-Detected</div>
          <div className="kpi-value">{suggestions.length}</div>
          <div className="kpi-sub">Payees repeating 3+ months</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }} data-testid="recurring-upcoming-30d">
        <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>
          Next 30 Days Upcoming Charges ({insights.upcomingNext30Days.length})
        </h3>
        {insights.upcomingNext30Days.length === 0 ? (
          <div className="empty-state">No upcoming recurring charges expected in the next 30 days.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {insights.upcomingNext30Days.map((u, i) => (
              <div
                key={`${u.date}-${u.name}-${i}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 10px',
                  borderRadius: 6,
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="muted" style={{ fontSize: '0.82rem' }}>
                    {u.date}
                  </span>
                  <strong>{u.name}</strong>
                  <span className="badge">{u.kind}</span>
                  <span className="muted" style={{ fontSize: '0.78rem' }}>
                    {u.cadence}
                  </span>
                </div>
                <strong>{formatINR(u.amount)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>
            Looks Recurring — Add to Recurring?
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {suggestions.map((sug) => (
              <div
                key={sug.counterparty}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '8px 10px',
                  background: 'var(--surface-2)',
                  borderRadius: 7,
                }}
              >
                <div>
                  <strong>{sug.suggestedName}</strong> · {formatINR(sug.amount)}/mo ·{' '}
                  <span className="muted">
                    {sug.months.length} months ({sug.months.join(', ')})
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    onAddRecurring(
                      {
                        name: sug.suggestedName,
                        kind: 'subscription',
                        amount: sug.amount,
                        cadence: 'monthly',
                        match: sug.counterparty,
                        status: 'active',
                        started: `${sug.months[0]}-01`,
                        category: sug.category,
                      },
                      sug.transactionIds
                    )
                  }
                >
                  Add Recurring
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>
          {editingOriginalName
            ? `Edit Recurring: ${editingOriginalName}`
            : draftFromTx
              ? 'Create Recurring from Transaction'
              : 'Add Recurring Subscription / Bill'}
        </h3>
        <form onSubmit={handleSubmit} className="form-row">
          <div className="field">
            <label>Name</label>
            <input
              type="text"
              aria-label="Recurring name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Gym"
              required
            />
          </div>
          <div className="field">
            <label>Kind</label>
            <select
              aria-label="Recurring kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as RecurringKind)}
            >
              <option value="subscription">subscription</option>
              <option value="bill">bill</option>
            </select>
          </div>
          <div className="field">
            <label>Amount (INR)</label>
            <input
              type="number"
              aria-label="Recurring amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="1500"
              style={{ width: 110 }}
            />
          </div>
          <div className="field">
            <label>Cadence</label>
            <select
              aria-label="Recurring cadence"
              value={cadence}
              onChange={(e) => setCadence(e.target.value)}
            >
              <option value="monthly">monthly</option>
              <option value="yearly">yearly</option>
              <option value="quarterly">quarterly</option>
              <option value="weekly">weekly</option>
            </select>
          </div>
          <div className="field">
            <label>Auto-match pattern</label>
            <input
              type="text"
              aria-label="Recurring match pattern"
              value={match}
              onChange={(e) => setMatch(e.target.value)}
              placeholder="e.g. GOLDS GYM"
            />
          </div>
          <div className="field">
            <label>Category</label>
            <EntitySelectWithAdd
              entityLabel="category"
              ariaLabel="Recurring category"
              value={category}
              options={categories}
              onChange={setCategory}
              onCreateNew={onQuickAddCategory}
            />
          </div>
          <div className="field">
            <label>Started</label>
            <input type="date" value={started} onChange={(e) => setStarted(e.target.value)} />
          </div>
          {editingOriginalName && (
            <div className="field">
              <label>Ended</label>
              <input type="date" value={ended} onChange={(e) => setEnded(e.target.value)} />
            </div>
          )}
          <button type="submit" className="btn btn-primary" data-testid="save-recurring-btn">
            {editingOriginalName ? 'Save Changes' : 'Add Entry'}
          </button>
          {(editingOriginalName || draftFromTx) && (
            <button type="button" className="btn" onClick={resetForm}>
              Cancel
            </button>
          )}
        </form>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Cadence</th>
              <th className="num">Amount</th>
              <th>Linked Payments</th>
              <th>Next Expected</th>
              <th>Status / Flags</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {summaries.map((s) => (
              <tr key={s.entry.name}>
                <td>
                  <strong>{s.entry.name}</strong>
                  {s.entry.match && (
                    <div className="muted" style={{ fontSize: '0.75rem' }}>
                      match: <code>{s.entry.match}</code>
                    </div>
                  )}
                </td>
                <td>
                  <span className="badge">{s.entry.kind}</span>
                </td>
                <td>{s.entry.cadence}</td>
                <td className="num">{formatINR(s.entry.amount)}</td>
                <td>
                  {s.lastChargeDate ? (
                    <div>
                      <div>
                        {s.linkedCount} linked · last {s.lastChargeDate}
                      </div>
                      <div className="muted" style={{ fontSize: '0.76rem' }}>
                        Last paid: {formatINR(s.lastChargeAmount ?? 0)}
                      </div>
                    </div>
                  ) : (
                    <span
                      className="muted"
                      title="No transactions have this recurring entry linked yet. Click Link to scan existing transactions."
                    >
                      0 payments linked
                    </span>
                  )}
                </td>
                <td>{s.nextExpectedDate ?? <span className="muted">—</span>}</td>
                <td>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    <span className={`badge ${s.entry.status === 'active' ? 'badge-ok' : ''}`}>
                      {s.entry.status}
                      {s.entry.status === 'ended' && s.entry.ended ? ` (${s.entry.ended})` : ''}
                    </span>
                    {s.missedCharge && (
                      <span className="badge badge-warn">
                        No charge since {s.lastChargeDate ?? s.entry.started}, still active?
                      </span>
                    )}
                    {s.changedAmount && (
                      <span className="badge badge-warn">Amount changed</span>
                    )}
                    {s.chargedAfterEnded && (
                      <span className="badge badge-danger">Charged after ending!</span>
                    )}
                  </div>
                </td>
                <td>
                  <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Edit recurring details"
                      onClick={() => startEdit(s.entry)}
                    >
                      <Pencil size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Link matching transactions"
                      onClick={() => onLinkMatching(s.entry.name)}
                    >
                      <Link2 size={13} /> Link
                    </button>
                    <span className="action-sep" aria-hidden="true" />
                    {s.entry.status === 'active' ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() =>
                          onToggleStatus(s.entry.name, s.lastChargeDate || todayIso())
                        }
                      >
                        End
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-success"
                        onClick={() => onToggleStatus(s.entry.name)}
                      >
                        Re-enable
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
