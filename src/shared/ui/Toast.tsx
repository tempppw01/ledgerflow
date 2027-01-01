import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';

export type ToastVariant = 'success' | 'error' | 'warning';

interface ToastProps {
  message: string;
  variant?: ToastVariant;
  visible: boolean;
  duration?: number;
  onClose: () => void;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * 触发提示的操作把原来的焦点元素移除了(例如删除一张卡片)时打开:
   * 提示显示/文案更新时把焦点收到提示本身,键盘用户不会掉回 body,
   * 可直接 Tab 到「撤销」或关闭按钮。
   */
  focusOnShow?: boolean;
}

export function Toast({
  message,
  variant = 'success',
  visible,
  duration = 2200,
  onClose,
  actionLabel,
  onAction,
  focusOnShow = false
}: ToastProps) {
  const { t } = useTranslation();
  const toastRef = useRef<HTMLDivElement | null>(null);
  // Keep the latest handler without letting re-renders restart the countdown.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  /*
   * 倒计时可以被打断:鼠标停在提示上、键盘焦点落在「撤销 / 关闭」上、或标签页切到后台时
   * 先暂停,离开 / 回到页面后只接着走剩下的时间。否则用户刚把鼠标移到「撤销」上,提示
   * 就自己消失了 —— 有操作入口的提示(6 秒)尤其需要。
   */
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );
  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);

  useEffect(() => {
    const onVisibilityChange = () => setPageHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  /*
   * 新消息 / 重新显示时重置剩余时长。必须排在下面的计时 effect 之前:
   * 同一次渲染里 timer effect 的 cleanup 会先扣掉上一轮已经走过的时间,然后才轮到
   * 这个 effect 把剩余时间恢复成完整时长,新提示就不会被旧提示的计时提前关掉。
   */
  useEffect(() => {
    if (visible) remainingRef.current = duration;
  }, [visible, duration, message, actionLabel, variant]);

  useEffect(() => {
    if (!visible || !focusOnShow) return;
    toastRef.current?.focus({ preventScroll: true });
  }, [visible, focusOnShow, message]);

  useEffect(() => {
    if (!visible || hovered || focusWithin || pageHidden) {
      return;
    }

    startedAtRef.current = Date.now();
    const timer = window.setTimeout(
      () => {
        onCloseRef.current();
      },
      Math.max(0, remainingRef.current)
    );

    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(
        0,
        remainingRef.current - (Date.now() - startedAtRef.current)
      );
    };
  }, [visible, duration, message, actionLabel, variant, hovered, focusWithin, pageHidden]);

  if (!visible) {
    return null;
  }

  // 错误需要立刻被读屏念出来;成功/警告沿用礼貌播报,不打断用户当前操作。
  const isError = variant === 'error';

  return (
    <div
      ref={toastRef}
      tabIndex={focusOnShow ? -1 : undefined}
      className={cn('toast', `toast-${variant}`)}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (!next || !event.currentTarget.contains(next)) setFocusWithin(false);
      }}
    >
      <span className="toast-message">{message}</span>
      {actionLabel && onAction ? (
        <button type="button" className="toast-action" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        className="toast-close"
        onClick={() => onCloseRef.current()}
        aria-label={t('common.close', '关闭')}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
