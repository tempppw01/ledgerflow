#!/usr/bin/env node
/**
 * 界面缺陷扫描:横向溢出 / 文字被裁 / 元素重叠 / 可点区域过小 / 文字对比度。
 *
 * 和 `audit-ui-browser.mjs`(查控制台错误 + 4xx/5xx)、`audit-contrast.mjs`(只查对比度)
 * 互补:这两个都不能回答「有没有东西被裁掉 / 被挤没了 / 压在一起」。2026-12-01 那次
 * 两处真缺陷就是这样找出来的 —— 窄屏持仓金额被压成 `¥9...`、还款图例账户名只剩一个字,
 * 两者都**不报控制台错误、也不报请求失败**,肉眼要滚到那一屏才看得见。
 *
 * 最大的坑是**误报**:量出来的「异常」大部分是刻意的设计。所以每一条检测都带排除规则,
 * 下面列的这几类都实测确认过是刻意做法,必须放过,否则报告会被噪音淹掉:
 *
 *   · `overflow-x: auto` 的卡片轮播(投资页 11 张行情卡)—— 子元素「超出视口」是正常的;
 *   · 移动端交易行的滑动操作层 —— 外层有 `overflow: hidden`,页面本身没有横向滚动条。
 *     判定要看 `documentElement.scrollWidth`,不能只看子元素越界;
 *   · `.skip-to-content`「跳到主内容」—— 1px 隐藏、聚焦才展开;
 *   · `.visually-hidden` / 1x1 技法 —— 读屏用,不是可见文字;
 *   · SVG 内部图元 —— `<path>`/`<circle>` 天然互相重叠、也常超出 viewBox;
 *   · 渐变底或半透明底上的文字 —— 算不出确定背景色,单独计数跳过,不猜;
 *   · `aria-hidden="true"` 的内容 —— 装饰性字标(例如订阅卡上的品牌字)属
 *     WCAG 1.4.3 的 logotype 豁免,不该按正文要求它;
 *   · `<colgroup>` / `<col>` / `<caption>` —— 表格列定义本来就与单元格占同一块区域;
 *   · 被 1px 技法藏起来的文字(clientWidth ≤ 2)—— 读屏用,不是被裁的可见内容。
 *
 * 判定门槛只认硬标准,避免噪音淹没真信号:
 *   · 可点区域 —— WCAG 2.5.8(Target Size, AA)。注意它有**两条**通过路径:尺寸到 24×24,
 *     或者**间距达标**(以目标外接矩形中心画 24px 直径的圆,不与任何其他目标相交)。
 *     只量尺寸会把大量"合格"判成不合格 —— 本仓库实测 41 处尺寸不足的目标全部靠间距通过。
 *     想连 24~44 的建议区间一起看,加 `--all`(它只是建议,不是失败项);
 *   · 对比度 —— WCAG 1.4.3 AA:正文 4.5:1、大号文字(≥24px,或 ≥18.66px 且 bold)3:1;
 *   · 裁切/溢出/重叠 —— 没有对外标准,按"肉眼可辨"取阈值(裁切 lost>2、重叠面积 >35%)。
 *
 * 用法:
 *   node scripts/audit-ui-defects.mjs --base=http://localhost:5173
 *   node scripts/audit-ui-defects.mjs --base=... --dark
 *   node scripts/audit-ui-defects.mjs --base=... --width=390 --height=844
 *   node scripts/audit-ui-defects.mjs --base=... --routes=/,/transactions
 *   node scripts/audit-ui-defects.mjs --base=... --all
 *
 * 依赖 playwright 与一个已存在的演示账号,所以和另外两个审计一样**不在 CI 里**。
 * 找不到 playwright 时用 PLAYWRIGHT_MODULE 指定它的 index.mjs。
 *
 * 退出码:有发现即 1,全干净才 0 —— 便于串进脚本。
 */

