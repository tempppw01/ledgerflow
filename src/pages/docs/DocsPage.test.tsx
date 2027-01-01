import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { DocsPage } from './DocsPage';

function renderDocs() {
  return render(
    <MemoryRouter initialEntries={['/docs']}>
      <DocsPage />
    </MemoryRouter>
  );
}

describe('DocsPage 文档搜索', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  it('在同一个状态区播报结果数量与空状态', () => {
    renderDocs();
    const search = screen.getByRole('searchbox', { name: '搜索主题或章节' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: '账单' } });
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    const resultLinks = status.parentElement?.querySelectorAll('a') ?? [];
    expect(resultLinks.length).toBeGreaterThan(0);
    expect(status).toHaveTextContent(`找到 ${resultLinks.length} 条结果`);

    // 换成无匹配关键词后仍是同一个 live region 节点,只更新文案,避免读屏漏报新插入的状态区
    fireEvent.change(search, { target: { value: 'zzzz-no-match' } });
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('没有匹配的条目');
    expect(status.parentElement?.querySelectorAll('a')).toHaveLength(0);

    // 清空关键词后回到目录,状态区移除
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
