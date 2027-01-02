import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import type { FinanceBackupScope } from '../../../shared/lib/backup';
import { MysqlSnapshotPanel } from './MysqlSnapshotPanel';

const scope: FinanceBackupScope = {
  ledger: true,
  subscriptions: true,
  globalMemories: true,
  investments: true,
  debts: true,
  preferences: true
};

function renderPanel() {
  return render(
    <MysqlSnapshotPanel
      disabled={false}
      canCreateBackup
      backupScopeSummary="账本数据"
      backupScope={scope}
      onBackupScopeChange={vi.fn()}
      apiToken=""
      onApiTokenChange={vi.fn()}
      createPayload={vi.fn()}
      onRestore={vi.fn()}
    />
  );
}

describe('MysqlSnapshotPanel', () => {
  it('技术设置切换按钮关联令牌设置区', () => {
    renderPanel();

    const expand = screen.getByRole('button', { name: '技术设置' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('mysql-snapshot-technical-options')).toBeNull();

    fireEvent.click(expand);
    const collapse = screen.getByRole('button', { name: '收起技术设置' });
    const region = document.getElementById('mysql-snapshot-technical-options');
    expect(region).toHaveClass('field');
    expect(region).toContainElement(screen.getByText('服务访问令牌'));
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse).toHaveAttribute('aria-controls', 'mysql-snapshot-technical-options');

    fireEvent.click(collapse);
    expect(screen.getByRole('button', { name: '技术设置' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('button', { name: '技术设置' })).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('mysql-snapshot-technical-options')).toBeNull();
  });
});
