import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AssetLiabilitySimulationPanel } from './AssetLiabilitySimulationPanel';
import { formatCalendarAmount } from '../model/assetLiabilitySimulationFormat';
import { describeSimulationEvent } from '../model/assetLiabilitySimulationFormat';

describe('formatCalendarAmount', () => {
  it('uses compact k/w units while keeping the daily surplus sign visible', () => {
    expect(formatCalendarAmount(0)).toBe('0');
    expect(formatCalendarAmount(860)).toBe('+860');
    expect(formatCalendarAmount(-1250)).toBe('−1.25k');
    expect(formatCalendarAmount(42547.67)).toBe('+4.25w');
  });
});

describe('describeSimulationEvent', () => {
  // 用 key 回显代替真实文案:断言「取的是哪个 key」,与语言无关。
  const echo = (key: string) => key.replace('dashboard.ui.simulation.event.', '');

  it('每种事件都取到自己的 i18n key', () => {
    expect(describeSimulationEvent({ kind: 'plannedIncome' }, echo)).toBe('plannedIncome');
    expect(describeSimulationEvent({ kind: 'plannedExpense' }, echo)).toBe('plannedExpense');
    expect(describeSimulationEvent({ kind: 'subscription' }, echo)).toBe('subscription');
    expect(describeSimulationEvent({ kind: 'debtReminder' }, echo)).toBe('debtReminder');
    expect(describeSimulationEvent({ kind: 'plannedRepayment' }, echo)).toBe('plannedRepayment');
    expect(describeSimulationEvent({ kind: 'monthlyRepayment' }, echo)).toBe('monthlyRepayment');
    expect(describeSimulationEvent({ kind: 'forecastIncome' }, echo)).toBe('forecastIncome');
    expect(describeSimulationEvent({ kind: 'forecastExpense' }, echo)).toBe('forecastExpense');
  });

  it('带名称的事件把名称拼在后面,没有名称就只留标签', () => {
    expect(describeSimulationEvent({ kind: 'subscription', name: '中国移动 5G' }, echo)).toBe(
      'subscription · 中国移动 5G'
    );
    expect(describeSimulationEvent({ kind: 'plannedIncome', name: '' }, echo)).toBe(
      'plannedIncome'
    );
  });
});

/*
 * 「错误要关联到出错的字段」。
 *
 * 预测账单表单原来只有底部一句 role="alert":读屏用户逐字段 Tab 过去听不到提示。
 * 这里钉的是**接线** —— 金额错时标金额框、日期错时标日期框,而且**不要挂错**。
 */
describe('AssetLiabilitySimulationPanel 的错误关联到字段', () => {
  const renderPanel = () => {
    const { container } = render(
      <AssetLiabilitySimulationPanel
        rows={[]}
        initialAssets={1000}
        initialLiabilities={0}
        horizonMonths={1}
        onHorizonChange={() => undefined}
        forecastBills={[]}
        onAddForecastBill={() => 'forecast-bill-test'}
        onUpdateForecastBill={() => undefined}
        onRemoveForecastBill={() => undefined}
      />
    );
    expect(container.querySelector('.dashboard-forecast-form')).toBeNull();
    fireEvent.click(container.querySelector('.dashboard-forecast-open')!);
    return {
      container,
      form: container.querySelector('form.dashboard-forecast-form') as HTMLFormElement,
      amount: container.querySelector('.dashboard-forecast-input.is-amount') as HTMLInputElement,
      date: container.querySelector('.dashboard-forecast-input.is-date') as HTMLInputElement
    };
  };

  it('取消清空草稿，提交成功后收起', () => {
    const { container, form, amount } = renderPanel();
    fireEvent.change(amount, { target: { value: '100' } });
    fireEvent.keyDown(form, { key: 'Escape' });
    expect(form).not.toBeInTheDocument();
    fireEvent.click(container.querySelector('.dashboard-forecast-open')!);
    const next = container.querySelector('.is-amount')!;
    expect(next).toHaveValue(null);
    fireEvent.change(next, { target: { value: '20' } });
    fireEvent.submit(container.querySelector('form')!);
    expect(container.querySelector('form')).toBeNull();
  });

  it('金额非法时标金额框,日期框不动', () => {
    const { container, form, amount, date } = renderPanel();

    fireEvent.change(amount, { target: { value: '0' } });
    fireEvent.submit(form);

    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(amount).toHaveAttribute('aria-describedby', 'forecast-bill-error');
    expect(date).not.toHaveAttribute('aria-invalid');
    expect(container.querySelector('#forecast-bill-error')).toBeTruthy();
  });

  it('金额合法但日期非法时改标日期框', () => {
    const { form, amount, date } = renderPanel();

    fireEvent.change(amount, { target: { value: '100' } });
    fireEvent.change(date, { target: { value: '' } });
    fireEvent.submit(form);

    expect(date).toHaveAttribute('aria-invalid', 'true');
    expect(date).toHaveAttribute('aria-describedby', 'forecast-bill-error');
    // 上一步是金额错,这一步换了字段 —— 金额框不能还留着 aria-invalid
    expect(amount).not.toHaveAttribute('aria-invalid');
  });
});

