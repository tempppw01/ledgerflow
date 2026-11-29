import { describe, expect, it } from 'vitest';
import enTranslation from './en/translation.json';
import zhTranslation from './zh/translation.json';

/*
 * 「数量 + 名词」的英文单复数。
 *
 * 为什么值得一条测试:这类缺陷**只在英文界面、且只在某个具体数量下**才出现 ——
 * 实测 1 个月档位就把副标题写成了「the next 1 months」,而中文完全没有这个问题,
 * 平时点来点去也未必撞上。所以这里不是抽查某几句文案,而是把规则钉死:
 *
 *   凡是读起来是复数的 `{{count}}` 文案,必须有一个同名的 `...One` 兄弟键。
 *
 * 本仓库的单复数一律写成显式成对 key(`onePlan` / `manyPlans`、`horizonMonths` /
 * `horizonMonthsOne`),**不用** i18next 的 `_one`/`_other` 后缀 ——
 * 因为 zh / en 的 key 集合必须完全一致(见 scripts/check-i18n-keys.mjs 里那段注释)。
 *
 * 判定「读起来是复数」用的是几条保守的英文特征,宁可漏报也不误报;
 * 少数有意为之的写法进 ALLOW_LIST,并在下面写清楚理由。
 */

/** 少数不适用(或已有别的单数出口)的键,逐条写理由 —— 列表本身也会被核对,不会烂掉。 */
const ALLOW_LIST: Record<string, string> = {
  'dashboard.ui.cashflow.manyPlans':
    '单数走同级但不同名的 onePlan,不是 ...One 这种命名(见 DashboardCashflowAgenda 的 agenda.length === 1 分支)',
  'dashboard.ui.simulation.monthsOverview': '只在区间 > 1 个月时使用;1 个月时组件改用 oneMonth',
  'recycleBin.accountDeleteBlocked':
    '文案自带「transaction(s)」这种兼容写法,作者有意为之;改它要动中文句式',
  'recycleBin.restoreUncategorized': '同上,「transaction(s)」+ their 的写法是有意保留的'
};

function flatten(tree: unknown, prefix = '', out: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(tree as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else if (value && typeof value === 'object') flatten(value, path, out);
  }
  return out;
}

const en = flatten(enTranslation);
const zh = flatten(zhTranslation);

/** 占位符后面紧跟着的那个词。 */
function wordAfterCount(value: string): string {
  const match = /\{\{count\}\}\s*([A-Za-z][A-Za-z'-]*)/.exec(value);
  return match ? match[1] : '';
}

/**
 * 读起来是复数的三条特征:
 *   1. 占位符后面紧跟一个以 s 结尾的词(months / items / records…);
 *   2. 句子里有 are / were / need / have 这类只跟复数主语的动词;
 *   3. 出现 them / their / these 这类复数代词。
 * 「status / plus / is」这类不以 s 表示复数的词列在 NOT_PLURAL 里排除。
 */
const NOT_PLURAL = new Set(['status', 'plus', 'is', 'was', 'has', 'this', 'its']);
const PLURAL_VERB = /\b(are|were|need|have|fall|remain)\b/;
const PLURAL_PRONOUN = /\b(them|their|these)\b/;

function looksPlural(value: string): boolean {
  const word = wordAfterCount(value);
  if (word && /s$/.test(word) && !NOT_PLURAL.has(word)) return true;
  return PLURAL_VERB.test(value) || PLURAL_PRONOUN.test(value);
}

const countKeys = Object.keys(en).filter(
  (key) => en[key].includes('{{count}}') && !key.endsWith('One')
);

describe('英文资源里的「数量 + 名词」', () => {
  it('读起来是复数的 count 文案都有单数兄弟键(或在白名单里并写明理由)', () => {
    const missing = countKeys
      .filter((key) => looksPlural(en[key]))
      .filter((key) => !(key in ALLOW_LIST))
      .filter((key) => !(`${key}One` in en))
      .map((key) => `${key} → “${en[key]}”`);

    expect(missing).toEqual([]);
  });

  it('每个单数键在两种语言里都在,而且英文侧真的是单数写法', () => {
    const problems: string[] = [];
    for (const key of countKeys) {
      const singular = `${key}One`;
      if (!(singular in en)) continue;
      if (!(singular in zh)) problems.push(`${singular} 缺中文`);
      const word = wordAfterCount(en[singular]);
      // 单数键里不该再紧跟一个复数名词(那说明只是把复数的句子抄了一份)
      if (word && /s$/.test(word) && !NOT_PLURAL.has(word)) {
        problems.push(`${singular} 仍是复数写法:“${en[singular]}”`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('白名单没有腐烂:条目必须仍然命中规则', () => {
    const stale = Object.keys(ALLOW_LIST).filter(
      (key) => !(key in en) || !countKeys.includes(key) || !looksPlural(en[key])
    );
    expect(stale).toEqual([]);
  });
});
