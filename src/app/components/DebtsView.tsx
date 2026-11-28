import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CATEGORY_COLOR_PALETTE,
  Debt,
  DebtPayoffPoint,
  DebtSummary,
  round2,
  todayIso,
} from '../../core';
import { DARK_TOOLTIP_PROPS, formatINR } from './OverviewStats';

interface DebtsViewProps {
  summaries: DebtSummary[];
  payoffTimeline: DebtPayoffPoint[];
  monthlyIncomeInRange: number;
  onAddDebt: (debt: Debt) => void;
  onUpdateDebt: (originalName: string, updated: Debt) => void;
  onToggleCompleted: (name: string) => void;
}

export const DebtsView: React.FC<DebtsViewProps> = ({
  summaries,
  payoffTimeline,
  monthlyIncomeInRange,
  onAddDebt,
  onUpdateDebt,
  onToggleCompleted,
}) => {
  const [editingOriginalName, setEditingOriginalName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [total, setTotal] = useState('');
  const [emi, setEmi] = useState('');
  const [rate, setRate] = useState('');
  const [startDate, setStartDate] = useState(todayIso());
  const [tenure, setTenure] = useState('');

  const ongoing = summaries.filter((s) => s.status === 'ongoing');
  const completed = summaries.filter((s) => s.status === 'completed');
  const totalRemaining = ongoing.reduce((acc, s) => acc + s.remaining, 0);
  const totalMonthlyEmi = round2(ongoing.reduce((acc, s) => acc + s.emiAmount, 0));
  const emiBurdenPct =
    monthlyIncomeInRange > 0 ? round2((totalMonthlyEmi / monthlyIncomeInRange) * 100) : null;

  const resetForm = () => {
    setEditingOriginalName(null);
    setName('');
    setTotal('');
    setEmi('');
    setRate('');
    setTenure('');
    setStartDate(todayIso());
  };

  const startEdit = (d: Debt) => {
    setEditingOriginalName(d.name);
    setName(d.name);
    setTotal(String(d.total ?? 0));
    setEmi(d.emi_amount ? String(d.emi_amount) : '');
    setRate(d.interest_rate ? String(d.interest_rate) : '');
    setStartDate(d.start_date ?? '');
    setTenure(d.tenure_months ? String(d.tenure_months) : '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const existing = editingOriginalName
      ? summaries.find((s) => s.debt.name === editingOriginalName)?.debt
      : undefined;

    const debt: Debt = {
      ...(existing ?? {}),
      name: name.trim(),
      total: Math.max(0, Number(total) || 0),
      emi_amount: Number(emi) || undefined,
      interest_rate: Number(rate) || undefined,
      start_date: startDate || undefined,
      tenure_months: Number(tenure) || undefined,
      completed: existing?.completed ?? false,
    };

    if (editingOriginalName) {
      onUpdateDebt(editingOriginalName, debt);
    } else {
      onAddDebt(debt);
    }
    resetForm();
  };

  return (
    <div>
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Ongoing EMIs / Loans</div>
          <div className="kpi-value">{ongoing.length}</div>
          <div className="kpi-sub">Total remaining: {formatINR(totalRemaining)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Completed</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {completed.length}
          </div>
          <div className="kpi-sub">Paid off or marked completed</div>
        </div>
        <div className="kpi-card" data-testid="debt-emi-burden-card">
          <div className="kpi-label">Monthly EMI Burden</div>
          <div className="kpi-value">{formatINR(totalMonthlyEmi)}</div>
          <div className="kpi-sub">
            {emiBurdenPct !== null ? `${emiBurdenPct}% of monthly income` : 'No income in selected range'}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>
          {editingOriginalName ? `Edit Debt: ${editingOriginalName}` : 'Add Debt / EMI'}
        </h3>
        <form onSubmit={handleSubmit} className="form-row">
          <div className="field">
            <label>Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Air Fryer EMI"
              required
            />
          </div>
          <div className="field">
            <label>Total Amount</label>
            <input
              type="number"
              step="0.01"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              style={{ width: 120 }}
              required
            />
          </div>
          <div className="field">
            <label>EMI Amount</label>
            <input
              type="number"
              step="0.01"
              value={emi}
              onChange={(e) => setEmi(e.target.value)}
              style={{ width: 110 }}
            />
          </div>
          <div className="field">
            <label>Interest %</label>
            <input
              type="number"
              step="0.1"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              style={{ width: 90 }}
            />
          </div>
          <div className="field">
            <label>Tenure (mo)</label>
            <input
              type="number"
              value={tenure}
              onChange={(e) => setTenure(e.target.value)}
              style={{ width: 90 }}
            />
          </div>
          <div className="field">
            <label>Start Date</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">
            {editingOriginalName ? 'Save Changes' : 'Add Debt'}
          </button>
          {editingOriginalName && (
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
              <th>Debt / EMI</th>
              <th className="num">Total</th>
              <th className="num">Paid</th>
              <th className="num">Remaining</th>
              <th style={{ minWidth: 140 }}>Progress</th>
              <th className="num">EMI</th>
              <th className="num">Months Left</th>
              <th>Next Due</th>
              <th>Projected Payoff</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {summaries.map((s) => (
              <tr key={s.debt.name}>
                <td>
                  <strong>{s.debt.name}</strong>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>
                    {s.linkedCount} linked payments
                  </div>
                </td>
                <td className="num">{formatINR(s.debt.total)}</td>
                <td className="num" style={{ color: 'var(--green)' }}>
                  {formatINR(s.paid)}
                </td>
                <td
                  className="num"
                  style={{ color: s.remaining > 0 ? 'var(--amber)' : 'var(--muted)' }}
                >
                  {formatINR(s.remaining)}
                </td>
                <td>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${s.percentPaid}%` }} />
                  </div>
                  <div className="muted" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                    {s.percentPaid}%
                  </div>
                </td>
                <td className="num">{s.emiAmount > 0 ? formatINR(s.emiAmount) : '—'}</td>
                <td className="num">{s.monthsLeft !== null ? s.monthsLeft : '—'}</td>
                <td>{s.nextDueDate ?? '—'}</td>
                <td className="muted">{s.projectedPayoffDate ?? '—'}</td>
                <td>
                  <span className={`badge ${s.status === 'completed' ? 'badge-ok' : 'badge-warn'}`}>
                    {s.status}
                  </span>
                </td>
                <td>
                  <div className="action-group" style={{ flexWrap: 'nowrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => startEdit(s.debt)}
                    >
                      <Pencil size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onToggleCompleted(s.debt.name)}
                    >
                      {s.debt.completed ? 'Reopen' : 'Complete'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 16 }} data-testid="debt-payoff-timeline-chart">
        <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem' }}>
          Combined Payoff Timeline (Projected Remaining Balance)
        </h3>
        {payoffTimeline.length === 0 ? (
          <div className="empty-state">No ongoing debts with remaining balances to project.</div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={payoffTimeline}>
              <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
              <XAxis dataKey="month" stroke="#93a3be" fontSize={12} />
              <YAxis stroke="#93a3be" fontSize={12} />
              <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(val) => formatINR(Number(val))} />
              <Legend />
              {ongoing
                .filter((s) => s.remaining > 0)
                .map((s, idx) => {
                  const color = CATEGORY_COLOR_PALETTE[idx % CATEGORY_COLOR_PALETTE.length];
                  return (
                    <Area
                      key={s.debt.name}
                      type="monotone"
                      dataKey={s.debt.name}
                      stackId="debt"
                      stroke={color}
                      fill={color}
                      fillOpacity={0.35}
                    />
                  );
                })}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};
