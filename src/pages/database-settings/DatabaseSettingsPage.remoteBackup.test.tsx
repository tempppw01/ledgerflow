import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { DatabaseSettingsPage } from './DatabaseSettingsPage';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }))
});

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function openRemoteBackupTab(name: 'WebDAV' | '对象存储') {
  render(<DatabaseSettingsPage />);
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('数据与备份页 · 远程备份配置折叠', () => {
  beforeEach(() => {
    localStorage.clear();
    useFinanceStore.setState({
      hasHydrated: true,
      transactions: [],
      trashedTransactions: [],
      trashedAccounts: [],
      trashedCategories: [],
      trashedSubscriptions: [],
      balanceChangeEntries: [],
      subscriptions: [],
      accounts: [
        { id: 'acc-cash', name: '现金', type: 'cash', initialBalance: 0, balance: 0, sortOrder: 1 }
      ],
      categories: [{ id: 'cat-food', name: '餐饮', kind: 'expense', sortOrder: 1 }]
    });
  });

  it('WebDAV 主配置与高级选项的切换按钮分别关联自己的区域', () => {
    openRemoteBackupTab('WebDAV');

    const backupToggle = screen.getByRole('button', { name: '展开配置' });
    expect(backupToggle).toHaveAttribute('aria-expanded', 'false');
    expect(backupToggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('database-webdav-backup-body')).toBeNull();

    fireEvent.click(backupToggle);
    const collapseBackup = screen.getByRole('button', { name: '收起配置' });
    const backupBody = document.getElementById('database-webdav-backup-body');
    expect(backupBody).toHaveClass('database-remote-backup-body');
    expect(backupBody?.querySelector('input[placeholder="ledgerflow/backup.json"]')).toBeTruthy();
    expect(collapseBackup).toHaveAttribute('aria-expanded', 'true');
    expect(collapseBackup).toHaveAttribute('aria-controls', 'database-webdav-backup-body');

    const advancedToggle = screen.getByRole('button', { name: '展开高级选项' });
    expect(advancedToggle).toHaveAttribute('aria-expanded', 'false');
    expect(advancedToggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('database-webdav-advanced-options')).toBeNull();

    fireEvent.click(advancedToggle);
    const collapseAdvanced = screen.getByRole('button', { name: '收起高级选项' });
    const advancedRegion = document.getElementById('database-webdav-advanced-options');
    expect(advancedRegion).toHaveClass('grid');
    expect(advancedRegion).toContainElement(screen.getByText('启用同源代理'));
    expect(collapseAdvanced).toHaveAttribute('aria-expanded', 'true');
    expect(collapseAdvanced).toHaveAttribute('aria-controls', 'database-webdav-advanced-options');

    fireEvent.click(collapseAdvanced);
    expect(screen.getByRole('button', { name: '展开高级选项' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(document.getElementById('database-webdav-advanced-options')).toBeNull();
  });

  it('对象存储主配置与高级选项的切换按钮分别关联自己的区域', () => {
    openRemoteBackupTab('对象存储');

    const backupToggle = screen.getByRole('button', { name: '展开配置' });
    expect(backupToggle).toHaveAttribute('aria-expanded', 'false');
    expect(backupToggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('database-object-storage-backup-body')).toBeNull();

    fireEvent.click(backupToggle);
    const collapseBackup = screen.getByRole('button', { name: '收起配置' });
    const backupBody = document.getElementById('database-object-storage-backup-body');
    expect(backupBody).toHaveClass('database-remote-backup-body');
    expect(backupBody?.querySelector('input[placeholder="ledgerflow-backup"]')).toBeTruthy();
    expect(collapseBackup).toHaveAttribute('aria-expanded', 'true');
    expect(collapseBackup).toHaveAttribute('aria-controls', 'database-object-storage-backup-body');

    const advancedToggle = screen.getByRole('button', { name: '展开高级选项' });
    expect(advancedToggle).toHaveAttribute('aria-expanded', 'false');
    expect(advancedToggle).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('database-object-storage-advanced-options')).toBeNull();

    fireEvent.click(advancedToggle);
    const collapseAdvanced = screen.getByRole('button', { name: '收起高级选项' });
    const advancedRegion = document.getElementById('database-object-storage-advanced-options');
    expect(advancedRegion).toHaveClass('grid');
    expect(advancedRegion).toContainElement(screen.getByText('地域'));
    expect(collapseAdvanced).toHaveAttribute('aria-expanded', 'true');
    expect(collapseAdvanced).toHaveAttribute(
      'aria-controls',
      'database-object-storage-advanced-options'
    );

    fireEvent.click(collapseAdvanced);
    expect(screen.getByRole('button', { name: '展开高级选项' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(document.getElementById('database-object-storage-advanced-options')).toBeNull();
  });
});
