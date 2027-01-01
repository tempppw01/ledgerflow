import { fireEvent, render, screen, within } from '@testing-library/react';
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

function NestedHarness() {
  const [outerOpen, setOuterOpen] = useState(false);
  const [innerOpen, setInnerOpen] = useState(false);
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  useDialogFocus(outerOpen, outerRef, () => setOuterOpen(false));
  useDialogFocus(innerOpen, innerRef, () => setInnerOpen(false));

  return (
    <div>
      <button type="button" onClick={() => setOuterOpen(true)}>
        打开外层
      </button>
      {outerOpen ? (
        <div ref={outerRef} role="dialog" aria-modal="true" aria-label="外层弹层">
          <button type="button" onClick={() => setInnerOpen(true)}>
            打开内层
          </button>
          <button type="button">外层按钮</button>
          {innerOpen ? (
            <div ref={innerRef} role="dialog" aria-modal="true" aria-label="内层弹层">
              <button type="button">内层按钮</button>
            </div>
          ) : null}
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

  it('嵌套弹层只有最上层响应 Esc 与 Tab，一次 Esc 不会关掉两层', () => {
    render(<NestedHarness />);
    fireEvent.click(screen.getByRole('button', { name: '打开外层' }));
    fireEvent.click(screen.getByRole('button', { name: '打开内层' }));

    const inner = screen.getByRole('dialog', { name: '内层弹层' });
    expect(document.activeElement).toBe(within(inner).getByRole('button', { name: '内层按钮' }));

    fireEvent.keyDown(window, { key: 'Tab' });
    expect(inner.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '内层弹层' })).toBeNull();
    expect(screen.getByRole('dialog', { name: '外层弹层' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
