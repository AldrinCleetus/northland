import React, { useRef } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardStats, DateRange, TransactionFilterState } from '../../core';

interface OverviewStatsProps {
  stats: DashboardStats;
  dateRange: DateRange;
  preset: string;
  onSelectPreset: (preset: string) => void;
  onChangeRange: (range: DateRange) => void;
  onDrillDown?: (patch: Partial<TransactionFilterState>) => void;
}

function monthDateBounds(ym: string): { dateFrom: string; dateTo: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    dateFrom: `${ym}-01`,
    dateTo: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

const COLORS = ['#4f8cff', '#22c55e', '#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#f97316'];

export function formatINR(n: number): string {
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export const DARK_TOOLTIP_PROPS = {
  contentStyle: { background: '#121826', border: '1px solid #25324a', color: '#e6e9f2' },
  labelStyle: { color: '#e6e9f2' },
  itemStyle: { color: '#e6e9f2' },
  cursor: { fill: 'rgba(255, 255, 255, 0.06)' },
} as const;

export const OverviewStats: React.FC<OverviewStatsProps> = ({
  stats,
  dateRange,
  preset,
  onSelectPreset,
  onChangeRange,
  onDrillDown,
}) => {
  const barHandledRef = useRef(false);
  const markBarHandled = () => {
    barHandledRef.current = true;
    setTimeout(() => {
      barHandledRef.current = false;
    }, 0);
  };

  const rangeFilter = {
    dateFrom: dateRange.from ?? '',
    dateTo: dateRange.to ?? '',
  };

  const drill = (patch: Partial<TransactionFilterState>) => {
    onDrillDown?.({ ...rangeFilter, ...patch });
  };

  return (
    <div>
      <div className="toolbar">
        <span className="muted" style={{ fontSize: '0.85rem' }}>Period:</span>
        {[
          { id: 'all', label: 'All Time' },
          { id: 'this_month', label: 'This Month' },
          { id: 'last_3m', label: 'Last 3 Months' },
          { id: 'last_12m', label: 'Last 12 Months' },
          { id: 'custom', label: 'Custom' },
        ].map((p) => (
          <button
            key={p.id}
            type="button"
            className={`btn btn-sm ${preset === p.id ? 'btn-primary' : ''}`}
            onClick={() => onSelectPreset(p.id)}
          >
            {p.label}
          </button>
        ))}

        <div className="form-row" style={{ marginLeft: 'auto' }}>
          <input
            type="date"
            aria-label="From date"
            value={dateRange.from ?? ''}
            onChange={(e) => onChangeRange({ ...dateRange, from: e.target.value || undefined })}
          />
          <span className="muted">to</span>
          <input
            type="date"
            aria-label="To date"
            value={dateRange.to ?? ''}
            onChange={(e) => onChangeRange({ ...dateRange, to: e.target.value || undefined })}
          />
        </div>
      </div>

      <div className="kpi-grid">
        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View income transactions in this period' : undefined}
          onClick={() => drill({ type: 'income' })}
          data-testid="kpi-income-card"
        >
          <div className="kpi-label">Total Income</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {formatINR(stats.totalIncome)}
          </div>
          <div className="kpi-sub">{stats.transactionCount} transactions in range</div>
        </div>
        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View expense transactions in this period' : undefined}
          onClick={() => drill({ type: 'expense' })}
          data-testid="kpi-expense-card"
        >
          <div className="kpi-label">Net Expenses</div>
          <div className="kpi-value" style={{ color: 'var(--red)' }}>
            {formatINR(stats.totalExpense)}
          </div>
          <div className="kpi-sub">Refunds netted: {formatINR(stats.totalRefunds)}</div>
        </div>
        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View all transactions in this period' : undefined}
          onClick={() => drill({})}
        >
          <div className="kpi-label">Net Savings</div>
          <div
            className="kpi-value"
            style={{ color: stats.netSavings >= 0 ? 'var(--green)' : 'var(--red)' }}
          >
            {formatINR(stats.netSavings)}
          </div>
          <div className="kpi-sub">Income minus net expenses</div>
        </div>
        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View transfer transactions in this period' : undefined}
          onClick={() => drill({ type: 'transfer' })}
          data-testid="kpi-transfer-card"
        >
          <div className="kpi-label">Transfers (Excluded)</div>
          <div className="kpi-value">{formatINR(stats.totalTransfers)}</div>
          <div className="kpi-sub">Self &amp; credit card payments</div>
        </div>
        <div
          className="kpi-card"
          data-testid="unconfirmed-credits-kpi"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View unconfirmed credits in Transactions' : undefined}
          onClick={() => drill({ type: 'income', status: 'review' })}
        >
          <div className="kpi-label">Unconfirmed Credits</div>
          <div
            className="kpi-value"
            style={{ color: stats.unconfirmedCreditsCount > 0 ? 'var(--amber)' : 'var(--muted)' }}
          >
            {formatINR(stats.unconfirmedCreditsAmount)}
          </div>
          <div className="kpi-sub">
            {stats.unconfirmedCreditsCount} pending review (excluded from income)
          </div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="card" data-testid="spending-by-category-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Spending by Category</h3>
            {onDrillDown && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Click a bar to view transactions
              </span>
            )}
          </div>
          {stats.byCategory.length === 0 ? (
            <div className="empty-state">No expenses in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={stats.byCategory.slice(0, 10)}
                layout="vertical"
                margin={{ left: 20, right: 20 }}
                style={{ cursor: 'pointer' }}
                onClick={(state) => {
                  if (barHandledRef.current) return;
                  if (state?.activeLabel) {
                    drill({ category: String(state.activeLabel) });
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis type="number" stroke="#93a3be" fontSize={12} />
                <YAxis type="category" dataKey="category" width={130} stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number) => formatINR(v)}
                />
                <Bar
                  dataKey="net"
                  name="Net Spend"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const cat = (entry as unknown as { category?: string; payload?: { category?: string } })?.payload?.category ??
                      (entry as unknown as { category?: string })?.category;
                    if (cat) {
                      markBarHandled();
                      drill({ category: cat });
                    }
                  }}
                >
                  {stats.byCategory.slice(0, 10).map((entry, idx) => (
                    <Cell key={entry.category} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card" data-testid="income-expense-time-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Income vs Expense Over Time</h3>
            {onDrillDown && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Click any bar or month to filter
              </span>
            )}
          </div>
          {stats.byMonth.length === 0 ? (
            <div className="empty-state">No monthly data in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={stats.byMonth}
                style={{ cursor: 'pointer' }}
                onClick={(state) => {
                  if (barHandledRef.current) return;
                  if (state?.activeLabel) {
                    const ym = String(state.activeLabel);
                    if (/^\d{4}-\d{2}$/.test(ym)) {
                      onDrillDown?.(monthDateBounds(ym));
                    }
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="month" stroke="#93a3be" fontSize={12} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number) => formatINR(v)}
                />
                <Legend />
                <Bar
                  dataKey="income"
                  name="Income"
                  fill="#22c55e"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const ym = (entry as unknown as { month?: string; payload?: { month?: string } })?.payload?.month ??
                      (entry as unknown as { month?: string })?.month;
                    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                      markBarHandled();
                      onDrillDown?.({ ...monthDateBounds(ym), type: 'income' });
                    }
                  }}
                />
                <Bar
                  dataKey="expense"
                  name="Expense"
                  fill="#ef4444"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const ym = (entry as unknown as { month?: string; payload?: { month?: string } })?.payload?.month ??
                      (entry as unknown as { month?: string })?.month;
                    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                      markBarHandled();
                      onDrillDown?.({ ...monthDateBounds(ym), type: 'expense' });
                    }
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};
