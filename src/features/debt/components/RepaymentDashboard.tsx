import { MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTFallback } from '../../../shared/lib/useTFallback';
import { formatMonthKey } from '../../../shared/lib/i18nDate';
import type { DebtItem, RepaymentRecord } from '../model/debtMetrics';
import { getRepaymentBreakdownColor, getRepaymentOverview } from '../model/repaymentOverview';
import { formatCurrency, formatCurrencyAuto } from '../../../shared/lib/format';
import { roundMoney } from '../../../shared/lib/money';
import { prefersReducedMotion } from '../../../shared/lib/motion';

interface RepaymentDashboardProps {
  debts: DebtItem[];
  repaymentRecords: RepaymentRecord[];
  onMarkCurrentPayment?: (debtId: string, amount: number) => void;
  onSetRepaymentDay?: (debtId: string, day: number) => void;
}

const DEBT_TYPE_LABELS: Record<DebtItem['type'], string> = {
  'credit-card': '信用卡',
  'consumer-loan': '消费贷',
  loan: '贷款'
};

const DEBT_TYPE_KEYS: Record<DebtItem['type'], string> = {
  'credit-card': 'repayment.dashboard.type.creditCard',
  'consumer-loan': 'repayment.dashboard.type.consumerLoan',
  loan: 'repayment.dashboard.type.loan'
};

function useMountedProgress(target: number, durationMs = 700) {
  const [value, setValue] = useState(0);
  const frameRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    startRef.current = null;
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
    }
    if (prefersReducedMotion()) {
      setValue(target);
      return;
    }

    const step = (now: number) => {
      if (startRef.current === null) startRef.current = now;
      const elapsed = now - startRef.current;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(roundMoney(eased * target));
      if (t < 1) {
        frameRef.current = requestAnimationFrame(step);
      }
    };

    frameRef.current = requestAnimationFrame(step);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [target, durationMs]);

  return value;
}

function ProgressRing({
  progress,
  size = 132,
  stroke = 10,
  totalLabel,
  paidLabel
}: {
  progress: number;
  size?: number;
  stroke?: number;
  totalLabel: string;
  paidLabel: string;
}) {
  const tf = useTFallback();
  const resolvedTotalLabel = totalLabel ?? tf('repayment.dashboard.monthlyDue', '每月应还');
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const animated = useMountedProgress(progress, 800);
  const dash = circumference * animated;

  return (
    <div className="repayment-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-bg-subtle)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="repayment-ring-progress"
        />
      </svg>
      <div className="repayment-ring-center">
        <span className="repayment-ring-progress-text">{Math.round(animated * 100)}%</span>
        <span className="repayment-ring-label">{resolvedTotalLabel}</span>
        <span className="repayment-ring-sub">{paidLabel}</span>
      </div>
    </div>
  );
}

