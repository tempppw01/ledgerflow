import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { TransactionFilters } from './TransactionFilters';

function renderFilters(overrides: Partial<ComponentProps<typeof TransactionFilters>> = {}) {
  return render(
    <MemoryRouter>
      <TransactionFilters
        filters={{
          keyword: '',
          type: 'all',
          source: 'all',
          datePreset: 'custom',
          dateFrom: '',
          dateTo: '',
          page: 1
        }}
        onKeywordChange={() => undefined}
        onTypeChange={() => undefined}
        onSourceChange={() => undefined}
        onDatePresetChange={() => undefined}
        onDateFromChange={() => undefined}
        onDateToChange={() => undefined}
        onClear={() => undefined}
        onOpenImportCenter={() => undefined}
        columnOptions={[{ key: 'date', label: '日期' }]}
        columnOrder={['date']}
        onColumnReorder={() => undefined}
        columnWidths={{}}
        onColumnResize={() => undefined}
        visibleColumns={{
          date: true,
          type: true,
          status: true,
          category: true,
          account: true,
          amount: true,
          orderNo: true,
          merchantOrderNo: true,
          note: true
        }}
        onToggleColumn={vi.fn()}
        bulkSelectionEnabled={false}
        onToggleBulkSelection={() => undefined}
        minAvailableDate="2026-02-01"
        maxAvailableDate="2026-02-28"
        onQuickAdd={() => undefined}
        privacyMode={false}
        onTogglePrivacy={() => undefined}
        sidePanelVisible
        onToggleSidePanel={() => undefined}
        {...overrides}
      />
    </MemoryRouter>
  );
}

