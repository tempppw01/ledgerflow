import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * 顶栏账号菜单的触发按钮与菜单必须通过 id / aria-controls 建立关联。
 *
 * 这里读源码而不是渲染 AppLayout:渲染它要拖进 auth context、SettingsPage、数据同步门
 * 与一堆 store(jsdom 里代价很大、也容易假失败),而按钮是否关联到菜单就是这几行的
 * 全部真相。实际展开、Escape 关闭与焦点归还由浏览器实测覆盖。
 */
describe('顶栏账号菜单的关联', () => {
  const source = readFileSync(path.join(process.cwd(), 'src/widgets/layout/AppLayout.tsx'), 'utf8');

  it('打开时按钮用 aria-controls 指向菜单,关闭后移除关联', () => {
    expect(source).toContain("aria-controls={accountMenuOpen ? 'topbar-account-menu' : undefined}");
    expect(source).toContain('aria-haspopup="menu"');
    expect(source).toContain('aria-expanded={accountMenuOpen}');
  });

  it('账号菜单带稳定 id 并保留菜单语义与名称', () => {
    expect(source).toMatch(/id="topbar-account-menu"[\s\S]{0,120}role="menu"/);
    expect(source).toContain("aria-label={tFallback('layout.accountMenuAria', '账号菜单')}");
  });
});
