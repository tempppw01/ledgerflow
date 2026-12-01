import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardPage } from './DashboardPage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: {
      resolvedLanguage: 'zh'
    },
    t: (key: string) => {
      const map: Record<string, string> = {
        'dashboard.ui.welcomeSubtitle': '本月的收支、结余和去向,一屏看完。',
        'dashboard.ui.corePanel': '核心资产仪表盘'
      };
      return map[key] || key;
    }
  })
}));

describe('DashboardPage', () => {
  it('应渲染仪表盘核心区块', () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/本月的收支、结余和去向/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '核心资产仪表盘' })).toBeInTheDocument();
  });

  it('将首页显示密度控件放在欢迎区之后、仪表盘内容之前', () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    const welcome = document.querySelector('.welcome-banner');
    const densityControl = screen.getByRole('group', { name: '首页信息密度' });
    const overview = document.querySelector('.dashboard-overview-workspace');
    expect(welcome?.compareDocumentPosition(densityControl) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(densityControl.compareDocumentPosition(overview as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(screen.getByRole('button', { name: '核心信息' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
