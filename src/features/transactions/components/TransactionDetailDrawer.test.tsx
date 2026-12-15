import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { TransactionDetailDrawer } from './TransactionDetailDrawer';
import { ALIPAY_LOGO_URL, WECHAT_LOGO_URL } from '../../../shared/config/brandAssets';

vi.mock('../../../shared/lib/backup', () => ({
  loadWebdavConfig: vi.fn(() => ({
    endpoint: '',
    username: '',
    password: '',
    remoteFilePath: 'ledgerflow/backup.json',
    proxyEnabled: true,
    proxyBasePath: '/api/webdav'
  })),
  sanitizeWebdavConfig: vi.fn((input) => input),
  webdavUploadFile: vi.fn()
}));

const sample = {
  id: 'tx_1',
  type: 'expense' as const,
  categoryId: 'cat-1',
  accountId: 'acc-1',
  amount: 100,
  date: new Date('2026-01-01').toISOString(),
  updatedAt: new Date('2026-01-02T10:30:00').toISOString(),
  note: '午餐',
  tags: ['餐饮'],
  merchantOrderNo: 'MERCHANT-123456'
};

describe('TransactionDetailDrawer', () => {
  it('点击复制 JSON 触发回调', () => {
    const onCopyJson = vi.fn();

    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="现金"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={onCopyJson}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          privacyMode
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    expect(screen.getAllByText('¥••••').length).toBeGreaterThan(0);
    expect(screen.getByText('ME***56')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '复制 JSON' }));
    expect(onCopyJson).toHaveBeenCalledTimes(1);
  });

  it('应显示收支圆圈标签，并在支付宝账户显示图标', () => {
    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="支付宝"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    expect(screen.getByLabelText('支出')).toBeInTheDocument();
    expect(document.querySelectorAll('.alipay-icon').length).toBeGreaterThan(0);
    expect(document.querySelector('.alipay-icon')).toHaveAttribute('src', ALIPAY_LOGO_URL);
    expect(screen.getByText('最后修改')).toBeInTheDocument();
  });

  it('应在微信账户显示 OSS 微信图标', () => {
    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="微信"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    expect(document.querySelector('.wechat-icon')).toHaveAttribute('src', WECHAT_LOGO_URL);
  });

  it('应展示退款冲正关系，并可在时间轴模式显示关联原单', () => {
    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={{
            ...sample,
            id: 'tx-refund',
            amount: 25,
            adjustmentKind: 'refund',
            refundOfTransactionId: 'tx-origin'
          }}
          categoryName="餐饮"
          accountName="支付宝"
          source="alipay"
          relatedOrigin={{
            id: 'tx-origin',
            type: 'expense',
            categoryId: 'cat-1',
            accountId: 'acc-1',
            amount: 88,
            date: new Date('2026-01-02').toISOString(),
            note: '原始订单',
            tags: []
          }}
          relatedRefunds={[]}
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('退款 / 冲正')).toBeInTheDocument();
    expect(screen.getByLabelText('退款')).toHaveClass('transaction-type-badge-income');
    expect(screen.getByText('+¥25.00')).toHaveClass('text-income');
    expect(screen.getByText(/原始订单/)).toBeInTheDocument();

    expect(screen.getByText(/关联原单：原始订单/)).toBeInTheDocument();
  });

  it('未配置 WebDAV 时应提示不可上传', () => {
    const onAttachmentUploadStatus = vi.fn();

    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="现金"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          onAttachmentUploadStatus={onAttachmentUploadStatus}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '上传附件' }));
    expect(onAttachmentUploadStatus).toHaveBeenCalledWith(
      expect.stringContaining('WebDAV 配置'),
      'warning'
    );
  });

  it('点击分享账单触发回调', () => {
    const onShareBill = vi.fn();
    const onDelete = vi.fn();
    const onQuickAdd = vi.fn();

    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="现金"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={onShareBill}
          onDelete={onDelete}
          onAiRecategorize={() => undefined}
          onQuickAdd={onQuickAdd}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '分享' }));
    expect(onShareBill).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText('更多'));
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onQuickAdd).not.toHaveBeenCalled();
  });

  it('仅对已完成普通交易显示退款入口', () => {
    const renderDrawer = (status: 'completed' | 'pending') =>
      render(
        <MemoryRouter>
          <TransactionDetailDrawer
            open
            transaction={{ ...sample, status }}
            categoryName="餐饮"
            accountName="现金"
            source="manual"
            onClose={() => undefined}
            onCopyNote={() => undefined}
            onCopyJson={() => undefined}
            onShareBill={() => undefined}
            onDelete={() => undefined}
            onRefund={() => undefined}
            onAiRecategorize={() => undefined}
            onQuickAdd={() => undefined}
          />
        </MemoryRouter>
      );

    const completedView = renderDrawer('completed');
    expect(screen.getByRole('button', { name: /发起退款/ })).toBeInTheDocument();

    completedView.unmount();
    renderDrawer('pending');
    expect(screen.queryByRole('button', { name: /发起退款/ })).not.toBeInTheDocument();
  });
  it('点打印先打开应用内预览,不再依赖会被拦的 window.open', () => {
    // 回归:handlePrint 曾用 window.open(..., 'noopener', ...) 并直接 return,
    // 而带 noopener 时返回值恒为 null,于是点「打印 A4」什么都不会发生。
    const openSpy = vi.spyOn(window, 'open');

    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="现金"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onAiRecategorize={() => undefined}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: '打印 A4' }));

    const preview = screen.getByRole('dialog', { name: '打印预览' });
    expect(preview).toBeInTheDocument();
    expect(preview.querySelector('iframe')?.getAttribute('srcdoc')).toContain('账单详情');
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });
});

