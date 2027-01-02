import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CategoryBreakdownChart } from './CategoryBreakdownChart';
import { TrendChart } from './TrendChart';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const dict: Record<string, string> = {
        'dashboard.ui.structureViewAria': '收支结构视图',
        'dashboard.ui.expenseStructure': '支出',
        'dashboard.ui.incomeStructure': '收入',
        'dashboard.ui.netStructure': '收支',
        'dashboard.ui.noChartData': '暂无图表数据',
        'dashboard.ui.granularityAria': '趋势统计粒度',
        'dashboard.ui.granularityDay': '按日',
        'dashboard.ui.granularityMonth': '按月',
        'dashboard.ui.granularityYear': '按年'
      };
      return dict[key] || key;
    }
  })
}));

describe('仪表盘分段切换控件', () => {
  it('收支结构切换用命名分组与 aria-pressed 表达当前视图', () => {
    const onCashflowViewChange = vi.fn();
    render(
      <CategoryBreakdownChart
        cashflowView="expense"
        activeCategoryItem={null}
        donutChart={[]}
        cashflowCategoryRows={[]}
        onCashflowViewChange={onCashflowViewChange}
        onSelectedCategoryNameChange={vi.fn()}
      />
    );

    const group = screen.getByRole('group', { name: '收支结构视图' });
    const expense = within(group).getByRole('button', { name: '支出' });
    const income = within(group).getByRole('button', { name: '收入' });
    const net = within(group).getByRole('button', { name: '收支' });

    expect(expense).toHaveAttribute('aria-pressed', 'true');
    expect(income).toHaveAttribute('aria-pressed', 'false');
    expect(net).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(income);
    expect(onCashflowViewChange).toHaveBeenCalledWith('income');
  });

  it('趋势粒度切换用命名分组与 aria-pressed 表达当前粒度', () => {
    const onTrendGranularityChange = vi.fn();
    render(
      <TrendChart
        trendSeries={[]}
        activeTrendIndex={null}
        trendPeakIndex={0}
        trendGranularity="week"
        trendBaseYear={2026}
        trendBaseMonth={3}
        expenseTrendAverage={0}
        trendMonthOffset={0}
        onTrendGranularityChange={onTrendGranularityChange}
        onTrendMonthOffsetChange={vi.fn()}
        onSelectedTrendIndexChange={vi.fn()}
        onNavigateToTransactions={vi.fn()}
        trendBarHeight={() => '0%'}
      />
    );

    const group = screen.getByRole('group', { name: '趋势统计粒度' });
    const week = within(group).getByRole('button', { name: '按日' });
    const month = within(group).getByRole('button', { name: '按月' });
    const year = within(group).getByRole('button', { name: '按年' });

    expect(week).toHaveAttribute('aria-pressed', 'true');
    expect(month).toHaveAttribute('aria-pressed', 'false');
    expect(year).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(year);
    expect(onTrendGranularityChange).toHaveBeenCalledWith('year');
  });
});
