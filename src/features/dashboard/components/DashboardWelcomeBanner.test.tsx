import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardWelcomeBanner, type DashboardWelcomeBannerProps } from './DashboardWelcomeBanner';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const map: Record<string, string> = {
        'dashboard.ui.expandWelcome': '展开欢迎横幅',
        'dashboard.ui.collapseWelcome': '收起欢迎横幅',
        'dashboard.ui.welcomeSummaryAria': '本月收入与支出',
        'dashboard.ui.monthlyIncome': '本月收入',
        'dashboard.ui.monthlyExpense': '本月支出',
        'dashboard.ui.addTransaction': '记一笔',
        'dashboard.ui.askAi': '问 AI'
      };
      return map[key] ?? key;
    }
  })
}));

function baseProps(): DashboardWelcomeBannerProps {
  return {
    isExpanded: false,
    greeting: '下午好',
    welcomeSubtitle: '本月收支概览',
    monthlyIncome: 12000,
    monthlyExpense: 4500,
    showActions: false,
    onToggleExpanded: vi.fn(),
    onNavigateToQuickAdd: vi.fn(),
    onNavigateToAssistant: vi.fn()
  };
}

describe('DashboardWelcomeBanner', () => {
  it('展开/收起按钮与月度摘要区域建立关联', () => {
    const props = baseProps();
    const { rerender } = render(<DashboardWelcomeBanner {...props} isExpanded={false} />);

    const expand = screen.getByRole('button', { name: '展开欢迎横幅' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('dashboard-welcome-summary')).toBeNull();

    rerender(<DashboardWelcomeBanner {...props} isExpanded />);

    const collapse = screen.getByRole('button', { name: '收起欢迎横幅' });
    const summary = screen.getByRole('group', { name: '本月收入与支出' });
    expect(summary).toHaveAttribute('id', 'dashboard-welcome-summary');
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse).toHaveAttribute('aria-controls', 'dashboard-welcome-summary');
  });
});
