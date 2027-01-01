import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useDialogFocus } from './useDialogFocus';

function AutoFocusHarness() {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open, dialogRef, () => setOpen(false));

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        记一笔
      </button>
      {open ? (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="快速记账">
          <button type="button" onClick={() => setOpen(false)}>
            取消
          </button>
          <textarea aria-label="金额" autoFocus />
          <button type="button">完成记账</button>
        </div>
      ) : null}
    </div>
  );
}

function PlainHarness() {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open, dialogRef, () => setOpen(false));

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        打开
      </button>
      {open ? (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="普通弹层">
          <button type="button">第一个</button>
          <button type="button">第二个</button>
        </div>
      ) : null}
    </div>
  );
}

describe('useDialogFocus', () => {
  it('保留弹层内 autoFocus 的目标,不把焦点抢给第一个按钮', () => {
    render(<AutoFocusHarness />);
    fireEvent.click(screen.getByRole('button', { name: '记一笔' }));

    const amount = screen.getByRole('textbox', { name: '金额' });
    expect(document.activeElement).toBe(amount);

    // 在金额框里按 Enter 不应该被「取消」按钮接走而关闭弹层。
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: '快速记账' })).toBeTruthy();
  });

  it('没有 autoFocus 时仍聚焦第一个可聚焦元素,并在关闭后归还焦点', () => {
    render(<PlainHarness />);
    const trigger = screen.getByRole('button', { name: '打开' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(document.activeElement).toBe(screen.getByRole('button', { name: '第一个' }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('输入法组词期间按 Esc 不关闭弹层', () => {
    render(<AutoFocusHarness />);
    fireEvent.click(screen.getByRole('button', { name: '记一笔' }));
    const dialog = screen.getByRole('dialog', { name: '快速记账' });

    // 组词中的 Esc 是取消输入法候选,弹层必须留着。
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true });
    expect(dialog).toBeTruthy();

    // 组词结束后的 Esc 才真正关闭。
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
