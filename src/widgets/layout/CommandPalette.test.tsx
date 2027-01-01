import { fireEvent, render, screen, within } from '@testing-library/react';
import { Plus, ReceiptText, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { CommandPalette } from './CommandPalette';
import type { CommandPaletteEntry } from './commandPaletteModel';

const entries: CommandPaletteEntry[] = [
  {
    id: 'action-new',
    group: 'actions',
    label: '记一笔',
    subtitle: '打开快速记账抽屉',
    keywords: ['new', 'transaction'],
    icon: Plus,
    shortcut: 'N',
    action: 'newTransaction'
  },
  {
    id: 'page-investments',
    group: 'pages',
    label: '投资理财',
    subtitle: '资产负债',
    keywords: ['investments', '股票'],
    icon: TrendingUp,
    to: '/investments'
  },
  {
    id: 'page-transactions',
    group: 'pages',
    label: '交易流水',
    subtitle: '收支管理',
    keywords: ['transactions', '账单'],
    icon: ReceiptText,
    to: '/transactions'
  }
];

function Harness({ onSelect = vi.fn() }: { onSelect?: (entry: CommandPaletteEntry) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        打开搜索
      </button>
      <button type="button">背后的按钮</button>
      <CommandPalette
        open={open}
        entries={entries}
        onClose={() => setOpen(false)}
        onSelect={(entry) => {
          onSelect(entry);
          setOpen(false);
        }}
      />
    </div>
  );
}

describe('CommandPalette 命令面板', () => {
  it('打开后输入框自动聚焦,列出快捷操作与页面并标注分组', () => {
    const onSelect = vi.fn();
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={onSelect} />);

    const dialog = screen.getByRole('dialog', { name: '搜索或跳转' });
    const input = within(dialog).getByRole('combobox', { name: '搜索页面或操作…' });
    expect(document.activeElement).toBe(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-action-new');

    const options = within(dialog).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      '记一笔打开快速记账抽屉N',
      '投资理财资产负债',
      '交易流水收支管理'
    ]);
    expect(within(dialog).getByText('快捷操作')).toBeTruthy();
    expect(within(dialog).getByText('页面')).toBeTruthy();
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveAttribute('aria-selected', 'false');
  });

  it('输入关键词实时过滤,Enter 执行当前选中项', () => {
    const onSelect = vi.fn();
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={onSelect} />);
    const input = screen.getByRole('combobox');

    fireEvent.change(input, { target: { value: '账单' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('交易流水');
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-page-transactions');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({
      id: 'page-transactions',
      to: '/transactions'
    });
  });

  it('方向键上下循环移动选中项', () => {
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={() => {}} />);
    const input = screen.getByRole('combobox');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-page-investments');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-page-transactions');
    // 到底后再按 ↓ 回到第一项
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-action-new');
    // 从第一项按 ↑ 回到最后一项
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-page-transactions');
  });

  it('Home/End 留给输入框移动光标,不改变列表选中项', () => {
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={() => {}} />);
    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-action-new');

    const endEvent = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    input.dispatchEvent(endEvent);
    expect(endEvent.defaultPrevented).toBe(false);
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-action-new');

    const homeEvent = new KeyboardEvent('keydown', {
      key: 'Home',
      bubbles: true,
      cancelable: true
    });
    input.dispatchEvent(homeEvent);
    expect(homeEvent.defaultPrevented).toBe(false);
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-action-new');
  });

  it('鼠标移入可切换选中项,点击直接执行', () => {
    const onSelect = vi.fn();
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={onSelect} />);
    const input = screen.getByRole('combobox');
    const investmentOption = screen.getByRole('option', { name: /投资理财/ });

    fireEvent.mouseMove(investmentOption);
    expect(input).toHaveAttribute('aria-activedescendant', 'command-option-page-investments');

    fireEvent.click(investmentOption);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 'page-investments' });
  });

  it('没有匹配项时显示空状态,Enter 不执行任何操作', () => {
    const onSelect = vi.fn();
    render(<CommandPalette open entries={entries} onClose={() => {}} onSelect={onSelect} />);
    const input = screen.getByRole('combobox');

    fireEvent.change(input, { target: { value: '完全不存在' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('没有找到匹配的页面或操作')).toBeTruthy();
    expect(input).not.toHaveAttribute('aria-activedescendant');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('Escape 关闭后把焦点还给打开它的按钮,再次打开时查询词已清空', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: '打开搜索' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '搜索或跳转' });
    const input = within(dialog).getByRole('combobox');
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.change(input, { target: { value: '投资' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });
});
