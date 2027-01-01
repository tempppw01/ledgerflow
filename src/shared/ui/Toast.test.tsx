import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { Toast } from './Toast';

/**
 * 提示条的计时与播报语义:
 *  - 鼠标悬停 / 键盘焦点停在提示里时暂停计时,离开后只走剩余时间;
 *  - 同一条提示换成新消息时重新计时,不能被上一条的计时提前关掉;
 *  - 错误用 role="alert" 立即播报,成功/警告保持礼貌播报;
 *  - 用户可以手动关闭提示。
 */
describe('Toast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('到时间后自动关闭', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Toast visible message="已保存" duration={1000} onClose={onClose} />);

    act(() => vi.advanceTimersByTime(999));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('鼠标悬停时暂停计时,离开后只走剩余时间', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Toast
        visible
        message="已保存"
        duration={1000}
        actionLabel="撤销"
        onAction={() => {}}
        onClose={onClose}
      />
    );

    act(() => vi.advanceTimersByTime(600));
    fireEvent.mouseEnter(screen.getByRole('status'));
    act(() => vi.advanceTimersByTime(5000));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseLeave(screen.getByRole('status'));
    act(() => vi.advanceTimersByTime(399));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('键盘焦点落在提示里时暂停计时', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Toast
        visible
        message="已保存"
        duration={1000}
        actionLabel="撤销"
        onAction={() => {}}
        onClose={onClose}
      />
    );

    const action = screen.getByRole('button', { name: '撤销' });
    act(() => action.focus());
    act(() => vi.advanceTimersByTime(5000));
    expect(onClose).not.toHaveBeenCalled();

    act(() => action.blur());
    act(() => vi.advanceTimersByTime(1000));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('显示期间换成新消息时重新获得完整时长', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { rerender } = render(
      <Toast visible message="第一条" duration={1000} onClose={onClose} />
    );

    act(() => vi.advanceTimersByTime(900));
    rerender(<Toast visible message="第二条" duration={1000} onClose={onClose} />);
    act(() => vi.advanceTimersByTime(900));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('错误提示以 alert 立即播报,其他变体保持 status', () => {
    const { rerender } = render(
      <Toast visible message="保存失败" variant="error" onClose={() => {}} />
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('保存失败');
    expect(alert).toHaveAttribute('aria-live', 'assertive');

    rerender(<Toast visible message="已保存" variant="success" onClose={() => {}} />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  });

  it('点击关闭按钮立即关闭', () => {
    const onClose = vi.fn();
    render(<Toast visible message="已保存" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('focusOnShow 把焦点收到提示,并在撤销后文案更新时保持焦点', () => {
    const { rerender } = render(
      <Toast
        visible
        message="“A”已移入回收站。"
        actionLabel="撤销"
        onAction={() => {}}
        onClose={() => {}}
        focusOnShow
      />
    );
    const toast = screen.getByRole('status');
    expect(toast).toHaveFocus();
    expect(toast).toHaveAttribute('tabindex', '-1');

    rerender(<Toast visible message="已恢复“A”。" onClose={() => {}} focusOnShow />);
    expect(screen.getByRole('status')).toHaveFocus();
  });
});
