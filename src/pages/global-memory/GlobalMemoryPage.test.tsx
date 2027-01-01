import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../i18n';
import type { GlobalMemoryItem } from '../../shared/store/globalMemory';
import { useGlobalMemoryStore } from '../../shared/store/useGlobalMemoryStore';
import { GlobalMemoryPage } from './GlobalMemoryPage';

function memory(id: string, title: string): GlobalMemoryItem {
  return {
    id,
    title,
    content: `${title}的内容`,
    type: 'user_preference',
    source: 'manual',
    sourceTrace: [],
    sourceIds: [],
    confidence: 1,
    score: 1,
    status: 'active',
    origin: 'manual',
    pinned: false,
    disabled: false,
    embeddingText: title,
    lastUsedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z'
  };
}

describe('GlobalMemoryPage', () => {
  beforeEach(() => {
    useGlobalMemoryStore.setState({
      memories: [memory('mem-1', '偏好低风险组合'), memory('mem-2', '每月先存钱')]
    });
  });

  afterEach(() => {
    useGlobalMemoryStore.getState().clearMemories();
  });

  it('批量删除前先确认，取消时保留记忆与选择', async () => {
    render(<GlobalMemoryPage />);

    await userEvent.click(screen.getByRole('checkbox', { name: '选择记忆 偏好低风险组合' }));
    await userEvent.click(screen.getByRole('button', { name: '批量删除' }));

    const dialog = screen.getByRole('dialog', { name: '删除选中的记忆？' });
    expect(dialog).toHaveTextContent('1 条记忆');
    expect(useGlobalMemoryStore.getState().memories).toHaveLength(2);

    await userEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog', { name: '删除选中的记忆？' })).toBeNull();
    expect(useGlobalMemoryStore.getState().memories).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: '选择记忆 偏好低风险组合' })).toBeChecked();
  });

  it('确认批量删除后移除选中的记忆，并把焦点交给提示', async () => {
    render(<GlobalMemoryPage />);

    await userEvent.click(screen.getByRole('checkbox', { name: '选择记忆 偏好低风险组合' }));
    await userEvent.click(screen.getByRole('button', { name: '批量删除' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: '删除选中的记忆？' })).getByRole('button', {
        name: '确认删除'
      })
    );

    expect(useGlobalMemoryStore.getState().memories.map((item) => item.id)).toEqual(['mem-2']);
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已删除 1 条记忆');
    expect(toast).toHaveFocus();
    expect(screen.queryByRole('button', { name: '批量删除' })).toBeNull();
  });

  it('清空全部记忆前先确认，取消保留、确认后清空并聚焦提示', async () => {
    render(<GlobalMemoryPage />);

    await userEvent.click(screen.getByRole('checkbox', { name: '选择记忆 偏好低风险组合' }));
    await userEvent.click(screen.getByRole('button', { name: '清空记忆' }));

    const dialog = screen.getByRole('dialog', { name: '清空全部记忆？' });
    expect(dialog).toHaveTextContent('2 条记忆');
    await userEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    expect(useGlobalMemoryStore.getState().memories).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: '清空记忆' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: '清空全部记忆？' })).getByRole('button', {
        name: '确认清空'
      })
    );

    expect(useGlobalMemoryStore.getState().memories).toEqual([]);
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已清空全部记忆');
    expect(toast).toHaveFocus();
    expect(screen.getByText('当前没有符合条件的记忆')).toBeInTheDocument();
  });

  it('单条删除确认后提示接管焦点', async () => {
    render(<GlobalMemoryPage />);

    const card = screen.getByText('偏好低风险组合').closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: '删除' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: '删除这条记忆？' })).getByRole('button', {
        name: '确认删除'
      })
    );

    expect(useGlobalMemoryStore.getState().memories.map((item) => item.id)).toEqual(['mem-2']);
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已删除这条记忆');
    expect(toast).toHaveFocus();
  });

  it('置顶等普通操作仍把焦点留在原按钮，不被提示抢走', async () => {
    render(<GlobalMemoryPage />);

    const card = screen.getByText('偏好低风险组合').closest('article') as HTMLElement;
    await userEvent.click(within(card).getByRole('button', { name: '置顶' }));

    expect(
      useGlobalMemoryStore.getState().memories.find((item) => item.id === 'mem-1')?.pinned
    ).toBe(true);
    const toast = document.querySelector('.toast') as HTMLElement;
    expect(toast).toHaveTextContent('已置顶记忆');
    expect(toast).not.toHaveFocus();
    expect(screen.getByRole('button', { name: '取消置顶' })).toHaveFocus();
  });

  it('筛选条件变化时在同一状态区播报匹配数量，包括 0 条', async () => {
    render(<GlobalMemoryPage />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('当前显示 2 条记忆');

    await userEvent.selectOptions(screen.getByLabelText('按内容筛选'), 'risk_preference');
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('当前显示 0 条记忆');
    expect(screen.getByText('当前没有符合条件的记忆')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('按内容筛选'), 'user_preference');
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('当前显示 2 条记忆');
  });
});
