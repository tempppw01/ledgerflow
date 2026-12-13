import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { init, use as registerCharts, graphic, type EChartsCoreOption } from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { formatCurrency, formatCurrencyAuto } from '../../../shared/lib/format';
import { formatDayMonth } from '../../../shared/lib/i18nDate';
import type { AssetLiabilitySimulationRow } from '../model/assetLiabilitySimulation';
import { describeSimulationEvent } from '../model/assetLiabilitySimulationFormat';

registerCharts([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

interface Props {
  rows: AssetLiabilitySimulationRow[];
  horizon: number;
  label: string;
  title: string;
}

export default function SimulationChart({ rows, horizon, label, title }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { t, i18n } = useTranslation();
  useEffect(() => {
    const host = ref.current;
    if (!host || !host.clientWidth) return;
    const chart = init(host);
    const dates = rows.map((row) => formatDayMonth(row.date, i18n.resolvedLanguage));
    const assets = t('dashboard.ui.simulation.assets');
    const liabilities = t('dashboard.ui.simulation.liabilities');
    const net = t('dashboard.ui.simulation.netWorth');
    const draw = () => {
      const styles = getComputedStyle(host);
      const color = (token: string) => styles.getPropertyValue(`--color-${token}`).trim();
      const primary = color('primary');
      const secondary = color('text-secondary');
      const bg = color('bg-elevated');
      const options: EChartsCoreOption = {
        animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        animationDuration: 630,
        animationEasing: 'cubicOut',
        color: [primary, color('danger')],
        grid: { left: 5, right: 18, top: 22, bottom: 58 },
        legend: { bottom: 0, itemGap: 20, textStyle: { color: secondary } },
        xAxis: {
          type: 'category',
          data: dates,
          boundaryGap: false,
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: { color: secondary, hideOverlap: true, fontSize: 11 }
        },
        yAxis: {
          type: 'value',
          splitNumber: 4,
          axisLabel: {
            color: secondary,
            formatter: (n: number) => formatCurrencyAuto(n),
            fontSize: 11
          },
          splitLine: { lineStyle: { type: 'dashed', color: color('divider') } }
        },
        tooltip: {
          trigger: 'axis',
          confine: true,
          backgroundColor: bg,
          borderColor: color('border'),
          textStyle: { color: color('text'), fontSize: 12 },
          axisPointer: { type: 'line', snap: true },
          formatter: (points: { dataIndex: number }[]) => {
            const index = points[0]?.dataIndex;
            const row = rows[index];
            if (!row) return '';
            const tip = document.createElement('div');
            tip.style.cssText =
              'white-space:pre-line;overflow-wrap:anywhere;max-width:190px;line-height:1.65';
            tip.textContent = [
              dates[index],
              `${assets}  ${formatCurrency(row.assets)}`,
              `${liabilities}  ${formatCurrency(row.liabilities)}`,
              `${net}  ${formatCurrency(row.netWorth)}`,
              ...row.events
                .slice(0, 3)
                .map((event) => describeSimulationEvent(event, t).slice(0, 32))
            ].join('\n');
            return tip;
          }
        },
        series: [
          {
            name: assets,
            type: 'line',
            smooth: 0.15,
            smoothMonotone: 'x',
            lineStyle: { width: 3 },
            areaStyle: {
              color: new graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: primary },
                { offset: 1, color: 'transparent' }
              ]),
              opacity: 0.22
            },
            showAllSymbol: true,
            symbol: 'circle',
            symbolSize: 7,
            itemStyle: { borderColor: bg, borderWidth: 1.5 },
            data: rows.map((row) => ({
              value: row.assets,
              symbolSize: horizon <= 3 && row.events.length ? 7 : 0
            }))
          },
          {
            name: liabilities,
            type: 'line',
            showSymbol: false,
            smooth: 0.15,
            smoothMonotone: 'x',
            lineStyle: { width: 2.5, type: 'dashed' },
            data: rows.map((row) => row.liabilities)
          }
        ]
      };
      chart.setOption(options);
    };
    draw();
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-accent-theme']
    });
    const size = new ResizeObserver(() => chart.resize());
    size.observe(host);
    return () => {
      size.disconnect();
      theme.disconnect();
      chart.dispose();
    };
  }, [rows, horizon, i18n.resolvedLanguage, t]);
  return (
    <div
      ref={ref}
      className="dashboard-asset-liability-chart"
      role="img"
      aria-label={label}
      aria-description={title}
    />
  );
}
