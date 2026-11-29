import { describe, expect, it } from 'vitest';
import zh from '../../../i18n/locales/zh/translation.json';
import {
  BALANCE_CHANGE_TYPE_KEYS,
  BALANCE_CHANGE_TYPE_LABELS,
  BALANCE_CHANGE_TYPES,
  UNKNOWN_BALANCE_CHANGE_LABEL
} from './balanceChangeLabels';

/**
 * 余额变动类型的文案只有一份来源。
 *
 * 页面走 i18n(`balanceChanges.typeLabels.*`),助手走这里的中文表 ——
 * 两套必须逐字一致,否则同一个变动会在页面上叫「手动调整」、在助手嘴里叫别的。
 */
describe('balanceChangeLabels', () => {
  const zhLabels = zh.balanceChanges.typeLabels as Record<string, string>;

  it('每个类型都有 i18n key 与中文文案', () => {
    BALANCE_CHANGE_TYPES.forEach((type) => {
      expect(BALANCE_CHANGE_TYPE_KEYS[type]).toBeTruthy();
      expect(BALANCE_CHANGE_TYPE_LABELS[type]).toBeTruthy();
      expect(zhLabels[BALANCE_CHANGE_TYPE_KEYS[type]]).toBe(BALANCE_CHANGE_TYPE_LABELS[type]);
    });
  });

  it('覆盖所有类型,不多不少', () => {
    expect(Object.keys(BALANCE_CHANGE_TYPE_KEYS).sort()).toEqual([...BALANCE_CHANGE_TYPES].sort());
    expect(Object.keys(BALANCE_CHANGE_TYPE_LABELS).sort()).toEqual(
      [...BALANCE_CHANGE_TYPES].sort()
    );
  });

  it('兜底文案与 i18n 的 unknown 一致', () => {
    expect(UNKNOWN_BALANCE_CHANGE_LABEL).toBe(zhLabels.unknown);
  });
});
