import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../../i18n';
import { RouteLoadingSkeleton } from './RouteLoadingSkeleton';

describe('RouteLoadingSkeleton', () => {
  it('用 role=status 宣告页面加载中,视觉骨架对读屏隐藏', () => {
    const { container } = render(<RouteLoadingSkeleton />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('页面加载中…');
    expect(status).toHaveAttribute('aria-busy', 'true');

    // 至少有卡片与列表行骨架占位,且都在 aria-hidden 容器里,不会被读成一堆空 div。
    const skeletonNodes = container.querySelectorAll('.skeleton');
    expect(skeletonNodes.length).toBeGreaterThan(5);
    expect(container.querySelector('.route-loading-cards')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.route-loading-panel')).toHaveAttribute('aria-hidden', 'true');
  });
});
