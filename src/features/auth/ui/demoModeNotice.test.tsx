import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoModeNotice } from './DemoModeProvider';

/**
 * 窄屏折叠:角标的两个动作默认收在「▾」后面。
 *
 * 为什么值得单测:窄屏下这两颗按钮是**整行宽、各 40px 高**的,摊开就是一块 327×88 的
 * 命中区 —— 实测 390×844 的汇率页,10 个数字键里有 6 个的中心落在这一块上,
 * 点「7」触发的是「载入示例账本」。
 *
 * jsdom 不跑样式表,所以这里断言的是**状态机**(`is-actions-open` 与 `aria-expanded`
 * 必须同步);真正的显示/隐藏靠浏览器实测,见 `docs/a11y-focus-and-contrast.md`。
 * 两处断言缺一不可:只测 class 会漏掉读屏用的 aria,只测 aria 会漏掉样式没跟上。
 */
describe('演示模式角标的窄屏折叠', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('默认收起,点一下展开、再点一下收起', async () => {
    const actor = userEvent.setup();
    render(<DemoModeNotice onExit={() => undefined} />);

    const notice = () => document.querySelector('.demo-mode-notice');
    const expand = screen.getByRole('button', { name: '展开演示模式操作' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(expand).toHaveAttribute('aria-controls', 'demo-mode-notice-actions');
    const actions = document.getElementById('demo-mode-notice-actions');
    expect(actions).toContainElement(screen.getByRole('button', { name: '登录以使用你的账本' }));
    expect(notice()?.className).not.toContain('is-actions-open');

    await actor.click(expand);

    const collapse = screen.getByRole('button', { name: '收起演示模式操作' });
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(collapse).toHaveAttribute('aria-controls', 'demo-mode-notice-actions');
    expect(notice()?.className).toContain('is-actions-open');

    await actor.click(collapse);

    expect(screen.getByRole('button', { name: '展开演示模式操作' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('button', { name: '展开演示模式操作' })).toHaveAttribute(
      'aria-controls',
      'demo-mode-notice-actions'
    );
    expect(notice()?.className).not.toContain('is-actions-open');
  });

  it('折叠不影响「登录以使用你的账本」这条出口', async () => {
    const onExit = vi.fn();
    const actor = userEvent.setup();
    render(<DemoModeNotice onExit={onExit} />);

    // 出口按钮一直在 DOM 里(窄屏只是收在折叠区后面),所以它必须一直可点。
    await actor.click(screen.getByRole('button', { name: '登录以使用你的账本' }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('「我知道了」能把角标整块收起来', async () => {
    const actor = userEvent.setup();
    render(<DemoModeNotice onExit={() => undefined} />);

    expect(document.querySelector('.demo-mode-notice')).not.toBeNull();

    await actor.click(screen.getByRole('button', { name: '我知道了' }));

    expect(document.querySelector('.demo-mode-notice')).toBeNull();
  });
});
