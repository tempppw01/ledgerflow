import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import enTranslation from '../../../i18n/locales/en/translation.json';
import zhTranslation from '../../../i18n/locales/zh/translation.json';

/*
 * 区间文案里的「几个月」。
 *
 * 实测缺口:英文在 1 个月档位上写成了 **「over the next 1 months」** ——
 * 句子把 `count` 直接塞了进去,而单数形式只在档位按钮那条分支里(horizonMonthsOne)。
 * 中文没这个毛病(「未来 1 个月」),所以它是**只在英文界面出现**的缺陷。
 *
 * 修法:把同一份标签(horizonLabel)复用给副标题、图表标题与日历的无障碍名。
 * 这条用例分两层钉住:资源里不许再出现「{{count}} months」,组件必须喂进对应单复数的那份标签。
 */

const tCalls = vi.hoisted(() => [] as Array<{ key: string; params?: Record<string, unknown> }>);

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      tCalls.push({ key, params });
      // 回显 key:断言「取的是哪一个 key、喂了什么参数」,与具体文案无关。
      return params && typeof params.count === 'number' ? `${key}:${params.count}` : key;
    },
    i18n: { resolvedLanguage: 'en' }
  })
}));

import { AssetLiabilitySimulationPanel } from './AssetLiabilitySimulationPanel';

const SIMULATION = 'dashboard.ui.simulation';
const HORIZON_KEYS = ['subtitle', 'chartAria', 'chartTitle', 'calendarAria'] as const;

function readValue(tree: unknown, key: string): string {
  const value = key.split('.').reduce<unknown>((node, part) => {
    if (!node || typeof node !== 'object') return undefined;
    return (node as Record<string, unknown>)[part];
  }, tree);
  return typeof value === 'string' ? value : '';
}

function renderPanel(horizonMonths: 1 | 3) {
  tCalls.length = 0;
  render(
    <AssetLiabilitySimulationPanel
      rows={[]}
      initialAssets={1000}
      initialLiabilities={0}
      horizonMonths={horizonMonths}
      onHorizonChange={() => undefined}
      forecastBills={[]}
      onAddForecastBill={() => 'forecast-bill-test'}
      onUpdateForecastBill={() => undefined}
      onRemoveForecastBill={() => undefined}
    />
  );
  return tCalls;
}

describe('资产负债预测的区间文案', () => {
  it('英文里不会出现「1 months」:模板交给 horizon 标签,不再自己拼 count', () => {
    for (const key of HORIZON_KEYS) {
      const template = readValue(enTranslation, `${SIMULATION}.${key}`);
      expect(template, `${key} 应包含 {{horizon}}`).toContain('{{horizon}}');
      expect(template, `${key} 不应再自己拼 count`).not.toContain('{{count}}');
      // 用单数标签渲染一遍:真实的英文句子不该出现「1 months」
      expect(template.replace('{{horizon}}', '1 month')).not.toMatch(/\b1 months\b/);
      expect(template.replace('{{horizon}}', '1 month')).toContain('1 month');
    }
    // 中文侧同样走 horizon 占位符(否则英文修好了、中文还在拼 count)
    for (const key of HORIZON_KEYS) {
      expect(readValue(zhTranslation, `${SIMULATION}.${key}`)).toContain('{{horizon}}');
    }
  });

  it('两种语言都给了单数标签(horizonMonthsOne)', () => {
    expect(readValue(enTranslation, `${SIMULATION}.horizonMonthsOne`)).toBe('1 month');
    expect(readValue(zhTranslation, `${SIMULATION}.horizonMonthsOne`)).toBe('1 个月');
  });

  it('1 个月档位喂的是单数标签,3 个月档位喂的是复数标签', () => {
    const single = renderPanel(1);
    for (const key of HORIZON_KEYS) {
      const call = single.find((item) => item.key === `${SIMULATION}.${key}`);
      expect(call?.params, `${key} 应收到 horizon 参数`).toEqual({
        horizon: `${SIMULATION}.horizonMonthsOne`
      });
    }

    const plural = renderPanel(3);
    for (const key of HORIZON_KEYS) {
      const call = plural.find((item) => item.key === `${SIMULATION}.${key}`);
      expect(call?.params, `${key} 应收到 horizon 参数`).toEqual({
        horizon: `${SIMULATION}.horizonMonths:3`
      });
    }
  });
});