describe('TransactionFilters', () => {
  it('按列筛选按钮关联表格列筛选行', () => {
    renderFilters({
      columnFiltersOpen: false,
      columnFiltersActive: false,
      onToggleColumnFilters: vi.fn()
    });

    const toggle = screen.getByRole('button', { name: '按列筛选' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'transaction-column-filter-row');
  });

  it('列筛选开启且有激活条件时按钮保持展开并标注激活', () => {
    renderFilters({
      columnFiltersOpen: true,
      columnFiltersActive: true,
      onToggleColumnFilters: vi.fn()
    });

    const toggle = screen.getByRole('button', { name: '列筛选中' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'transaction-column-filter-row');
    expect(toggle).toHaveClass('active');
  });

  it('在自定义日期模式下展示开始和结束日期选择器', () => {
    renderFilters();

    /*
     * 用正则而不是全等:日期按钮的可访问名是「<占位符>, 筛选开始日期」——
     * 把屏幕上的占位符放在最前面,才满足 2.5.3(可访问名要包含可见文字)。
     */
    expect(screen.getByRole('button', { name: /筛选开始日期/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /筛选结束日期/ })).toBeInTheDocument();
  });

  it('应在次级栏直接展示批量与隐私快捷开关', () => {
    renderFilters();

    expect(screen.getByRole('button', { name: '批量操作' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '隐私模式' })).toBeInTheDocument();
  });

  it('任一筛选生效时筛选设置按钮显示激活状态并在名称中说明', () => {
    const baseFilters = {
      keyword: '',
      type: 'all' as const,
      source: 'all' as const,
      datePreset: 'all' as const,
      dateFrom: '',
      dateTo: '',
      page: 1
    };
    const { rerender } = render(
      <MemoryRouter>
        <TransactionFilters
          filters={baseFilters}
          onKeywordChange={() => undefined}
          onTypeChange={() => undefined}
          onSourceChange={() => undefined}
          onDatePresetChange={() => undefined}
          onDateFromChange={() => undefined}
          onDateToChange={() => undefined}
          onClear={() => undefined}
          onOpenImportCenter={() => undefined}
          columnOptions={[{ key: 'date', label: '日期' }]}
          columnOrder={['date']}
          onColumnReorder={() => undefined}
          columnWidths={{}}
          onColumnResize={() => undefined}
          visibleColumns={{
            date: true,
            type: true,
            status: true,
            category: true,
            account: true,
            amount: true,
            orderNo: true,
            merchantOrderNo: true,
            note: true
          }}
          onToggleColumn={vi.fn()}
          bulkSelectionEnabled={false}
          onToggleBulkSelection={() => undefined}
          minAvailableDate="2026-02-01"
          maxAvailableDate="2026-02-28"
          onQuickAdd={() => undefined}
          privacyMode={false}
          onTogglePrivacy={() => undefined}
          sidePanelVisible
          onToggleSidePanel={() => undefined}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: '筛选设置' })).not.toHaveClass('active');

    const withDateFilter = { ...baseFilters, datePreset: 'thisMonth' as const };
    rerender(
      <MemoryRouter>
        <TransactionFilters
          filters={withDateFilter}
          onKeywordChange={() => undefined}
          onTypeChange={() => undefined}
          onSourceChange={() => undefined}
          onDatePresetChange={() => undefined}
          onDateFromChange={() => undefined}
          onDateToChange={() => undefined}
          onClear={() => undefined}
          onOpenImportCenter={() => undefined}
          columnOptions={[{ key: 'date', label: '日期' }]}
          columnOrder={['date']}
          onColumnReorder={() => undefined}
          columnWidths={{}}
          onColumnResize={() => undefined}
          visibleColumns={{
            date: true,
            type: true,
            status: true,
            category: true,
            account: true,
            amount: true,
            orderNo: true,
            merchantOrderNo: true,
            note: true
          }}
          onToggleColumn={vi.fn()}
          bulkSelectionEnabled={false}
          onToggleBulkSelection={() => undefined}
          minAvailableDate="2026-02-01"
          maxAvailableDate="2026-02-28"
          onQuickAdd={() => undefined}
          privacyMode={false}
          onTogglePrivacy={() => undefined}
          sidePanelVisible
          onToggleSidePanel={() => undefined}
        />
      </MemoryRouter>
    );
    const activeTrigger = screen.getByRole('button', { name: '筛选设置 · 已启用筛选' });
    expect(activeTrigger).toHaveClass('active');
  });

  it('打开高级筛选对话框后只展示筛选与表格设置', () => {
    renderFilters();

    const trigger = screen.getByRole('button', { name: '筛选设置' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).not.toHaveAttribute('aria-controls');
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '筛选与显示设置' });
    expect(dialog).toHaveAttribute('id', 'tx-filter-dialog');
    expect(trigger).toHaveAttribute('aria-controls', 'tx-filter-dialog');
    expect(screen.getByRole('heading', { name: '来源筛选' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '表格显示' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '导入与整理' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '导出 CSV' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '导入微信' })).not.toBeInTheDocument();
  });

  it('从工具栏打开导入中心入口', () => {
    const onOpenImportCenter = vi.fn();
    renderFilters({ onOpenImportCenter });
    const importButton = screen.getByRole('button', { name: '导入账单' });
    expect(importButton).toHaveAttribute('aria-haspopup', 'dialog');
    expect(importButton).not.toHaveAttribute('aria-controls');
    fireEvent.click(importButton);
    expect(onOpenImportCenter).toHaveBeenCalledTimes(1);
  });

  it('导入中心对话框打开时工具栏入口关联对话框 id', () => {
    renderFilters({ importCenterOpen: true });

    const importButton = screen.getByRole('button', { name: '导入账单' });
    expect(importButton).toHaveAttribute('aria-haspopup', 'dialog');
    expect(importButton).toHaveAttribute('aria-controls', 'bill-import-center-dialog');
  });

  it('点击完成后关闭高级筛选对话框', () => {
    renderFilters();

    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));
    fireEvent.click(screen.getByRole('button', { name: '完成' }));

    expect(screen.queryByRole('dialog', { name: '筛选与显示设置' })).not.toBeInTheDocument();
  });

  it('在关键词框按 Esc 清空已有关键词,空关键词时不拦截按键', () => {
    const onKeywordChange = vi.fn();
    renderFilters({
      filters: {
        keyword: '咖啡',
        type: 'all',
        source: 'all',
        datePreset: 'custom',
        dateFrom: '',
        dateTo: '',
        page: 1
      },
      onKeywordChange
    });
    const input = screen.getByLabelText('关键词');

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onKeywordChange).toHaveBeenCalledWith('');

    // 输入法组词期间的 Esc 用来取消候选,不该清空搜索词。
    onKeywordChange.mockClear();
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(onKeywordChange).not.toHaveBeenCalled();
  });
});

