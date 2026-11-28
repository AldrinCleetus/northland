import React, { useMemo, useRef } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DateRange,
  getCategoryColor,
  OverviewInsights,
  TransactionFilterState,
} from '../../core';

export function formatINR(n: number): string {
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatSignedINR(n: number): string {
  const abs = Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return `${n >= 0 ? '+' : '-'}₹${abs}`;
}

export const DARK_TOOLTIP_PROPS = {
  contentStyle: { background: '#121826', border: '1px solid #25324a', color: '#e6e9f2' },
  labelStyle: { color: '#e6e9f2' },
  itemStyle: { color: '#e6e9f2' },
  cursor: { fill: 'rgba(255, 255, 255, 0.06)' },
} as const;

interface PeriodBarProps {
  dateRange: DateRange;
  preset: string;
  comparePrevious: boolean;
  previousRange: DateRange | null;
  onSelectPreset: (preset: string) => void;
  onChangeRange: (range: DateRange) => void;
  onToggleComparePrevious: () => void;
}

export const PeriodFilterBar: React.FC<PeriodBarProps> = ({
  dateRange,
  preset,
  comparePrevious,
  previousRange,
  onSelectPreset,
  onChangeRange,
  onToggleComparePrevious,
}) => (
  <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
    <span className="muted" style={{ fontSize: '0.85rem' }}>
      Period:
    </span>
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
        data-testid={`period-preset-${p.id}`}
        className={`btn btn-sm ${preset === p.id ? 'btn-primary' : ''}`}
        onClick={() => onSelectPreset(p.id)}
      >
        {p.label}
      </button>
    ))}

    <label
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', cursor: 'pointer' }}
      title="Compare selected date range against an equal-length preceding period"
    >
      <input
        type="checkbox"
        data-testid="compare-prev-toggle"
        checked={comparePrevious}
        onChange={onToggleComparePrevious}
      />
      Compare to previous period
      {comparePrevious && previousRange?.from && previousRange?.to && (
        <span className="muted" style={{ fontSize: '0.75rem' }}>
          ({previousRange.from} → {previousRange.to})
        </span>
      )}
    </label>

    <div className="form-row" style={{ marginLeft: 'auto' }}>
      <input
        type="date"
        aria-label="From date"
        data-testid="overview-date-from"
        value={dateRange.from ?? ''}
        onChange={(e) => onChangeRange({ ...dateRange, from: e.target.value || undefined })}
      />
      <span className="muted">to</span>
      <input
        type="date"
        aria-label="To date"
        data-testid="overview-date-to"
        value={dateRange.to ?? ''}
        onChange={(e) => onChangeRange({ ...dateRange, to: e.target.value || undefined })}
      />
    </div>
  </div>
);