/*
 * WCAG 2.1.1(键盘可达):抽屉高度原来只能拖。手柄是个 button,能 Tab 到,
 * 但按什么都不动 —— 所以"能被聚焦"不等于"功能可达",测试要按**值有没有变**来断言。
 */
describe('TransactionDetailDrawer 高度可调(WCAG 2.1.1)', () => {
  const renderDrawer = () =>
    render(
      <MemoryRouter>
        <TransactionDetailDrawer
          open
          transaction={sample}
          categoryName="餐饮"
          accountName="现金"
          source="manual"
          onClose={() => undefined}
          onCopyNote={() => undefined}
          onCopyJson={() => undefined}
          onShareBill={() => undefined}
          onDelete={() => undefined}
          onRefund={() => undefined}
          onAiRecategorize={() => undefined}
          onQuickAdd={() => undefined}
        />
      </MemoryRouter>
    );

  const getHandle = () => screen.getByRole('separator', { name: /调整详情抽屉高度/ });

  it('手柄是 Window Splitter:可聚焦,并报告当前值与上下限', () => {
    renderDrawer();
    const handle = getHandle();

    expect(handle).toHaveAttribute('tabindex', '0');
    const min = Number(handle.getAttribute('aria-valuemin'));
    const max = Number(handle.getAttribute('aria-valuemax'));
    const now = Number(handle.getAttribute('aria-valuenow'));
    expect(min).toBeGreaterThan(0);
    expect(max).toBeGreaterThan(min);
    // 初值必须落在区间内:报 0 而 min 是 300 多,读屏用户会听到自相矛盾的值。
    expect(now).toBeGreaterThanOrEqual(min);
    expect(now).toBeLessThanOrEqual(max);
  });

  it('箭头键 / Shift 粗档 / Home / End 都能改高度', () => {
    renderDrawer();
    const handle = getHandle();
    const value = () => Number(handle.getAttribute('aria-valuenow'));
    const min = Number(handle.getAttribute('aria-valuemin'));
    const max = Number(handle.getAttribute('aria-valuemax'));

    fireEvent.keyDown(handle, { key: 'End' });
    expect(value()).toBe(max);

    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(value()).toBe(max - 16);

    fireEvent.keyDown(handle, { key: 'ArrowDown', shiftKey: true });
    expect(value()).toBe(max - 16 - 48);

    fireEvent.keyDown(handle, { key: 'Home' });
    expect(value()).toBe(min);

    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(value()).toBe(min + 16);
  });

  /*
   * WCAG 2.5.7(拖拽移动,AA):方向键解决的是 2.1.1,2.5.7 要的是**单指、非拖拽**的入口。
   * 所以抽屉顶部两侧各有一个 −/+ 按钮,点一下就能改。
   */
  it('两侧的 −/+ 按钮能改高度,并在边界禁用', () => {
    renderDrawer();
    const handle = screen.getByRole('separator', { name: /调整详情抽屉高度/ });
    const value = () => Number(handle.getAttribute('aria-valuenow'));
    const min = Number(handle.getAttribute('aria-valuemin'));
    const max = Number(handle.getAttribute('aria-valuemax'));
    const down = screen.getByRole('button', { name: '调低详情抽屉' });
    const up = screen.getByRole('button', { name: '调高详情抽屉' });

    // jsdom 量不到真实高度,起点被钳到最小 → 「调低」应当是禁用的
    expect(value()).toBe(min);
    expect(down).toBeDisabled();

    fireEvent.click(up);
    expect(value()).toBe(min + 16);
    fireEvent.click(up);
    expect(value()).toBe(min + 32);
    expect(down).not.toBeDisabled();

    fireEvent.click(down);
    expect(value()).toBe(min + 16);

    // 一直加到底:停在最大值,「调高」自行禁用(点禁用按钮不会有反应,循环是安全的)
    for (let i = 0; i < 40; i += 1) fireEvent.click(up);
    expect(value()).toBe(max);
    expect(up).toBeDisabled();
  });
});