function BreakdownDonut({
  segments,
  totalLabel
}: {
  segments: Array<{ id: string; name: string; payment: number; color: string }>;
  totalLabel?: string;
}) {
  const tf = useTFallback();
  const resolvedTotalLabel = totalLabel ?? tf('repayment.dashboard.monthlyDue', '每月应还');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const total = segments.reduce((sum, s) => sum + s.payment, 0);
  const size = 180;
  const stroke = 22;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  let cursor = 0;
  const arcs = segments.map((seg, index) => {
    const fraction = total > 0 ? seg.payment / total : 0;
    const dash = fraction * circumference;
    const offset = -cursor * circumference;
    cursor += fraction;
    return { ...seg, dash, offset, index };
  });

  if (segments.length === 0) {
    return (
      <div className="repayment-donut-empty">
        <span>{tf('repayment.dashboard.noActiveDebt', '暂无活跃负债')}</span>
      </div>
    );
  }

  return (
    <div className="repayment-donut">
      {/* 环心文案是 absolute 定位,必须和进度环共用同一个定位父级。
          直接挂在 .repayment-donut 上时,它的父级是「环 + 图例」换行后的整块外框,
          环心就会跑到环的左边去(宽卡片里尤其明显)。 */}
      <div className="repayment-donut-ring">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-bg-subtle)"
              strokeWidth={stroke}
            />
            {arcs.map((arc) => (
              <circle
                key={arc.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth={stroke}
                strokeDasharray={`${mounted ? arc.dash : 0} ${circumference}`}
                strokeDashoffset={arc.offset}
                className={`repayment-donut-arc${hoverIndex === arc.index ? ' is-active' : ''}`}
                style={{
                  transition: 'opacity 150ms ease, filter 150ms ease, stroke-dasharray 700ms ease'
                }}
                onMouseEnter={() => setHoverIndex(arc.index)}
                onMouseLeave={() => setHoverIndex(null)}
              />
            ))}
          </g>
        </svg>
        <div className="repayment-donut-center">
          <span className="repayment-donut-total">{formatCurrencyAuto(total)}</span>
          <span className="repayment-donut-label">{resolvedTotalLabel}</span>
        </div>
      </div>
      <ul className="repayment-donut-legend">
        {segments.map((seg, index) => (
          <li
            key={seg.id}
            className={hoverIndex === index ? 'is-active' : ''}
            onMouseEnter={() => setHoverIndex(index)}
            onMouseLeave={() => setHoverIndex(null)}
          >
            <span className="repayment-donut-dot" style={{ background: seg.color }} />
            <span className="repayment-donut-name">{seg.name}</span>
            <span className="repayment-donut-value">{formatCurrency(seg.payment)}</span>
            <span className="repayment-donut-pct">
              {total > 0 ? Math.round((seg.payment / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function buildSmoothPath(
  points: Array<{ x: number; y: number }>,
  bounds?: { minY: number; maxY: number }
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  const tension = 1;
  return points.slice(0, -1).reduce(
    (path, point, index) => {
      const next = points[index + 1];
      const previous = points[index - 1] ?? point;
      const afterNext = points[index + 2] ?? next;
      const controlOne = {
        x: point.x + ((next.x - previous.x) / 6) * tension,
        y: point.y + ((next.y - previous.y) / 6) * tension
      };
      const controlTwo = {
        x: next.x - ((afterNext.x - point.x) / 6) * tension,
        y: next.y - ((afterNext.y - point.y) / 6) * tension
      };

      if (bounds) {
        controlOne.y = Math.max(bounds.minY, Math.min(bounds.maxY, controlOne.y));
        controlTwo.y = Math.max(bounds.minY, Math.min(bounds.maxY, controlTwo.y));
      }

      return `${path} C ${controlOne.x.toFixed(2)} ${controlOne.y.toFixed(2)}, ${controlTwo.x.toFixed(2)} ${controlTwo.y.toFixed(2)}, ${next.x.toFixed(2)} ${next.y.toFixed(2)}`;
    },
    `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  );
}

function ProjectionLineChart({
  data,
  onHoverMonthChange
}: {
  data: Array<{ monthKey?: string; monthLabel: string; total: number }>;
  onHoverMonthChange?: (index: number | null) => void;
}) {
  const tf = useTFallback();
  const { i18n } = useTranslation();
  // X 轴月份刻度跟随界面语言:中文 `11月`,英文 `Nov`(统一走 Intl.DateTimeFormat)。
  const monthTick = (item: { monthKey?: string; monthLabel: string }) =>
    item.monthKey
      ? formatMonthKey(item.monthKey, i18n.language) || item.monthLabel
      : item.monthLabel;
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const width = 620;
  const height = 228;
  const padding = { top: 36, right: 24, bottom: 32, left: 24 };
  const totals = data.map((item) => Math.max(0, item.total));
  const rawMax = Math.max(...totals, 1);
  // 还款金额是绝对值而不是价格走势：从当期最小值截断，会把仍需还款的月份
  // 误画在基线。固定以 ¥0 为基线，让每一期金额都按真实比例“浮”在零线上。
  const min = 0;
  const max = rawMax * 1.08;
  const spread = Math.max(1, max - min);
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const points = data.map((item, index) => ({
    ...item,
    x: padding.left + (index / Math.max(1, data.length - 1)) * plotWidth,
    y: padding.top + (1 - (Math.max(0, item.total) - min) / spread) * plotHeight
  }));
  const linePath = buildSmoothPath(points, {
    minY: padding.top,
    maxY: height - padding.bottom
  });
  const areaPath = points.length
    ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${(height - padding.bottom).toFixed(2)} L ${points[0].x.toFixed(2)} ${(height - padding.bottom).toFixed(2)} Z`
    : '';
  const activePoint = hoveredIndex === null ? null : points[hoveredIndex];
  const peakIndex = totals.indexOf(rawMax);
  const tooltipHorizontal = activePoint
    ? activePoint.x <= padding.left + 48
      ? 'start'
      : activePoint.x >= width - padding.right - 48
        ? 'end'
        : 'center'
    : 'center';
  const tooltipVertical = activePoint && activePoint.y < padding.top + 42 ? 'below' : 'above';
  // 窄列中同时标注首尾和峰值容易重叠；默认只突出峰值，其余月份在悬停时显示。
  const labelIndices = new Set([peakIndex]);

  function handlePointerMove(event: MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || points.length === 0) return;
    const chartX = ((event.clientX - rect.left) / rect.width) * width;
    const closestIndex = points.reduce(
      (best, point, index) =>
        Math.abs(point.x - chartX) < Math.abs(points[best].x - chartX) ? index : best,
      0
    );
    if (closestIndex !== hoveredIndex) {
      setHoveredIndex(closestIndex);
      onHoverMonthChange?.(closestIndex);
    }
  }

  return (
    <div
      className="repayment-projection"
      onMouseLeave={() => {
        setHoveredIndex(null);
        onHoverMonthChange?.(null);
      }}
    >
      <div className="repayment-projection-stage">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={tf('repayment.dashboard.chartAria', '未来六个月预计还款折线图')}
          onMouseMove={handlePointerMove}
        >
          <defs>
            <linearGradient id="repayment-projection-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((ratio) => (
            <line
              key={ratio}
              className="repayment-projection-grid"
              x1={padding.left}
              x2={width - padding.right}
              y1={padding.top + plotHeight * ratio}
              y2={padding.top + plotHeight * ratio}
            />
          ))}
          {points.map((point) => (
            <line
              key={`vertical-${point.monthLabel}`}
              className="repayment-projection-grid is-vertical"
              x1={point.x}
              x2={point.x}
              y1={padding.top}
              y2={height - padding.bottom}
            />
          ))}
          <path className="repayment-projection-area" d={areaPath} />
          <path className="repayment-projection-line" d={linePath} pathLength="1" />
          {points.map((point, index) => (
            <g key={point.monthLabel}>
              <circle
                className={`repayment-projection-point${hoveredIndex === index ? ' is-active' : ''}`}
                cx={point.x}
                cy={point.y}
                r={hoveredIndex === index ? 5 : 3.5}
              />
              {labelIndices.has(index) || hoveredIndex === index ? (
                <text
                  className={`repayment-projection-value${hoveredIndex === index ? ' is-active' : ''}`}
                  x={
                    point.x <= padding.left + 48
                      ? point.x + 6
                      : point.x >= width - padding.right - 48
                        ? point.x - 6
                        : point.x
                  }
                  y={Math.max(24, point.y - 16)}
                  textAnchor={
                    point.x <= padding.left + 48
                      ? 'start'
                      : point.x >= width - padding.right - 48
                        ? 'end'
                        : 'middle'
                  }
                >
                  {formatCurrencyAuto(point.total)}
                </text>
              ) : null}
            </g>
          ))}
          {activePoint ? (
            <line
              className="repayment-projection-cursor"
              x1={activePoint.x}
              x2={activePoint.x}
              y1={padding.top}
              y2={height - padding.bottom}
            />
          ) : null}
        </svg>
        {activePoint ? (
          <div
            className={`repayment-projection-tooltip is-${tooltipHorizontal} is-${tooltipVertical}`}
            style={{
              left: `${(activePoint.x / width) * 100}%`,
              top: `${(activePoint.y / height) * 100}%`
            }}
          >
            <span>{monthTick(activePoint)}</span>
            <strong>{formatCurrency(activePoint.total)}</strong>
          </div>
        ) : null}
      </div>
      <div className="repayment-projection-axis" aria-hidden="true">
        {data.map((item) => (
          <span key={item.monthLabel}>{monthTick(item)}</span>
        ))}
      </div>
    </div>
  );
}

export function RepaymentDashboard({
  debts,
  repaymentRecords,
  onMarkCurrentPayment,
  onSetRepaymentDay
}: RepaymentDashboardProps) {
  const tf = useTFallback();
  const { i18n } = useTranslation();
  const [editingRepaymentDayId, setEditingRepaymentDayId] = useState<string | null>(null);
  const [repaymentDayDraft, setRepaymentDayDraft] = useState('');
  const [hoveredProjectionIndex, setHoveredProjectionIndex] = useState<number | null>(null);
  const overview = useMemo(
    () => getRepaymentOverview({ debts, repaymentRecords }),
    [debts, repaymentRecords]
  );
  // 环图标题里的月份也要跟随语言(中文 `11月` / 英文 `Nov`)。
  const monthTick = (item: { monthKey?: string; monthLabel: string }) =>
    item.monthKey
      ? formatMonthKey(item.monthKey, i18n.language) || item.monthLabel
      : item.monthLabel;

  // 环图和预测图共用同一组品牌色。这样切换月份时，用户不需要重新记忆
  // 每一段代表哪笔负债。
  const repaymentColorById = useMemo(() => {
    const colors = new Map<string, string>();
    const ids = [
      ...overview.breakdown.map((item) => item.id),
      ...overview.monthlyProjection.flatMap((month) => month.items.map((item) => item.id))
    ];
    ids.forEach((id) => {
      if (!colors.has(id)) colors.set(id, getRepaymentBreakdownColor(colors.size));
    });
    return colors;
  }, [overview.breakdown, overview.monthlyProjection]);

  const selectedProjection =
    hoveredProjectionIndex === null
      ? null
      : (overview.monthlyProjection[hoveredProjectionIndex] ?? null);
  const donutSegments = selectedProjection
    ? selectedProjection.items.map((item, index) => ({
        id: item.id,
        name: item.name,
        payment: item.amount,
        color: repaymentColorById.get(item.id) ?? getRepaymentBreakdownColor(index)
      }))
    : overview.breakdown.map((item, index) => ({
        id: item.id,
        name: item.name,
        payment: item.payment,
        color: repaymentColorById.get(item.id) ?? getRepaymentBreakdownColor(index)
      }));

  const ringKey = `${overview.thisMonthTotal}|${overview.thisMonthPaid}|${overview.progress}`;

  if (overview.thisMonthTotal <= 0 && overview.breakdown.length === 0) {
    return null;
  }

  return (
    <section
      className="card repayment-dashboard"
      aria-label={tf('repayment.dashboard.title', '本月还款概览')}
    >
      <h2 className="repayment-dashboard-title">
        <span aria-hidden="true">📅</span> {tf('repayment.dashboard.title', '本月还款概览')}
      </h2>

      <div className="repayment-dashboard-grid">
        <div className="repayment-dashboard-hero">
          <div className="repayment-dashboard-total">
            <span className="repayment-dashboard-total-label">
              {tf('repayment.dashboard.monthTotal', '本月应还总额')}
            </span>
            <span className="repayment-dashboard-total-value">
              {formatCurrency(overview.thisMonthTotal)}
            </span>
            <div className="repayment-dashboard-total-meta">
              <span>
                {tf('repayment.dashboard.paidPrefix', '已还')}{' '}
                {formatCurrency(overview.thisMonthPaid)}
              </span>
              <span className="repayment-dashboard-sep">·</span>
              <span>
                {tf('repayment.dashboard.remainingPrefix', '待还')}{' '}
                {formatCurrency(overview.thisMonthRemaining)}
              </span>
            </div>
            {overview.nextDueDate ? (
              <span className="repayment-dashboard-next-due">
                {overview.nextDueDays !== null && overview.nextDueDays < 0
                  ? tf('repayment.dashboard.overduePrefix', '已逾期：')
                  : tf('repayment.dashboard.nextDuePrefix', '下一笔：')}
                {overview.nextDueDate}
                {overview.nextDueDays !== null
                  ? overview.nextDueDays === 0
                    ? tf('repayment.dashboard.dueTodaySuffix', '（今日到期）')
                    : overview.nextDueDays < 0
                      ? tf('repayment.dashboard.overdueDaysSuffix', '(已逾期 {days} 天)').replace(
                          '{days}',
                          String(Math.abs(overview.nextDueDays))
                        )
                      : tf('repayment.dashboard.dueInDaysSuffix', '({days} 天后)').replace(
                          '{days}',
                          String(overview.nextDueDays)
                        )
                  : ''}
              </span>
            ) : null}
          </div>
          <ProgressRing
            key={ringKey}
            progress={overview.progress}
            totalLabel={tf('repayment.dashboard.monthProgress', '本月进度')}
            paidLabel={`${tf('repayment.dashboard.paidPrefix', '已还')} ${formatCurrency(
              overview.thisMonthPaid
            )}`}
          />
        </div>

        <div className="repayment-dashboard-timeline">
          <h3 className="repayment-dashboard-section-title">
            {tf('repayment.dashboard.upcomingTitle', '未来还款')}
          </h3>
          {overview.breakdown.length === 0 ? (
            <p className="muted">
              {tf('repayment.dashboard.upcomingEmpty', '暂无活跃负债需要还款。')}
            </p>
          ) : (
            <ul className="repayment-timeline">
              {overview.breakdown.slice(0, 6).map((item) => (
                <li key={item.id}>
                  <div className="repayment-timeline-item-wrap">
                    <div
                      className={`repayment-timeline-item is-${item.tone}${item.isPaid ? ' is-paid' : ''}`}
                    >
                      <span className="repayment-timeline-dot" />
                      {item.iconUrl ? (
                        <img
                          className="repayment-timeline-brand-icon"
                          src={item.iconUrl}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <span className="repayment-timeline-info">
                        <span className="repayment-timeline-name">{item.name}</span>
                        <span className="repayment-timeline-type">
                          {item.isSimpleReminder
                            ? tf('repayment.dashboard.reminderType', '还款提醒')
                            : tf(
                                DEBT_TYPE_KEYS[item.type],
                                DEBT_TYPE_LABELS[item.type] ?? item.type
                              )}
                        </span>
                        <span className="repayment-timeline-amount">
                          {item.isSimpleReminder && item.payment <= 0
                            ? tf('repayment.dashboard.amountPending', '金额待补充')
                            : formatCurrency(item.payment)}
                        </span>
                      </span>
                      <span className="repayment-timeline-status">
                        <span className={`repayment-timeline-due is-${item.tone}`}>
                          {item.isSimpleReminder
                            ? item.dueDate || ''
                            : item.dueInDays === null
                              ? tf('repayment.dashboard.noDueDate', '未设还款日')
                              : item.dueInDays === 0
                                ? tf('repayment.dashboard.dueToday', '今日应还')
                                : item.dueInDays < 0
                                  ? tf(
                                      'repayment.dashboard.overdueDays',
                                      '已逾期 {days} 天'
                                    ).replace('{days}', String(Math.abs(item.dueInDays)))
                                  : tf('repayment.dashboard.dueInDays', '{days} 天后').replace(
                                      '{days}',
                                      String(item.dueInDays)
                                    )}
                        </span>
                        {item.isSimpleReminder ? (
                          <strong>{tf('repayment.dashboard.pending', '待处理')}</strong>
                        ) : item.dueInDays === null ? (
                          <button
                            type="button"
                            className="repayment-timeline-action"
                            onClick={() => {
                              setEditingRepaymentDayId(item.id);
                              setRepaymentDayDraft('');
                            }}
                            disabled={!onSetRepaymentDay}
                            aria-label={tf(
                              'repayment.dashboard.setDueDateAria',
                              '设置{name}还款日'
                            ).replace('{name}', item.name)}
                          >
                            {tf('repayment.dashboard.setDueDate', '设置还款日')}
                          </button>
                        ) : item.isPaid ? (
                          <strong>{tf('repayment.dashboard.paid', '✓ 已还')}</strong>
                        ) : (
                          <span className="repayment-timeline-action-group">
                            <button
                              type="button"
                              className="repayment-timeline-action"
                              onClick={() =>
                                onMarkCurrentPayment?.(
                                  item.id,
                                  Math.max(0, item.payment - item.paidAmount)
                                )
                              }
                              disabled={!onMarkCurrentPayment}
                              aria-label={tf(
                                'repayment.dashboard.registerAria',
                                '登记{name}本期还款'
                              ).replace('{name}', item.name)}
                            >
                              {tf('repayment.dashboard.registerPaid', '登记已还')}
                            </button>
                            <small>{tf('repayment.dashboard.needsConfirm', '需确认')}</small>
                          </span>
                        )}
                      </span>
                    </div>
                    {editingRepaymentDayId === item.id ? (
                      <form
                        className="repayment-timeline-day-editor"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const day = Number(repaymentDayDraft);
                          if (Number.isInteger(day) && day >= 1 && day <= 31) {
                            onSetRepaymentDay?.(item.id, day);
                            setEditingRepaymentDayId(null);
                          }
                        }}
                      >
                        <label>
                          {tf('repayment.card.dueDay', '还款日')}
                          <input
                            autoFocus
                            type="number"
                            min="1"
                            max="31"
                            value={repaymentDayDraft}
                            onChange={(event) => setRepaymentDayDraft(event.target.value)}
                            placeholder="1-31"
                            aria-label={`${item.name}还款日`}
                          />
                          {tf('common.unit.day', '日')}
                        </label>
                        <button type="submit" className="primary">
                          {tf('common.save', '保存')}
                        </button>
                        <button type="button" onClick={() => setEditingRepaymentDayId(null)}>
                          {tf('common.cancel', '取消')}
                        </button>
                      </form>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="repayment-dashboard-chart">
          <h3 className="repayment-dashboard-section-title">
            {selectedProjection
              ? tf('repayment.dashboard.paymentShare', '{month}应还占比').replace(
                  '{month}',
                  monthTick(selectedProjection)
                )
              : tf('repayment.dashboard.currentPaymentShare', '本月应还占比')}
          </h3>
          <BreakdownDonut
            segments={donutSegments}
            totalLabel={
              selectedProjection
                ? tf('repayment.dashboard.monthDue', '{month}应还').replace(
                    '{month}',
                    monthTick(selectedProjection)
                  )
                : tf('repayment.dashboard.thisMonthDue', '本月应还')
            }
          />
        </div>

        <div className="repayment-dashboard-chart">
          <h3 className="repayment-dashboard-section-title">
            {tf('repayment.dashboard.futureSixMonths', '未来 6 个月预计还款')}
          </h3>
          <ProjectionLineChart
            data={overview.monthlyProjection}
            onHoverMonthChange={setHoveredProjectionIndex}
          />
        </div>
      </div>
    </section>
  );
}