import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/*
 * 同时接受 `--out=x` 与 `--out x` 两种写法。
 *
 * 只认等号那种写法是会出事的:我按 `--out .audit/dark-390.json`(空格)跑,
 * 参数被静默忽略、退回默认的 `.audit/ui-defects.json`,于是连跑两次时后一次把
 * 前一次的报**悄悄覆盖**掉了 —— 表面上看每一条输出都很正常。
 * 这类「参数没生效但流程照常走完」的失败,比报错难查得多。
 */
const argOf = (name, dflt) => {
  const withEq = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (withEq) return withEq.slice(name.length + 3);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return dflt;
  const next = process.argv[idx + 1];
  return next && !next.startsWith('--') ? next : dflt;
};

const base = argOf('base', 'http://localhost:5173');
const dark = process.argv.includes('--dark');
const width = Number(argOf('width', 1440));
const height = Number(argOf('height', 900));
const outFile = argOf('out', '.audit/ui-defects.json');
/*
 * 可点区域的门槛:默认 24×24(WCAG 2.5.8 AA 的最低线),`--all` 时放宽到 44px
 * (舒适值,属建议区间)。
 *
 * 这个值必须在这里算好、再注入下面的 SCAN —— 不能在 SCAN 里读 process.argv:
 * SCAN 是拿到**浏览器**里跑的,那边没有 process(实测报 ReferenceError:
 * process is not defined,22 条路由全挂)。
 */
const minTarget = process.argv.includes('--all') ? 44 : 24;

const EMAIL = process.env.AUDIT_EMAIL || 'demo.mcp@ledgerflow.local';
const PASSWORD = process.env.AUDIT_PASSWORD || 'ledgerflow-mcp-2026';

/*
 * 覆盖的路径要和 src/app/router/router.tsx 对齐(和 audit-ui-browser.mjs 同一份清单)。
 * 加路由之后请顺手核对一次 —— 漏掉的页面从来没被跑过,而报告里看不出来。
 * `check:audit-routes` 守的是 audit-ui-browser.mjs,这份清单靠人工保持同步。
 */
const ROUTES = [
  '/',
  '/transactions',
  '/transactions/new',
  '/tags',
  '/settings',
  '/smart-budget',
  '/assistant',
  '/global-memory',
  '/financial-analysis',
  '/categories-accounts',
  '/balance-changes',
  '/investments',
  '/subscriptions',
  '/repayment-management',
  '/database-settings',
  '/recycle-bin',
  '/exchange',
  '/salary-tools',
  '/finance',
  '/help',
  '/about',
  '/这条路径不存在-用来验404' // 通配 404 页也要能安全渲染
];

function resolvePlaywright() {
  for (const c of [
    process.env.PLAYWRIGHT_MODULE,
    path.join(ROOT, 'node_modules', 'playwright', 'index.mjs'),
    path.join(
      process.env.USERPROFILE || '',
      '.dsh',
      'profiles',
      'desktop',
      'node_modules',
      'playwright',
      'index.mjs'
    )
  ])
    if (c && existsSync(c)) return pathToFileURL(c).href;
  throw new Error(
    '找不到 playwright。用 PLAYWRIGHT_MODULE 指定它的 index.mjs,或 npx playwright install 后重试。'
  );
}

/*
 * 机器上装的 chromium 常常比 playwright 期望的版本旧/新(例如 playwright 要 1255、
 * ms-playwright 里只有 1248),默认启动会报 "Executable doesn't exist"。
 * 这里直接拿已装的那一份,省掉 `npx playwright install`。
 */
function installedChromium() {
  const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (!existsSync(root)) return null;
  const builds = readdirSync(root)
    .filter((n) => /^chromium-\d+$/.test(n))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const b of builds)
    for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
      const p = path.join(root, b, rel);
      if (existsSync(p)) return p;
    }
  return null;
}

