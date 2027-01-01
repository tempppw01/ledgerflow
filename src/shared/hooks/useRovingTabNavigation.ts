import { useCallback, type KeyboardEvent } from 'react';

interface RovingTabNavigationOptions<T extends string> {
  /** 按视觉顺序排列的全部标签值。 */
  values: readonly T[];
  /** 当前选中的标签值。 */
  activeValue: T;
  onSelect: (value: T) => void;
}

/**
 * `role="tablist"` 的方向键导航(ARIA Tabs 自动激活模式)。
 *
 * 之前几个页面的标签页只响应鼠标点击:读屏器把它们念成 tab,键盘用户却发现
 * ←/→/Home/End 完全没反应,而且每个未选中的标签都占一个 Tab 停靠点。
 * 这里统一成:
 *   - ←/→(以及 ↑/↓)在标签间循环移动并立即选中;
 *   - Home/End 跳到首尾;
 *   - 只有选中项 tabIndex=0(roving tabindex),整组标签只占一个 Tab 停靠点;
 *   - 输入法组词与带修饰键的组合键不拦截。
 *
 * 用法:
 *   const { onTabKeyDown, tabIndexFor } = useRovingTabNavigation({ values, activeValue, onSelect });
 *   <button role="tab" tabIndex={tabIndexFor(item)} onKeyDown={(e) => onTabKeyDown(e, item)} />
 */
export function useRovingTabNavigation<T extends string>({
  values,
  activeValue,
  onSelect
}: RovingTabNavigationOptions<T>) {
  const onTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>, value?: T) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const count = values.length;
      if (count === 0) return;
      const currentValue = value ?? activeValue;
      const currentIndex = Math.max(0, values.indexOf(currentValue));
      let nextIndex = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (currentIndex + 1) % count;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (currentIndex - 1 + count) % count;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = count - 1;
      }
      if (nextIndex < 0) return;

      event.preventDefault();
      onSelect(values[nextIndex]);
      // 焦点跟着选中项走;直接按 DOM 顺序取标签,避免每个调用方都要维护 id 前缀。
      const tabs = event.currentTarget
        .closest('[role="tablist"]')
        ?.querySelectorAll<HTMLElement>('[role="tab"]');
      tabs?.[nextIndex]?.focus();
    },
    [activeValue, onSelect, values]
  );

  const tabIndexFor = useCallback((value: T) => (value === activeValue ? 0 : -1), [activeValue]);

  return { onTabKeyDown, tabIndexFor };
}
