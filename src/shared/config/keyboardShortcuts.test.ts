import { describe, expect, it } from 'vitest';
import { GLOBAL_SHORTCUTS, listVisibleShortcuts, resolveGlobalShortcut } from './keyboardShortcuts';

describe('全站单键快捷键', () => {
  it('字母键不区分大小写,并落到原来的跳转目标', () => {
    expect(resolveGlobalShortcut('n', { isDemo: false })).toMatchObject({
      id: 'newTransaction',
      to: '/transactions?quickAdd=1&entry=layout'
    });
    expect(resolveGlobalShortcut('N', { isDemo: false })?.id).toBe('newTransaction');
    expect(resolveGlobalShortcut('b', { isDemo: false })?.to).toBe('/smart-budget');
    expect(resolveGlobalShortcut('A', { isDemo: false })?.to).toBe('/assistant');
    expect(resolveGlobalShortcut('g', { isDemo: false })?.to).toBe('/');
    expect(resolveGlobalShortcut('h', { isDemo: false })?.to).toBe('/help');
    expect(resolveGlobalShortcut('/', { isDemo: false })?.to).toBe('/transactions');
    expect(resolveGlobalShortcut('d', { isDemo: false })?.to).toBe('/database-settings');
  });

  it('问号打开快捷键说明', () => {
    expect(resolveGlobalShortcut('?', { isDemo: false })).toMatchObject({
      id: 'showShortcuts',
      action: 'showShortcuts'
    });
    expect(resolveGlobalShortcut('/', { isDemo: false })?.action).toBeUndefined();
  });

  it('演示模式下不提供备份设置快捷键,说明里也不展示', () => {
    expect(resolveGlobalShortcut('d', { isDemo: true })).toBeNull();
    expect(resolveGlobalShortcut('n', { isDemo: true })?.id).toBe('newTransaction');
    expect(listVisibleShortcuts({ isDemo: true }).map((item) => item.id)).not.toContain(
      'databaseSettings'
    );
    expect(listVisibleShortcuts({ isDemo: false }).map((item) => item.id)).toContain(
      'databaseSettings'
    );
  });

  it('未绑定的键与组合键片段(多字符)不匹配', () => {
    expect(resolveGlobalShortcut('x', { isDemo: false })).toBeNull();
    expect(resolveGlobalShortcut('Enter', { isDemo: false })).toBeNull();
    expect(resolveGlobalShortcut('Shift', { isDemo: false })).toBeNull();
  });

  it('每个快捷键都有唯一的键和说明文案', () => {
    expect(new Set(GLOBAL_SHORTCUTS.map((item) => item.key.toLowerCase())).size).toBe(
      GLOBAL_SHORTCUTS.length
    );
    for (const item of GLOBAL_SHORTCUTS) {
      expect(item.key.length).toBe(1);
      expect(item.labelKey.startsWith('layout.shortcuts.')).toBe(true);
      expect(item.defaultLabel.length).toBeGreaterThan(0);
      expect(Boolean(item.to) !== Boolean(item.action)).toBe(true);
    }
  });
});
