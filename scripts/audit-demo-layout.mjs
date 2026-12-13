// PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/audit-demo-layout.mjs
import { pathToFileURL } from 'node:url';
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright'
);
const base = process.env.AUDIT_BASE || 'http://127.0.0.1:4173';
const routes = [
  '',
  'transactions',
  'transactions?quickAdd=1',
  'transactions/new',
  'categories-accounts',
  'balance-changes',
  'recycle-bin',
  'subscriptions',
  'settings',
  'about',
  'assistant',
  'exchange',
  'finance',
  'investments',
  'financial-analysis',
  'salary-tools',
  'repayment-management',
  'smart-budget',
  'global-memory',
  'help'
];
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
async function audit(width) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    hasTouch: width < 768,
    locale: process.env.AUDIT_LANG || 'zh-CN',
    reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(10000);
  let count = 0;
  page.on('pageerror', (e) => console.error(width, e.message));
  const check = async (name) => {
    await page.waitForTimeout(300);
    const issues = await page.evaluate(() => {
      const found = [];
      for (const el of document.querySelectorAll(
        'main, .workspace, .chat-investment-mode-content, textarea.chat-input-textarea, [role=dialog],.quick-add-drawer'
      )) {
        if (
          el.getClientRects().length &&
          (!el.clientHeight ||
            el.getBoundingClientRect().left < -1 ||
            el.getBoundingClientRect().right > innerWidth + 1 ||
            el.scrollWidth > el.clientWidth + 2 ||
            el.getBoundingClientRect().top >= innerHeight)
        )
          found.push([el.className, el.clientHeight, el.scrollWidth - el.clientWidth]);
      }
      for (const el of document.querySelectorAll(
        'button,label,summary,legend,[role=tab],.field>span, label span, button span,.investment-chat-floating-title strong'
      )) {
        if (!el.getClientRects().length || !el.checkVisibility() || el.closest('[inert]')) continue;
        for (const node of el.childNodes) {
          if (node.nodeType !== 3 || !node.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const lines = [...range.getClientRects()].filter((r) => r.width > 1);
          if (
            lines.length > 1 &&
            lines.at(-1).top - lines[0].top > 6 &&
            node.textContent.trim().length < 36
          )
            found.push([el.className, node.textContent.trim()]);
        }
      }
      return [...new Set(found.map((row) => row.join(':')))].slice(0, 14);
    });
    count++;
    if (issues.length) console.log(width, name, issues.join(' | '));
    if (process.env.AUDIT_SHOTS)
      await page.screenshot({ path: `/tmp/lf-${width}-${name.replaceAll('/', '_')}.png` });
  };
  for (const route of routes) {
    await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded' });
    const demo = page.locator('.demo-mode-notice');
    const enter = page.getByRole('button', { name: /进入演示模式|Enter demo/i });
    await demo.or(enter).first().waitFor();
    if (!(await demo.isVisible()))
      await enter.click({ timeout: 1500 }).catch(async (error) => {
        if (!(await demo.isVisible())) throw error;
      });
    await demo.waitFor();
    if (route === 'transactions' || route === '') {
      const more = demo.locator('.demo-mode-notice-toggle');
      if (await more.isVisible()) await more.click();
      await demo.getByRole('button', { name: /载入示例账本|Load sample/i }).click();
    }
    if (route === 'about')
      await page
        .locator('.about-release-list,.about-releases-error')
        .first()
        .waitFor({ timeout: 12000 })
        .catch(() => {});
    await check(route || 'home');
    if (route === 'transactions') {
      const columns = page.locator('.tx-column-toggle');
      if (await columns.isVisible()) {
        await columns.click();
        await check('columns');
      }
      await page.locator('.transaction-filter-popover button[aria-haspopup]').first().click();
      await check('filter-dialog');
      await page.keyboard.press('Escape');
      const row = page
        .locator('tr.transaction-row-clickable:visible,.transaction-mobile-heading:visible')
        .first();
      await row.click();
      await check('transaction-detail');
      await page.keyboard.press('Escape');
    }
    if (route === 'exchange') {
      await page.locator('.exchange-mini-toggle').click();
      await page
        .locator('.exchange-mini table')
        .waitFor({ timeout: 6000 })
        .catch(() => console.warn(width, 'No live rates'));
      await check('exchange-mini');
      await page.keyboard.press('Escape');
    }
    if (route === 'investments') {
      await page.locator('.us-extended summary').click();
      await check('extended');
      await page.locator('.us-extended input').uncheck();
      await check('extended-off');
      await page.locator('.us-extended input').check();
      await page.locator('.investment-quick-actions summary').click();
      await check('investment-actions');
      await page.locator('.investment-chat-floating-launcher').click();
      await check('investment-chat');
      await page.locator('.investment-chat-floating-close').click();
    }
    const tabs = page.locator(
      'main [role=tab]:visible,main .investments-console-tabs button:visible,main .chat-mode-switch button:visible'
    );
    const labels = await tabs.allTextContents();
    if (route === 'assistant') labels.push('AI 投资助手', 'AI 信贷管家');
    for (const name of new Set(labels.map((x) => x.trim()).filter(Boolean))) {
      const tab =
        route === 'assistant'
          ? page.locator('main').getByText(name, { exact: true }).first()
          : tabs.filter({ hasText: name }).first();
      if (
        (await tab.isVisible()) &&
        (await tab.isEnabled()) &&
        (await tab.getAttribute('aria-selected')) !== 'true'
      ) {
        await tab.click();
        await check(`${route}-${name.slice(0, 18)}`);
      }
    }
  }
  console.log(width, 'checked', count);
}
try {
  await Promise.all([320, 390, 768, 1440].map(audit));
} finally {
  await browser.close();
}