// 注入浏览器执行的扫描。写成字符串是因为要 page.evaluate 到页面上下文里跑。
//
// ⚠ 这段注释里**不要用反引号**:SCAN 整体是一个模板字符串,注释里写一个反引号
// 就会把字符串提前结束掉。我在这上面栽过两次(先是 SyntaxError,再是
// "Unexpected identifier"),两次都是靠跑起来才发现的。这里一律用「」或直接写名字。
const SCAN = `(() => {
  const MIN_TARGET = ${minTarget};
  const R = { offscreen: [], clipped: [], tiny: [], tinySpacingOkSamples: [], contrast: [], overlap: [] };
  const skipped = { gradientBg: 0, ariaHidden: 0, visuallyHidden: 0, scrollContainer: 0 };
  const seen = new Set();
  const push = (kind, arr, el, extra) => {
    const cls = typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.')
      : '';
    const k = kind + '|' + el.tagName + cls + '|' + (el.innerText || '').slice(0, 24);
    if (seen.has(k)) return;
    seen.add(k);
    if (arr.length >= 12) return;
    const r = el.getBoundingClientRect();
    arr.push(Object.assign({
      sel: el.tagName.toLowerCase() + cls,
      text: (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').slice(0, 40),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]
    }, extra || {}));
  };

  const isHidden = (el) =>
    !!el.closest('.skip-to-content') ||
    !!el.closest('.visually-hidden') ||
    !!el.closest('[inert]');
  const isSvg = (el) => !!el.ownerSVGElement || el.tagName === 'svg';
  const isAriaHidden = (el) => !!el.closest('[aria-hidden="true"]');

  // 刻意做的横向滚动容器(卡片轮播/表格横滑)不算溢出
  const inScroller = (el) => {
    let n = el.parentElement;
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 1) {
        skipped.scrollContainer++;
        return true;
      }
      n = n.parentElement;
    }
    return false;
  };

  const de = document.documentElement;
  const docOverflow =
    de.scrollWidth > de.clientWidth + 1
      ? { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth }
      : null;

  // 1) 超出视口右边
  document.querySelectorAll('body *').forEach((el) => {
    if (isSvg(el) || isHidden(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    if (getComputedStyle(el).visibility === 'hidden') return;
    if (r.right > window.innerWidth + 1.5 && !inScroller(el)) {
      push('overflow', R.offscreen, el, { overhang: Math.round(r.right - window.innerWidth) });
    }
  });

  // 2) 文字被裁
  document.querySelectorAll('body *').forEach((el) => {
    if (isHidden(el)) return;
    const hasText = Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && n.textContent.trim().length > 1
    );
    if (!hasText) return;
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'hidden' && cs.overflow !== 'hidden') return;
    // clientWidth <= 2 是「1px 技法」藏起来的文字(读屏用),不是被裁的可见内容
    if (el.clientWidth > 2 && el.scrollWidth > el.clientWidth + 2) {
      /*
       * ellipsis / hasTitle 不是排除条件 —— 真正的裁切缺陷也常常正是用了省略号才"看起来正常"
       * (2026-12-01 那个图例账户名只剩一个字的 bug 就是 overflow:hidden + text-overflow:ellipsis)。
       * 但这两个字段能让人一眼分清"刻意截断且全文在 title 里"和"该显示却没显示出来"。
       */
      push('clipped', R.clipped, el, {
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
        lost: el.scrollWidth - el.clientWidth,
        ellipsis: cs.textOverflow === 'ellipsis',
        /*
         * title 要连**祖先**一起找:整行可点的那种列表,title 挂在父级 button 上才对
         * (悬停任意位置都命中,且命中区域与可点区域一致)。只查自身与后代的话,
         * 这类「已经有兜底」的元素会被报成没兜底 —— 实测财经快讯那 16 行就是这样。
         */
        hasTitle: (() => {
          if (el.getAttribute('title') || el.querySelector('[title]')) return true;
          let up = el.parentElement;
          for (let hop = 0; up && hop < 4; hop++, up = up.parentElement) {
            if (up.getAttribute && up.getAttribute('title')) return true;
          }
          return false;
        })()
      });
    }
  });

  // 3) 可点区域过小
  /*
   * 门槛取 24×24 —— 这是 WCAG 2.5.8(Target Size,AA)的**最低**线。
   *
   * 一开始我按 32 报,结果 22 条路由一共报出 200 处,其中绝大多数是 30px 高的整宽按钮
   * (侧栏分组开关 235×30、主题按钮 30×30)—— 它们本来就过 AA,只是没到 44px 的舒适值。
   * 噪音大到把真信号埋了,所以改成只报真的低于 AA 线的;24~44px 属建议区间,用 --all 才报。
   *
   * MIN_TARGET 由 Node 侧算好后注入(浏览器里没有 process)。
   */
  const minTarget = MIN_TARGET;
  const tinyVerdict = { fail: 0, spacingOk: 0 };
  /*
   * 2.5.8 有**两条**通过路径,只量尺寸会把一半的"合格"判成不合格:
   *
   *   尺寸:目标至少 24×24;
   *   间距:以目标外接矩形中心画一个 24px 直径的圆,只要这个圆与**任何其他目标**的
   *         外接矩形、以及其他未达标目标的圆都不相交,尺寸不达标也算通过。
   *
   * 所以先收集全部目标,再对每个未达标的做圆-矩形相交判定。
   * (圆与矩形相交 = 圆心到矩形的最近距离 < 半径。)
   */
  const clickable = Array.from(
    document.querySelectorAll(
      'button, a[href], [role="button"], input[type="checkbox"], input[type="radio"], select, summary'
    )
  ).filter((el) => {
    if (isHidden(el)) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1;
  });

  // 圆心到矩形的最近距离
  const circleRectGap = (cx, cy, r, rect) => {
    const nx = Math.max(rect.left, Math.min(cx, rect.right));
    const ny = Math.max(rect.top, Math.min(cy, rect.bottom));
    return Math.hypot(cx - nx, cy - ny) - r;
  };

  clickable.forEach((el) => {
    const r = el.getBoundingClientRect();
    const under = r.width < minTarget || r.height < minTarget;
    if (!under) return;

    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const radius = minTarget / 2;
    let minGap = Infinity;
    let nearest = null;
    for (const other of clickable) {
      if (other === el) continue;
      // 只在同一"可视层级"里比较:完全不相交的容器不构成干扰,但这里一律按几何算,
      // closest 关系交给下面的读数判断,宁可多报一点也不要漏
      const gap = circleRectGap(cx, cy, radius, other.getBoundingClientRect());
      if (gap < minGap) {
        minGap = gap;
        nearest = other;
      }
    }
    const passesSpacing = minGap >= 0;
    if (passesSpacing) tinyVerdict.spacingOk++;
    else tinyVerdict.fail++;

    /*
     * 明细里只放**不合格**的(靠间距通过的进 samples)—— 混在一起的话,
     * push() 每个类别只留 12 条,前 12 条若都是「靠间距通过」,真正要修的那几条就看不见了。
     */
    const detail = {
      w: Math.round(r.width),
      h: Math.round(r.height),
      spacingGap: Number.isFinite(minGap) ? Math.round(minGap) : null,
      nearest: nearest
        ? nearest.tagName.toLowerCase() + '.' + String(nearest.className || '').split(' ')[0]
        : null
    };
    if (passesSpacing) push('tiny', R.tinySpacingOkSamples, el, detail);
    else push('tiny', R.tiny, el, Object.assign({ verdict: '不合格' }, detail));
  });

  // 4) 文字对比度
  const lum = ([r, g, b]) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const parseRgb = (v) => {
    const m = String(v).match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
    if (p.length < 3) return null;
    return { rgb: [p[0], p[1], p[2]], a: p.length > 3 ? p[3] : 1 };
  };
  // 找最近一层「能确定」的背景:碰到渐变/图片/半透明就放弃(返回 null),不猜
  const bgOf = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const c = parseRgb(cs.backgroundColor);
      if (c) {
        if (c.a >= 0.95) return c.rgb;
        if (c.a > 0.02) return null; // 半透明:下层是什么算不准
      }
      n = n.parentElement;
    }
    return [255, 255, 255];
  };
  let checked = 0;
  document.querySelectorAll('body *').forEach((el) => {
    if (checked > 1500) return;
    const hasText = Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && n.textContent.trim().length > 1
    );
    if (!hasText) return;
    if (isHidden(el)) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.35) return;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return;
    if (isAriaHidden(el)) {
      skipped.ariaHidden++;
      return;
    }
    const fg = parseRgb(cs.color);
    if (!fg || fg.a < 0.95) return;
    const bg = bgOf(el);
    if (!bg) {
      skipped.gradientBg++;
      return;
    }
    checked++;
    const size = parseFloat(cs.fontSize);
    const bold = Number(cs.fontWeight) >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    const cr = ratio(fg.rgb, bg);
    if (cr < need - 0.02) {
      push('contrast', R.contrast, el, {
        ratio: Math.round(cr * 100) / 100,
        need,
        fontSize: Math.round(size),
        color: cs.color
      });
    }
  });

  // 5) 同层兄弟重叠
  /*
   * 表格的结构性元素要放过:colgroup / col / caption 与单元格本来就占同一块
   * 区域(它们是列定义,不是内容),量出来 100% 「重叠」是必然的,不是缺陷。
   */
  const isTableStructure = (el) =>
    ['colgroup', 'col', 'caption'].includes(el.tagName.toLowerCase());
  document.querySelectorAll('body *').forEach((parent) => {
    if (isSvg(parent)) return;
    const kids = Array.from(parent.children).filter((c) => {
      if (isSvg(c) || isHidden(c) || isTableStructure(c)) return false;
      const cs = getComputedStyle(c);
      /*
       * 脱离常规流的三种定位都放过:absolute / fixed,以及 **sticky**。
       *
       * sticky 是最后补上的,原因是踩过一次误报:顶栏 .workspace-topbar 是 sticky,
       * 页面一旦滚动过,它就贴在视口顶部(y=0..56),而它下面那个静态的 main 的
       * getBoundingClientRect().top 已经变成 56 - scrollY < 0 —— 几何上就"重叠"了。
       * 实测未滚动时 topbar 是 0..56、main 从 56 开始,并不重叠。
       * 窄屏页面长、更容易带上滚动位置,所以这条只在 390px 下冒出来。
       * sticky 头部压在内容之上本来就是它的设计意图,不该算缺陷。
       */
      if (['absolute', 'fixed', 'sticky'].includes(cs.position)) return false;
      const r = c.getBoundingClientRect();
      return r.width > 12 && r.height > 12;
    });
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect();
        const b = kids[j].getBoundingClientRect();
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox <= 4 || oy <= 4) continue;
        const frac = (ox * oy) / Math.min(a.width * a.height, b.width * b.height);
        if (frac > 0.35) {
          push('overlap', R.overlap, kids[i], {
            with: kids[j].tagName.toLowerCase() + '.' + String(kids[j].className || '').split(' ')[0],
            frac: Math.round(frac * 100) / 100
          });
        }
      }
    }
  });

  return {
    url: location.pathname,
    theme: de.getAttribute('data-theme'),
    viewport: [window.innerWidth, window.innerHeight],
    docOverflow,
    skipped,
    counts: {
      offscreen: R.offscreen.length,
      clipped: R.clipped.length,
      // 只有「尺寸与间距都不达标」才算不合格;靠间距通过的另计,不计入失败数
      tiny: tinyVerdict.fail,
      tinySpacingOk: tinyVerdict.spacingOk,
      contrast: R.contrast.length,
      overlap: R.overlap.length
    },
    ...R
  };
})()`;