/*
 * WCAG 2.5.7(拖拽移动,AA):列序原来只能在表头拖。
 * 设置面板里的上移/下移必须是真能用的等价入口,并且首尾要禁用。
 */
describe('列序:不依赖拖拽的上移/下移', () => {
  const columns = [
    { key: 'date' as const, label: '日期' },
    { key: 'type' as const, label: '类型' },
    { key: 'note' as const, label: '备注' }
  ];

  it('点「上移」把当前列移到上一列的key上,并调用同一个 onColumnReorder', () => {
    const onColumnReorder = vi.fn();
    renderFilters({
      columnOptions: columns,
      columnOrder: ['date', 'type', 'note'],
      onColumnReorder
    });
    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));

    fireEvent.click(screen.getByRole('button', { name: '上移 类型' }));
    expect(onColumnReorder).toHaveBeenCalledWith('type', 'date');

    fireEvent.click(screen.getByRole('button', { name: '下移 类型' }));
    expect(onColumnReorder).toHaveBeenCalledWith('type', 'note');
  });

  it('首项不能再上移、末项不能再下移(按钮禁用)', () => {
    renderFilters({ columnOptions: columns, columnOrder: ['date', 'type', 'note'] });
    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));

    expect(screen.getByRole('button', { name: '上移 日期' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下移 备注' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下移 日期' })).not.toBeDisabled();
  });

  /*
   * WCAG 2.5.7(拖拽移动,AA):列宽原来只能拖表头。方向键解决的是 2.1.1,
   * 而 2.5.7 要的是**单指、非拖拽**的入口,所以这里必须是能点的按钮。
   */
  it('点「加宽」按钮改列宽,不依赖拖拽;没设置过宽度的列按最小宽度起算', () => {
    const onColumnResize = vi.fn();
    renderFilters({
      columnOptions: columns,
      columnOrder: ['date', 'type', 'note'],
      columnWidths: {},
      onColumnResize
    });
    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));

    fireEvent.click(screen.getByRole('button', { name: '加宽 日期' }));
    expect(onColumnResize).toHaveBeenCalledWith('date', 90 + 16);
  });

  it('已设置过宽度的列从当前宽度起算,不是回到最小值', () => {
    const onColumnResize = vi.fn();
    renderFilters({
      columnOptions: columns,
      columnOrder: ['date', 'type', 'note'],
      columnWidths: { note: 200 },
      onColumnResize
    });
    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));

    fireEvent.click(screen.getByRole('button', { name: '加宽 备注' }));
    expect(onColumnResize).toHaveBeenCalledWith('note', 216);

    fireEvent.click(screen.getByRole('button', { name: '收窄 备注' }));
    expect(onColumnResize).toHaveBeenCalledWith('note', 184);
  });

  it('已经到边界的列,对应按钮禁用(点不出无变化的动作)', () => {
    renderFilters({
      columnOptions: columns,
      columnOrder: ['date', 'type', 'note'],
      // 备注已在最窄(90),日期已在最宽(640)
      columnWidths: { note: 90, date: 640 }
    });
    fireEvent.click(screen.getByRole('button', { name: '筛选设置' }));

    expect(screen.getByRole('button', { name: '收窄 备注' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '加宽 备注' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '加宽 日期' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '收窄 日期' })).not.toBeDisabled();
  });
});
