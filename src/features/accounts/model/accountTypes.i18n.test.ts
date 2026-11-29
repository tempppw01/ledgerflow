import { describe, expect, it } from 'vitest';
import enTranslation from '../../../i18n/locales/en/translation.json';
import zhTranslation from '../../../i18n/locales/zh/translation.json';
import { ACCOUNT_TYPE_LABELS, GENERAL_ACCOUNT_TYPES, type AccountType } from './accountTypes';

/**
 * 账户类型的文案覆盖。
 *
 * 为什么要单独钉:界面取标签走的是
 * `tf('categoriesAccounts.accountType.' + type, getAccountTypeLabel(type))`,
 * 而 **`ACCOUNT_TYPE_LABELS` 本身就是中文** —— 中文界面下即便键不存在也只看得到中文,
 * 完全看不出缺口;只有切到英文才会露出中文。
 *
 * 而且「两种语言都缺同一个键」这种情况,既有的 translationParity(只比对两种语言的
 * 键集合)也照样通过。2026-11-29:ewallet 就正好缺这两个键,英文界面里「电子钱包」
 * 账户显示的是兜底中文。
 */

const LOCALES: Array<[string, unknown]> = [
  ['zh', zhTranslation],
  ['en', enTranslation]
];

const ALL_TYPES = Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[];

function readKey(tree: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, part) => {
    if (!node || typeof node !== 'object') return undefined;
    return (node as Record<string, unknown>)[part];
  }, tree);
}

/** 收集「该有却没有」的键,一次报全(一次只报一个会把修的人拖成好几轮)。 */
function missingKeys(
  types: AccountType[],
  resolve: (tree: unknown, type: AccountType) => unknown
): string[] {
  const missing: string[] = [];
  for (const [locale, tree] of LOCALES) {
    for (const type of types) {
      const value = resolve(tree, type);
      if (typeof value !== 'string' || !value.trim()) missing.push(`${locale}:${type}`);
    }
  }
  return missing;
}

describe('账户类型的 i18n 覆盖', () => {
  it('每一种账户类型在两种语言里都有标签', () => {
    expect(
      missingKeys(ALL_TYPES, (tree, type) =>
        readKey(tree, `categoriesAccounts.accountType.${type}`)
      )
    ).toEqual([]);
  });

  it('可创建的账户类型在两种语言里都有下拉选项文案', () => {
    expect(
      missingKeys(GENERAL_ACCOUNT_TYPES, (tree, type) =>
        readKey(tree, `categoriesAccounts.accountTypeOption.${type}`)
      )
    ).toEqual([]);
  });

  it('可创建的账户类型都是域类型,而且包含电子钱包', () => {
    // 清单里冒出一个域里不存在的类型,界面上会渲染成没有图标、没有标签的账户
    expect(GENERAL_ACCOUNT_TYPES.filter((type) => !ALL_TYPES.includes(type))).toEqual([]);
    // 具体回归项:下拉里曾经漏了 ewallet(用户看得见这类账户却没法新建)
    expect(GENERAL_ACCOUNT_TYPES).toContain('ewallet');
  });
});