const { chromium } = await import(resolvePlaywright());
let browser;
try {
  browser = await chromium.launch();
} catch {
  const exe = installedChromium();
  if (!exe) throw new Error('没有可用的 chromium —— 先跑 npx playwright install。');
  console.log(`(默认 chromium 不可用,改用已装的:${exe})`);
  browser = await chromium.launch({ executablePath: exe });
}

const context = await browser.newContext({
  viewport: { width, height },
  locale: 'zh-CN'
});
const page = await context.newPage();

if (dark) {
  // 主题存在 zustand 持久化的 ledgerflow-preferences 里,直接改它再加载
  await page.addInitScript(() => {
    try {
      const raw = localStorage.getItem('ledgerflow-preferences');
      const st = raw ? JSON.parse(raw) : { state: {}, version: 0 };
      st.state = Object.assign({}, st.state, { theme: 'dark' });
      localStorage.setItem('ledgerflow-preferences', JSON.stringify(st));
    } catch {
      /* localStorage 不可用时按默认主题跑,不因此中断 */
    }
  });
}

async function login() {
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  const pw = page.locator('input[type="password"]');
  await page
    .waitForFunction(
      () =>
        !!document.querySelector('input[type="password"]') ||
        document.querySelectorAll('nav').length > 0,
      undefined,
      { timeout: 20000 }
    )
    .catch(() => {});

  if (await pw.count()) {
    await page.getByLabel('邮箱').first().fill(EMAIL);
    await pw.fill(PASSWORD);
    // exact 不能省:「先不登录,进入演示模式」的名字里也含「登录」
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await pw.waitFor({ state: 'detached', timeout: 25000 });
    await page.waitForFunction(() => document.querySelectorAll('nav').length > 0, undefined, {
      timeout: 30000
    });
  }

  const state = await page.evaluate(() => ({
    nav: document.querySelectorAll('nav').length,
    onLogin: (document.querySelector('h1')?.innerText || '').includes('登录')
  }));
  if (state.nav === 0 || state.onLogin) {
    throw new Error(
      `登录失败,仍在登录页(nav=${state.nav})—— 后续结果都不可信。` +
        `请检查 AUDIT_EMAIL / AUDIT_PASSWORD 与服务是否正常。`
    );
  }
}

