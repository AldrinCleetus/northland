import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CATEGORY_COLOR_PALETTE,
  DateRange,
  getCategoryColor,
  HeatmapDay,
  InsightsData,
  TransactionFilterState,
} from '../../core';
import { DARK_TOOLTIP_PROPS, formatINR, formatSignedINR, PeriodFilterBar } from './OverviewStats';

interface InsightsViewProps {
  insights: InsightsData;
  dateRange: DateRange;
  preset: string;
  comparePrevious: boolean;
  previousRange: DateRange | null;
  onSelectPreset: (preset: string) => void;
  onChangeRange: (range: DateRange) => void;
  onToggleComparePrevious: () => void;
  onDrillDown: (patch: Partial<TransactionFilterState>) => void;
  onOpenReview: (reason?: string) => void;
}

const HEATMAP_COLORS: Record<HeatmapDay['level'], string> = {
  0: '#1a2030',
  1: '#1e3a5f',
  2: '#2563eb',
  3: '#f59e0b',
  4: '#ef4444',
};

function formatPct(pct: number | null): string {
  if (pct === null) return '—';
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  insights,
  dateRange,
  preset,
  comparePrevious,
  previousRange,
  onSelectPreset,
  onChangeRange,
  onToggleComparePrevious,
  onDrillDown,
  onOpenReview,
}) => {
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);

  const rangeFilter = {
    dateFrom: dateRange.from ?? '',
    dateTo: dateRange.to ?? '',
  };

  const trendRankedCats = useMemo(
    () => insights.categoryTrendCategories.filter((c) => c !== 'Other'),
    [insights.categoryTrendCategories]
  );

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

      {/* 12. Data quality card */}
      <div className="kpi-grid" data-testid="insights-data-quality">
        <div
          className="kpi-card"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenReview()}
          title="Open Review Queue"
        >
          <div className="kpi-label">Items in Review</div>
          <div
            className="kpi-value"
            style={{ color: insights.dataQuality.reviewCount > 0 ? 'var(--amber)' : 'var(--green)' }}
          >
            {insights.dataQuality.reviewCount}
          </div>
          <div className="kpi-sub">Click to open review queue →</div>
        </div>
        <div
          className="kpi-card"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenReview('unclassified_credit')}
          title="Open Review Queue (unconfirmed credits)"
        >
          <div className="kpi-label">Unconfirmed Credits</div>
          <div
            className="kpi-value"
            style={{
              color: insights.dataQuality.unconfirmedCreditsCount > 0 ? 'var(--amber)' : 'var(--muted)',
            }}
          >
            {insights.dataQuality.unconfirmedCreditsCount} ({formatINR(insights.dataQuality.unconfirmedCreditsAmount)})
          </div>
          <div className="kpi-sub">Excluded from income until confirmed →</div>
        </div>
        <div
          className="kpi-card"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenReview('unknown_account')}
          title="Open Review Queue (unknown account rows)"
        >
          <div className="kpi-label">Rows on "unknown"</div>
          <div
            className="kpi-value"
            style={{
              color: insights.dataQuality.unknownAccountCount > 0 ? 'var(--amber)' : 'var(--green)',
            }}
          >
            {insights.dataQuality.unknownAccountCount}
          </div>
          <div className="kpi-sub">Click to review / assign account →</div>
        </div>
        <div
          className="kpi-card"
          style={{ cursor: 'pointer' }}
          onClick={() => onOpenReview('possible_duplicate')}
          title="Open Review Queue (possible duplicates)"
        >
          <div className="kpi-label">Possible Duplicates</div>
          <div
            className="kpi-value"
            style={{
              color: insights.dataQuality.possibleDuplicateCount > 0 ? 'var(--amber)' : 'var(--green)',
            }}
          >
            {insights.dataQuality.possibleDuplicateCount}
          </div>
          <div className="kpi-sub">Click to inspect in review queue →</div>
        </div>
      </div>

      {/* 5 & 11: Category Trend + Account Usage Donut */}
      <div className="charts-grid" style={{ marginBottom: 16 }}>
        <div className="card" data-testid="insights-category-trend">
          <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem' }}>
            Category Trend by Month (Top 6 + Other)
          </h3>
          {insights.categoryTrendRows.length === 0 ? (
            <div className="empty-state">No spending data in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={insights.categoryTrendRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="month" stroke="#93a3be" fontSize={12} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip {...DARK_TOOLTIP_PROPS} formatter={(v: number) => formatINR(v)} />
                <Legend />
                {insights.categoryTrendCategories.map((cat) => (
                  <Bar
                    key={cat}
                    dataKey={cat}
                    stackId="cat"
                    fill={getCategoryColor(cat, trendRankedCats)}
                    cursor="pointer"
                    onClick={() =>
                      onDrillDown({
                        ...rangeFilter,
                        ...(cat === 'Other' ? { type: 'expense' } : { category: cat }),
                      })
                    }
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card" data-testid="insights-account-usage">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Spending by Payment Account</h3>
            <span className="muted" style={{ fontSize: '0.75rem' }}>
              Click a slice to view transactions
            </span>
          </div>
          {insights.accountUsage.length === 0 ? (
            <div className="empty-state">No account spending in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={insights.accountUsage}
                  dataKey="spend"
                  nameKey="account"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={95}
                  paddingAngle={2}
                  style={{ cursor: 'pointer' }}
                  onClick={(entry) => {
                    const acc = (entry as unknown as { account?: string })?.account;
                    if (acc) onDrillDown({ ...rangeFilter, account: acc });
                  }}
                >
                  {insights.accountUsage.map((entry, idx) => (
                    <Cell
                      key={entry.account}
                      fill={CATEGORY_COLOR_PALETTE[idx % CATEGORY_COLOR_PALETTE.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(val: number, _name: string, props: { payload?: { sharePct?: number; count?: number } }) => [
                    `${formatINR(val)} (${props?.payload?.sharePct ?? 0}%, ${props?.payload?.count ?? 0} txns)`,
                    'Spend',
                  ]}
                />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 7. Spending Calendar Heatmap */}
      <div className="card" style={{ marginBottom: 16 }} data-testid="insights-calendar-heatmap">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Spending Calendar Heatmap</h3>
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              {hoveredDay
                ? `${hoveredDay.date}: ${formatINR(hoveredDay.total)} (${hoveredDay.count} txns)${hoveredDay.topItem ? ` · Top: ${hoveredDay.topItem} (${formatINR(hoveredDay.topAmount)})` : ''}`
                : 'Hover a day for details · Click a day to filter transactions'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.75rem' }} className="muted">
            <span>Less</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 2,
                  background: HEATMAP_COLORS[lvl],
                  display: 'inline-block',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              />
            ))}
            <span>More</span>
          </div>
        </div>
        {insights.heatmapDays.length === 0 ? (
          <div className="empty-state">No daily spending in this period.</div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridAutoFlow: 'column',
              gridTemplateRows: 'repeat(7, 14px)',
              gap: 3,
              overflowX: 'auto',
              paddingBottom: 4,
            }}
          >
            {insights.heatmapDays.map((day) => (
              <button
                key={day.date}
                type="button"
                data-testid={`heatmap-day-${day.date}`}
                aria-label={`${day.date}: ${formatINR(day.total)}`}
                title={`${day.date}\nTotal: ${formatINR(day.total)} (${day.count} txns)${day.topItem ? `\nTop: ${day.topItem} (${formatINR(day.topAmount)})` : ''}`}
                onMouseEnter={() => setHoveredDay(day)}
                onFocus={() => setHoveredDay(day)}
                onClick={() => onDrillDown({ dateFrom: day.date, dateTo: day.date })}
                style={{
                  width: 14,
                  height: 14,
                  padding: 0,
                  borderRadius: 2,
                  border: '1px solid rgba(255,255,255,0.06)',
                  background: HEATMAP_COLORS[day.level],
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* 8. Spend by Weekday and Hour of Day */}
      <div className="charts-grid" style={{ marginBottom: 16 }}>
        <div className="card" data-testid="insights-weekday-chart">
          <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem' }}>Spend by Day of Week</h3>
          {insights.weekdaySpend.every((w) => w.spend === 0) ? (
            <div className="empty-state">No weekday spend data.</div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={insights.weekdaySpend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="label" stroke="#93a3be" fontSize={12} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number, _n: string, props: { payload?: { count?: number } }) => [
                    `${formatINR(v)} (${props?.payload?.count ?? 0} txns)`,
                    'Spend',
                  ]}
                />
                <Bar dataKey="spend" name="Spend" fill="#4f8cff" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card" data-testid="insights-hour-chart">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>Spend by Hour of Day</h3>
            {insights.missingTimeCount > 0 && (
              <span className="muted" style={{ fontSize: '0.75rem' }} data-testid="insights-skipped-time-note">
                Skipped {insights.missingTimeCount} row(s) without time
              </span>
            )}
          </div>
          {insights.hourSpend.every((h) => h.count === 0) ? (
            <div className="empty-state">No transactions with time of day in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={insights.hourSpend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="label" stroke="#93a3be" fontSize={10} interval={2} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number, _n: string, props: { payload?: { count?: number } }) => [
                    `${formatINR(v)} (${props?.payload?.count ?? 0} txns)`,
                    'Spend',
                  ]}
                />
                <Bar dataKey="spend" name="Spend" fill="#a855f7" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 10. Income by Source & Income vs Spending Ratio */}
      <div className="charts-grid" style={{ marginBottom: 16 }}>
        <div className="card" data-testid="insights-income-sources">
          <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem' }}>Income by Source</h3>
          {insights.incomeBySource.length === 0 ? (
            <div className="empty-state">No confirmed income in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={insights.incomeBySource} layout="vertical" margin={{ left: 20, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis type="number" stroke="#93a3be" fontSize={12} />
                <YAxis type="category" dataKey="source" width={120} stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number, _n: string, props: { payload?: { count?: number } }) => [
                    `${formatINR(v)} (${props?.payload?.count ?? 0} txns)`,
                    'Income',
                  ]}
                />
                <Bar
                  dataKey="total"
                  name="Income"
                  fill="#22c55e"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const src = (entry as unknown as { source?: string; payload?: { source?: string } })?.payload?.source ??
                      (entry as unknown as { source?: string })?.source;
                    if (src) onDrillDown({ ...rangeFilter, type: 'income', search: src });
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card" data-testid="insights-income-ratio">
          <h3 style={{ margin: '0 0 12px', fontSize: '0.98rem' }}>
            Monthly Income / Spending Ratio
          </h3>
          {insights.monthlyRatio.length === 0 ? (
            <div className="empty-state">No monthly data in this period.</div>
          ) : (
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={insights.monthlyRatio}>
                <CartesianGrid strokeDasharray="3 3" stroke="#25324a" />
                <XAxis dataKey="month" stroke="#93a3be" fontSize={12} />
                <YAxis stroke="#93a3be" fontSize={12} />
                <Tooltip
                  {...DARK_TOOLTIP_PROPS}
                  formatter={(v: number) => `${v}x`}
                />
                <Line
                  type="monotone"
                  dataKey="ratio"
                  name="Income / Spend"
                  stroke="#06b6d4"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 6. Category Change Table */}
      <div className="card" style={{ marginBottom: 16 }} data-testid="insights-category-change-table">
        <h3 style={{ margin: '0 0 10px', fontSize: '0.98rem' }}>Category Change Comparison</h3>
        {insights.categoryChanges.length === 0 ? (
          <div className="empty-state">No category data in this period.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="num">Current</th>
                  <th className="num">Prev Period</th>
                  <th className="num">vs Prev</th>
                  <th className="num">3-Mo Avg</th>
                  <th className="num">vs 3-Mo Avg</th>
                </tr>
              </thead>
              <tbody>
                {insights.categoryChanges.map((row) => (
                  <tr
                    key={row.category}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onDrillDown({ ...rangeFilter, category: row.category })}
                  >
                    <td>
                      <strong>{row.category}</strong>
                    </td>
                    <td className="num">{formatINR(row.currentSpend)}</td>
                    <td className="num">{row.prevSpend !== null ? formatINR(row.prevSpend) : '—'}</td>
                    <td
                      className="num"
                      style={{
                        color:
                          row.vsPrevAbs === null
                            ? 'var(--muted)'
                            : row.vsPrevAbs > 0
                              ? 'var(--red)'
                              : 'var(--green)',
                      }}
                    >
                      {row.vsPrevAbs !== null
                        ? `${formatSignedINR(row.vsPrevAbs)} (${formatPct(row.vsPrevPct)})`
                        : '—'}
                    </td>
                    <td className="num">{formatINR(row.avg3mSpend)}</td>
                    <td
                      className="num"
                      style={{ color: row.vsAvgAbs > 0 ? 'var(--red)' : 'var(--green)' }}
                    >
                      {formatSignedINR(row.vsAvgAbs)} ({formatPct(row.vsAvgPct)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 9. Largest 10 & Unusual Spending */}
      <div className="two-col">
        <div className="card" data-testid="insights-largest-txns">
          <h3 style={{ margin: '0 0 10px', fontSize: '0.98rem' }}>Largest 10 Expenses</h3>
          {insights.largestExpenses.length === 0 ? (
            <div className="empty-state">No expenses in this period.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Payee</th>
                    <th>Category</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {insights.largestExpenses.map((tx) => (
                    <tr
                      key={tx.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onDrillDown({ dateFrom: tx.date, dateTo: tx.date, search: tx.name })}
                    >
                      <td className="muted">{tx.date}</td>
                      <td>
                        <strong>{tx.name}</strong>
                      </td>
                      <td>{tx.category}</td>
                      <td className="num">{formatINR(tx.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card" data-testid="insights-unusual-spending">
          <h3 style={{ margin: '0 0 10px', fontSize: '0.98rem' }}>
            Unusual Spending (&gt;3× Payee Median)
          </h3>
          {insights.unusualSpending.length === 0 ? (
            <div className="empty-state">No outliers (requires ≥3 prior transactions per payee).</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Payee</th>
                    <th className="num">Amount</th>
                    <th className="num">Prior Median</th>
                    <th className="num">Ratio</th>
                  </tr>
                </thead>
                <tbody>
                  {insights.unusualSpending.map((u) => (
                    <tr
                      key={u.tx.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onDrillDown({ dateFrom: u.tx.date, dateTo: u.tx.date, search: u.payee })}
                    >
                      <td className="muted">{u.tx.date}</td>
                      <td>
                        <strong>{u.payee}</strong>
                      </td>
                      <td className="num" style={{ color: 'var(--red)' }}>
                        {formatINR(u.amount)}
                      </td>
                      <td className="num">{formatINR(u.median)}</td>
                      <td className="num">
                        <span className="badge badge-warn">{u.ratio}×</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
