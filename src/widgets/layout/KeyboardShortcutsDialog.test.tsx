import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';

function Harness({ isDemo = false }: { isDemo?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        打开快捷键
      </button>
      <button type="button">背后的按钮</button>
      <KeyboardShortcutsDialog open={open} isDemo={isDemo} onClose={() => setOpen(false)} />
    </div>
  );
}

describe('KeyboardShortcutsDialog', () => {
  it('展示全站快捷键,问号也在列表里', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '打开快捷键' }));

    const dialog = screen.getByRole('dialog', { name: '键盘快捷键' });
    expect(dialog).toBeTruthy();
    expect(screen.getByText('搜索或跳转')).toBeTruthy();
    expect(screen.getByText('记一笔')).toBeTruthy();
    expect(screen.getByText('备份设置')).toBeTruthy();
    expect(screen.getByText('打开本快捷键说明')).toBeTruthy();
    const keys = Array.from(dialog.querySelectorAll('kbd')).map((node) => node.textContent);
    expect(keys).toEqual(['Ctrl / ⌘ + K', 'N', 'B', 'A', 'G', '/', 'H', 'D', '?']);
  });

  it('演示模式隐藏「备份设置」这一行', () => {
    render(<Harness isDemo />);
    fireEvent.click(screen.getByRole('button', { name: '打开快捷键' }));

    const dialog = screen.getByRole('dialog', { name: '键盘快捷键' });
    expect(screen.queryByText('备份设置')).toBeNull();
    const keys = Array.from(dialog.querySelectorAll('kbd')).map((node) => node.textContent);
    expect(keys).not.toContain('D');
    expect(keys).toContain('N');
  });

  it('把焦点收进弹层,Escape 关闭后还给触发按钮', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: '打开快捷键' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '键盘快捷键' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('点击关闭按钮或「知道了」都会关闭', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '打开快捷键' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭快捷键说明' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '打开快捷键' }));
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