function monthDateBounds(ym: string): { dateFrom: string; dateTo: string } {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    dateFrom: `${ym}-01`,
    dateTo: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

interface OverviewStatsProps {
  insights: OverviewInsights;
  dateRange: DateRange;
  preset: string;
  comparePrevious: boolean;
  onSelectPreset: (preset: string) => void;
  onChangeRange: (range: DateRange) => void;
  onToggleComparePrevious: () => void;
  onDrillDown?: (patch: Partial<TransactionFilterState>) => void;
  onOpenReview?: (reason?: string) => void;
}

export const OverviewStats: React.FC<OverviewStatsProps> = ({
  insights,
  dateRange,
  preset,
  comparePrevious,
  onSelectPreset,
  onChangeRange,
  onToggleComparePrevious,
  onDrillDown,
  onOpenReview,
}) => {
  const {
    stats,
    previousRange,
    savingsRate,
    avgSpendPerDay,
    projectedMonthEndSpend,
    deltas,
    topCategories,
    cumulativeThisLabel,
    cumulativeLastLabel,
    cumulativeByDay,
    topPayees,
  } = insights;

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

  const rankedCatNames = useMemo(
    () => topCategories.filter((c) => !c.isOther).map((c) => c.category),
    [topCategories]
  );

  const renderDelta = (value: number | null | undefined, invertColors = false, suffix = '') => {
    if (!comparePrevious) return null;
    if (value === null || value === undefined) {
      return (
        <div className="muted" style={{ fontSize: '0.75rem' }}>
          Select a bounded date range to compare
        </div>
      );
    }
    const isGood = invertColors ? value <= 0 : value >= 0;
    const text = suffix ? `${value >= 0 ? '+' : ''}${value}${suffix}` : formatSignedINR(value);
    return (
      <div
        style={{ fontSize: '0.78rem', color: isGood ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}
        data-testid="kpi-delta"
      >
        {text} vs prev
      </div>
    );
  };

  return (
    <div>
      <PeriodFilterBar
        dateRange={dateRange}
        preset={preset}
        comparePrevious={comparePrevious}
        previousRange={previousRange}
        onSelectPreset={onSelectPreset}
        onChangeRange={onChangeRange}
        onToggleComparePrevious={onToggleComparePrevious}
      />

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
          {renderDelta(deltas?.incomeDelta)}
          <div className="kpi-sub">{stats.transactionCount} transactions in range</div>
        </div>

        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View spending transactions in this period' : undefined}
          onClick={() => drill({ type: 'expense' })}
          data-testid="kpi-expense-card"
        >
          <div className="kpi-label">Total Spending</div>
          <div className="kpi-value" style={{ color: 'var(--red)' }}>
            {formatINR(stats.totalExpense)}
          </div>
          {renderDelta(deltas?.expenseDelta, true)}
          <div className="kpi-sub">Refunds netted: {formatINR(stats.totalRefunds)}</div>
        </div>

        <div
          className="kpi-card"
          style={onDrillDown ? { cursor: 'pointer' } : undefined}
          title={onDrillDown ? 'View all transactions in this period' : undefined}
          onClick={() => drill({})}
          data-testid="kpi-net-card"
        >
          <div className="kpi-label">Net Saved</div>
          <div
            className="kpi-value"
            style={{ color: stats.netSavings >= 0 ? 'var(--green)' : 'var(--red)' }}
          >
            {formatINR(stats.netSavings)}
          </div>
          {renderDelta(deltas?.netDelta)}
          <div className="kpi-sub">Income minus net spending</div>
        </div>

        <div className="kpi-card" data-testid="kpi-savings-rate-card">
          <div className="kpi-label">Savings Rate</div>
          <div
            className="kpi-value"
            style={{
              color:
                savingsRate === null
                  ? 'var(--muted)'
                  : savingsRate >= 0
                    ? 'var(--green)'
                    : 'var(--red)',
            }}
          >
            {savingsRate !== null ? `${savingsRate}%` : '—'}
          </div>
          {renderDelta(deltas?.savingsRateDelta, false, ' pts')}
          <div className="kpi-sub">Net saved / total income</div>
        </div>

        <div className="kpi-card" data-testid="kpi-avg-day-card">
          <div className="kpi-label">Avg Spend / Day</div>
          <div className="kpi-value">{formatINR(avgSpendPerDay)}</div>
          {renderDelta(deltas?.avgSpendPerDayDelta, true)}
          <div className="kpi-sub">Across {insights.spanDays} day(s)</div>
        </div>

        <div className="kpi-card" data-testid="kpi-projected-card">
          <div className="kpi-label">Projected Month-End</div>
          <div className="kpi-value">
            {projectedMonthEndSpend !== null ? formatINR(projectedMonthEndSpend) : '—'}
          </div>
          <div className="kpi-sub">
            {projectedMonthEndSpend !== null
              ? 'At current month daily pace'
              : 'Available when viewing current month'}
          </div>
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
          style={{ cursor: 'pointer' }}
          title="Open review queue for unconfirmed credits"
          onClick={() =>
            onOpenReview
              ? onOpenReview('unclassified_credit')
              : drill({ type: 'income', status: 'review' })
          }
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
        {/* 1. Income vs spending by month with net line */}
        <div className="card" data-testid="income-expense-time-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Income vs Spending by Month</h3>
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
              <ComposedChart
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
                <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(v: number) => formatINR(v)} />
                <Legend />
                <Bar
                  dataKey="income"
                  name="Income"
                  fill="#22c55e"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const ym =
                      (entry as unknown as { month?: string; payload?: { month?: string } })?.payload
                        ?.month ?? (entry as unknown as { month?: string })?.month;
                    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                      markBarHandled();
                      onDrillDown?.({ ...monthDateBounds(ym), type: 'income' });
                    }
                  }}
                />
                <Bar
                  dataKey="expense"
                  name="Spending"
                  fill="#ef4444"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const ym =
                      (entry as unknown as { month?: string; payload?: { month?: string } })?.payload
                        ?.month ?? (entry as unknown as { month?: string })?.month;
                    if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                      markBarHandled();
                      onDrillDown?.({ ...monthDateBounds(ym), type: 'expense' });
                    }
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="net"
                  name="Net Saved"
                  stroke="#4f8cff"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* 2. Spending by category (top 8 + Other) */}
        <div className="card" data-testid="spending-by-category-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Spending by Category (Top 8 + Other)</h3>
            {onDrillDown && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Click a category to drill down
              </span>
            )}
          </div>
          {topCategories.length === 0 ? (
            <div className="empty-state">No expenses in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={topCategories}
                layout="vertical"
                margin={{ left: 20, right: 20 }}
                style={{ cursor: 'pointer' }}
                onClick={(state) => {
                  if (barHandledRef.current) return;
                  if (state?.activeLabel) {
                    const cat = String(state.activeLabel);
                    drill(cat === 'Other' ? { type: 'expense' } : { category: cat });
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis type="number" stroke="#93a3be" fontSize={12} />
                <YAxis type="category" dataKey="category" width={130} stroke="#93a3be" fontSize={12} />
                <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(v: number) => formatINR(v)} />
                <Bar
                  dataKey="net"
                  name="Net Spend"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const cat =
                      (entry as unknown as { category?: string; payload?: { category?: string } })
                        ?.payload?.category ?? (entry as unknown as { category?: string })?.category;
                    if (cat) {
                      markBarHandled();
                      drill(cat === 'Other' ? { type: 'expense' } : { category: cat });
                    }
                  }}
                >
                  {topCategories.map((entry) => (
                    <Cell
                      key={entry.category}
                      fill={getCategoryColor(entry.category, rankedCatNames)}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* 3. Cumulative spending this month vs last month */}
        <div className="card" data-testid="cumulative-month-chart">
          <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem' }}>
            Cumulative Spending: {cumulativeThisLabel} vs {cumulativeLastLabel}
          </h3>
          {cumulativeByDay.every((d) => (d.thisMonth ?? 0) === 0 && (d.lastMonth ?? 0) === 0) ? (
            <div className="empty-state">No spending data for these months.</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={cumulativeByDay}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="day" stroke="#93a3be" fontSize={12} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  labelFormatter={(d) => `Day ${d}`}
                  formatter={(v: number) => formatINR(v)}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="thisMonth"
                  name={cumulativeThisLabel}
                  stroke="#4f8cff"
                  strokeWidth={2.5}
                  dot={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="lastMonth"
                  name={cumulativeLastLabel}
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* 4. Top 10 payees/merchants */}
        <div className="card" data-testid="top-payees-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Top 10 Payees by Spend</h3>
            {onDrillDown && (
              <span className="muted" style={{ fontSize: '0.75rem' }}>
                Click a payee to search transactions
              </span>
            )}
          </div>
          {topPayees.length === 0 ? (
            <div className="empty-state">No payees in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart
                data={topPayees}
                layout="vertical"
                margin={{ left: 20, right: 20 }}
                style={{ cursor: 'pointer' }}
                onClick={(state) => {
                  if (barHandledRef.current) return;
                  if (state?.activeLabel) {
                    drill({ search: String(state.activeLabel) });
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis type="number" stroke="#93a3be" fontSize={12} />
                <YAxis type="category" dataKey="payee" width={130} stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(val: number, _name: string, props: { payload?: { count?: number } }) => [
                    `${formatINR(val)} (${props?.payload?.count ?? 0} txns)`,
                    'Total Spend',
                  ]}
                />
                <Bar
                  dataKey="spend"
                  name="Spend"
                  fill="#06b6d4"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const payee =
                      (entry as unknown as { payee?: string; payload?: { payee?: string } })
                        ?.payload?.payee ?? (entry as unknown as { payee?: string })?.payee;
                    if (payee) {
                      markBarHandled();
                      drill({ search: payee });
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