await login();
const appliedTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
console.log(`已登录 ${EMAIL} | ${width}x${height} | 主题 ${appliedTheme}\n`);

const routes = argOf('routes', null) ? argOf('routes').split(',') : ROUTES;
const report = [];
let total = 0;
let failed = 0;

/*
 * 只在**默认状态**下量,会漏掉一大类问题:弹层、抽屉、下拉、向导这些只在交互之后
 * 才存在的东西,从来没被量过。`--scenarios` 就是补这一段。
 *
 * 规矩只有一条:**只打开、不确认**。全部场景都止步于"把东西展示出来",
 * 不去点保存/删除/确认,所以跑完不会改动演示账号的数据;
 * 每条场景之间用一次整页导航回到干净状态(goto 会重载文档,弹层自然消失)。
 */
const SCENARIOS = [
  {
    name: '交易/快速记账抽屉',
    route: '/transactions',
    open: (page) => page.locator('button.transaction-filters-quick-add').click()
  },
  {
    name: '交易/筛选设置',
    route: '/transactions',
    open: (page) => page.getByRole('button', { name: '筛选设置' }).click()
  },
  {
    name: '交易/批量操作',
    route: '/transactions',
    open: (page) => page.getByRole('button', { name: '批量操作' }).click()
  },
  {
    name: '交易/查看洞察',
    route: '/transactions',
    open: (page) => page.getByRole('button', { name: '查看洞察' }).click()
  },
  {
    name: '交易/日期选择器',
    route: '/transactions',
    open: (page) => page.locator('.lf-date-trigger').first().click()
  },
  {
    name: '交易/账号菜单',
    route: '/transactions',
    open: (page) => page.locator('.topbar-account-trigger').click()
  },
  {
    name: '交易/语言菜单',
    route: '/transactions',
    open: (page) => page.locator('.language-switcher-trigger').click()
  },
  {
    name: '还款/负债健康度说明',
    route: '/repayment-management',
    open: (page) => page.locator('.finance-metric-help').first().click()
  },
  {
    name: '订阅/新增订阅表单',
    route: '/subscriptions',
    open: (page) => page.getByRole('button', { name: '新增订阅' }).first().click()
  }
];