describe('AssetLiabilitySimulationPanel 的日历模式切换', () => {
  it('用命名分组与 aria-pressed 表达当前显示方式', () => {
    const { container } = render(
      <AssetLiabilitySimulationPanel
        rows={[]}
        initialAssets={1000}
        initialLiabilities={0}
        horizonMonths={1}
        onHorizonChange={() => undefined}
        forecastBills={[]}
        onAddForecastBill={() => 'forecast-bill-test'}
        onUpdateForecastBill={() => undefined}
        onRemoveForecastBill={() => undefined}
      />
    );

    const group = container.querySelector('.dashboard-calendar-modes') as HTMLElement;
    expect(group).toHaveAttribute('role', 'group');
    const buttons = Array.from(group.querySelectorAll('button'));
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(buttons[1]);

    expect(buttons[0]).toHaveAttribute('aria-pressed', 'false');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveClass('is-active');
  });

  it('日历日期格以列表项暴露日期、金额与事件的完整可访问名称', () => {
    const { container } = render(
      <AssetLiabilitySimulationPanel
        rows={[
          {
            key: '2026-04-01',
            date: '2026-04-01',
            label: '4月1日',
            weekday: '周三',
            assets: 1000,
            liabilities: 0,
            netWorth: 1000,
            delta: 0,
            assetDelta: 0,
            liabilityDelta: 0,
            events: [],
            forecastDelta: 0,
            forecastBillIds: []
          }
        ]}
        initialAssets={1000}
        initialLiabilities={0}
        horizonMonths={1}
        onHorizonChange={() => undefined}
        forecastBills={[]}
        onAddForecastBill={() => 'forecast-bill-test'}
        onUpdateForecastBill={() => undefined}
        onRemoveForecastBill={() => undefined}
      />
    );

    const calendar = container.querySelector('.dashboard-asset-liability-calendar') as HTMLElement;
    expect(calendar).toHaveAttribute('role', 'group');
    const grid = container.querySelector('.dashboard-calendar-grid') as HTMLElement;
    expect(grid).toHaveAttribute('role', 'list');
    const days = Array.from(container.querySelectorAll('.dashboard-calendar-day'));
    expect(days).toHaveLength(1);
    expect(days[0]).toHaveAttribute('role', 'listitem');
    expect(days[0]).toHaveAttribute('aria-label');
    const placeholders = Array.from(container.querySelectorAll('.dashboard-calendar-empty'));
    expect(placeholders.length).toBeGreaterThan(0);
    expect(placeholders.every((node) => node.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('期限标签通过 id 关联模拟内容面板,切换后标签选中态与面板名称同步', () => {
    const onHorizonChange = vi.fn();
    const baseProps = {
      rows: [],
      initialAssets: 1000,
      initialLiabilities: 0,
      onHorizonChange,
      forecastBills: [],
      onAddForecastBill: () => 'forecast-bill-test',
      onUpdateForecastBill: () => undefined,
      onRemoveForecastBill: () => undefined
    };
    const { container, rerender } = render(
      <AssetLiabilitySimulationPanel {...baseProps} horizonMonths={1} />
    );

    const tablist = container.querySelector('.dashboard-simulation-pills') as HTMLElement;
    expect(tablist).toHaveAttribute('role', 'tablist');
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
    expect(tabs).toHaveLength(4);
    expect(tabs[0]).toHaveAttribute('id', 'dashboard-simulation-horizon-tab-1');
    expect(tabs[0]).toHaveAttribute('aria-controls', 'dashboard-simulation-horizon-panel');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'false');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');

    const panel = container.querySelector('#dashboard-simulation-horizon-panel') as HTMLElement;
    expect(panel).toHaveAttribute('role', 'tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', 'dashboard-simulation-horizon-tab-1');
    expect(panel).toHaveAttribute('tabindex', '0');
    expect(panel.querySelector('.dashboard-simulation-insights')).toBeTruthy();
    expect(panel.querySelector('.dashboard-asset-liability-layout')).toBeTruthy();
    expect(panel.querySelector('.dashboard-forecast-bills')).toBeTruthy();
    expect(panel.contains(container.querySelector('.dashboard-asset-liability-calendar'))).toBe(
      true
    );

    fireEvent.click(tabs[1]);
    expect(onHorizonChange).toHaveBeenCalledWith(3);

    rerender(<AssetLiabilitySimulationPanel {...baseProps} horizonMonths={3} />);

    expect(tabs[0]).toHaveAttribute('aria-selected', 'false');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAttribute('tabindex', '0');
    expect(panel).toHaveAttribute('aria-labelledby', 'dashboard-simulation-horizon-tab-3');
  });
});
