import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExchangeRateTable } from './ExchangeRateTable';
import type { ExchangeRate } from '../model/types';

const baseProps = {
  base: 'CNY',
  date: '2026-02-15',
  fromCache: false,
  loading: false,
  error: null,
  onRefresh: vi.fn()
};

describe('ExchangeRateTable', () => {
  it('opens a cached rate snapshot and restores focus on Escape', () => {
    render(
      <ExchangeRateTable
        {...baseProps}
        fromCache
        rates={[{ code: 'USD', name: '美元', rate: 0.14 }]}
      />
    );
    const open = screen.getByRole('button', { name: '汇率浮窗' });
    expect(open).toHaveAttribute('aria-haspopup', 'dialog');
    expect(open).toHaveAttribute('aria-controls', 'exchange-mini-dialog');
    fireEvent.click(open);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('id', 'exchange-mini-dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const close = within(dialog).getByRole('button', { name: '关闭' });
    expect(close).toHaveFocus();
    // 浮窗是模态的：Tab / Shift+Tab 都不能把焦点带到被遮住的汇率表上。
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(close).toHaveFocus();
    expect(within(dialog).getByText('0.140000')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('缓存');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();
  });
  it('输入法组词期间的 Escape 不会关闭汇率浮窗', () => {
    render(
      <ExchangeRateTable {...baseProps} rates={[{ code: 'USD', name: '美元', rate: 0.14 }]} />
    );
    const open = screen.getByRole('button', { name: '汇率浮窗' });
    fireEvent.click(open);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 229 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();
  });
  it('应为涨跌和持平展示对应图标', () => {
    const rates: ExchangeRate[] = [
      { code: 'USD', name: '美元', rate: 0.1399, trend: 'up' },
      { code: 'EUR', name: '欧元', rate: 0.1288, trend: 'down' },
      { code: 'JPY', name: '日元', rate: 21.53, trend: 'flat' }
    ];

    render(<ExchangeRateTable rates={rates} {...baseProps} />);

    expect(screen.getByText('↗ 上涨')).toBeInTheDocument();
    expect(screen.getByText('↘ 下跌')).toBeInTheDocument();
    expect(screen.getByText('→ 持平')).toBeInTheDocument();
  });

  it('首次加载无趋势数据时不展示图标', () => {
    const rates: ExchangeRate[] = [{ code: 'USD', name: '美元', rate: 0.1399 }];

    render(<ExchangeRateTable rates={rates} {...baseProps} />);

    expect(screen.queryByText('上涨')).not.toBeInTheDocument();
    expect(screen.queryByText('下跌')).not.toBeInTheDocument();
    expect(screen.queryByText('持平')).not.toBeInTheDocument();
  });
});