/*
 * 量一次。滚动归零的理由见下面的注释 —— 抽成函数是为了路由与场景两条路径共用同一套量法,
 * 两边的数字才有可比性。
 */
async function measure(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  return page.evaluate(SCAN);
}

function lineFor(label, res, extraPrefix = '') {
  const c = res.counts;
  const bad = c.offscreen + c.clipped + c.tiny + c.contrast + c.overlap;
  console.log(
    `${extraPrefix}${label.padEnd(30)} 溢出 ${String(c.offscreen).padStart(2)}  裁切 ${String(c.clipped).padStart(2)}  ` +
      `小目标(不合格)${String(c.tiny).padStart(2)}  对比度 ${String(c.contrast).padStart(2)}  ` +
      `重叠 ${String(c.overlap).padStart(2)}${res.docOverflow ? '  横向滚动条!' : ''}` +
      `${c.tinySpacingOk ? `  [另有 ${c.tinySpacingOk} 处尺寸不足但靠间距通过]` : ''}`
  );
  return bad;
}

const scenarioMode = process.argv.includes('--scenarios');
const onlyFilter = argOf('only', null);

if (scenarioMode) {
  const picked = onlyFilter ? SCENARIOS.filter((s) => s.name.includes(onlyFilter)) : SCENARIOS;
  console.log(`场景模式:共 ${picked.length} 条(只打开、不确认,不改动数据)\n`);
  for (const scenario of picked) {
    try {
      await page.goto(base + scenario.route, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1300);
      await scenario.open(page);
      await page.waitForTimeout(600);
      const res = await measure(page);
      res.scenario = scenario.name;
      report.push(res);
      total += lineFor(scenario.name, res);
    } catch (error) {
      failed++;
      console.log(`${scenario.name.padEnd(30)} 失败: ${error.message.slice(0, 80)}`);
      report.push({ url: scenario.route, scenario: scenario.name, error: error.message });
    }
  }
} else {
  for (const route of routes) {
    try {
      await page.goto(base + route, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1300);
      /*
       * 归零滚动再量。
       *
       * getBoundingClientRect 是相对视口的:页面一旦带着滚动位置,所有 y 都会平移,
       * sticky 头部与内容的相对关系也会变 —— 上一版就是因此在 390px 报了一处
       * 「顶栏与 main 重叠」的假阳性。量之前把滚动位置固定到同一个起点,
       * 不同路由、不同视口之间的数字才有可比性。
       */
      const res = await measure(page);
      report.push(res);
      total += lineFor(route, res);
    } catch (error) {
      failed++;
      console.log(`${route.padEnd(30)} 失败: ${error.message.slice(0, 90)}`);
      report.push({ url: route, error: error.message });
    }
  }
}

