import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type KeyboardEvent } from 'react';
import { describe, expect, it } from 'vitest';
import { useRovingTabNavigation } from './useRovingTabNavigation';

const VALUES = ['overview', 'budget', 'invest'] as const;
type TabValue = (typeof VALUES)[number];

function TabHarness({ onSelect }: { onSelect?: (value: TabValue) => void }) {
  const [active, setActive] = useState<TabValue>('overview');
  const { onTabKeyDown, tabIndexFor } = useRovingTabNavigation<TabValue>({
    values: VALUES,
    activeValue: active,
    onSelect: (value) => {
      setActive(value);
      onSelect?.(value);
    }
  });
  return (
    <div role="tablist" aria-label="视图">
      {VALUES.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={active === value}
          tabIndex={tabIndexFor(value)}
          onClick={() => setActive(value)}
          onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => onTabKeyDown(event, value)}
        >
          {value}
        </button>
      ))}
    </div>
  );
}

describe('useRovingTabNavigation', () => {
  it('只有选中项在 Tab 顺序里(tabIndex=0)', () => {
    render(<TabHarness />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);

    fireEvent.click(tabs[1]);
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('tabindex'))).toEqual([
      '-1',
      '0',
      '-1'
    ]);
  });

  it('←/→ 循环切换并立即选中,焦点跟着走', () => {
    const selected: string[] = [];
    render(<TabHarness onSelect={(value) => selected.push(value)} />);
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();

    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(selected).toEqual(['budget']);
    expect(screen.getByRole('tab', { name: 'budget' })).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'budget' }));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
    expect(selected).toEqual(['budget', 'invest']);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
    expect(selected).toEqual(['budget', 'invest', 'overview']);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
    expect(selected[selected.length - 1]).toBe('invest');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'invest' }));
  });

  it('Home/End 跳到首尾', () => {
    render(<TabHarness />);
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();

    fireEvent.keyDown(tabs[0], { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'invest' }));
    expect(screen.getByRole('tab', { name: 'invest' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'overview' }));
    expect(screen.getByRole('tab', { name: 'overview' })).toHaveAttribute('aria-selected', 'true');
  });

  it('带修饰键的按键与输入法组词不切换标签', () => {
    const selected: string[] = [];
    render(<TabHarness onSelect={(value) => selected.push(value)} />);
    const first = screen.getAllByRole('tab')[0];

    fireEvent.keyDown(first, { key: 'ArrowRight', ctrlKey: true });
    fireEvent.keyDown(first, { key: 'ArrowRight', metaKey: true });
    fireEvent.keyDown(first, { key: 'ArrowRight', altKey: true });
    fireEvent.keyDown(first, { key: 'ArrowRight', isComposing: true });
    fireEvent.keyDown(first, { key: 'a' });
    expect(selected).toEqual([]);
  });
});
