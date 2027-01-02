import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * 侧栏分组折叠按钮必须与分组项列表通过 id / aria-controls 建立关联。
 * 与顶栏账号菜单的测试同理:读源码而不是渲染 AppLayout,真实展开/收起与滚动
 * 行为由浏览器实测覆盖。
 */
describe('侧栏分组折叠按钮的关联', () => {
  const source = readFileSync(path.join(process.cwd(), 'src/widgets/layout/AppLayout.tsx'), 'utf8');

  it('每个分组的按钮在展开时指向该分组自己的项列表', () => {
    expect(source).toContain('const itemsId = `sidebar-section-items-${index}`;');
    expect(source).toContain(
      'aria-controls={expandedSections[section.title] ? itemsId : undefined}'
    );
    expect(source).toContain('aria-expanded={expandedSections[section.title]}');
  });

  it('分组项列表包在带 id 的容器里,图标栏折叠态不设 id', () => {
    expect(source).toContain('id={collapsed ? undefined : itemsId}');
    expect(source).toContain('className="sidebar-section-items"');
  });
});
