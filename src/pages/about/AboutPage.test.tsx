import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { APP_GITHUB_URL, APP_VERSION } from '../../shared/config/app';
import { AboutPage } from './AboutPage';

const releases = [
  {
    tag_name: `v${APP_VERSION}`,
    name: 'Current release',
    body: '## Current changes\n\n**Current release summary.** See [the full notes](https://example.com).',
    html_url: `${APP_GITHUB_URL}/releases/tag/v${APP_VERSION}`,
    published_at: '2026-11-29T10:00:00Z',
    draft: false,
    prerelease: false
  },
  {
    tag_name: 'v0.52.4',
    name: 'Previous release',
    body: '## Previous changes\n\n**Previous release summary.**',
    html_url: `${APP_GITHUB_URL}/releases/tag/v0.52.4`,
    published_at: '2026-11-28T10:00:00Z',
    draft: false,
    prerelease: false
  },
  {
    tag_name: 'v0.52.3',
    name: 'Older release',
    body: '## Older changes\n\nOlder release summary.',
    html_url: `${APP_GITHUB_URL}/releases/tag/v0.52.3`,
    published_at: '2026-11-27T10:00:00Z',
    draft: false,
    prerelease: false
  }
];

describe('AboutPage GitHub releases', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('从 GitHub 加载版本并默认只展示前两条,其余可展开', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify(releases), { status: 200 }));
    render(<AboutPage />);

    expect(screen.getByRole('status')).toHaveTextContent('正在从 GitHub 加载版本记录');
    await screen.findByText('Current release summary. See the full notes.');

    const list = screen.getByRole('list');
    expect(list).toHaveAttribute('id', 'about-release-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).queryByText('Older release summary.')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/github/releases?per_page=20',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );

    const toggle = screen.getByRole('button', { name: '展开其余 1 个版本' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'about-release-list');
    fireEvent.click(toggle);
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('Older release summary.')).toBeInTheDocument();
    expect(toggle).toHaveAccessibleName('收起其他版本');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'about-release-list');
  });

  it('请求失败时显示错误并可重试', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify(releases), { status: 200 }));
    render(<AboutPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法加载 GitHub 版本记录');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(screen.getByRole('list')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('保留既有版本信息与检查更新入口,不渲染来源说明', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(releases)))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ tag_name: `v${APP_VERSION}`, html_url: APP_GITHUB_URL }))
      );
    render(<AboutPage />);

    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '检查更新' })).toBeInTheDocument();
    expect(screen.queryByText(/说明文字为发布说明/)).not.toBeInTheDocument();
    expect(screen.queryByText('我们为什么做这件事')).not.toBeInTheDocument();
    expect(screen.queryByText('产品设计原则')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '检查更新' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已是最新版本'));
    expect(fetchMock).toHaveBeenLastCalledWith('/api/github/releases/latest');
  });
});