/*
 * 跑不动的路由必须单独算一类、并且影响退出码。
 * 否则「22 条路由全部抛错」会打印成「共 0 处发现」、退出码还是 0 —— 看起来一片绿,
 * 实际上一条路由都没量到。这正是这个仓库反复强调的那类失败:
 * 报告好看,而漏掉的页面在报告里看不出来。
 */
if (failed > 0) {
  console.log(
    `\n⚠ ${failed}/${routes.length} 条路由**没能扫到**(上面每条的失败原因),` +
      `这些路由的结论是「未知」,不是「干净」。`
  );
}

const reportPath = path.resolve(ROOT, outFile);
writeFileSync(
  reportPath,
  JSON.stringify(
    {
      base,
      theme: appliedTheme,
      viewport: [width, height],
      scanned: routes.length - failed,
      failed,
      minTarget,
      report
    },
    null,
    2
  )
);
// 打印**绝对**路径:参数写错时(`--out` 被忽略退回默认值)一眼就能看出来写去了哪
console.log(
  `\n共 ${total} 处发现,${routes.length - failed}/${routes.length} 条路由扫到;明细见 ${reportPath}`
);
console.log('提示:小目标/对比度的报告里有一部分是刻意设计,先按文件头的「误报」清单筛一遍再动手。');

await browser.close();
process.exit(total > 0 || failed > 0 ? 1 : 0);
