import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTFallback } from '../../../shared/lib/useTFallback';
import type { ExchangeRate } from '../model/types';
import { getCurrencyFlag, getCurrencyName, getCurrencyNameKey } from '../model/types';

interface ExchangeConverterProps {
  rates: ExchangeRate[];
  base: string;
}

const KEYPAD = [
  'C',
  '⌫',
  '÷',
  '×',
  '7',
  '8',
  '9',
  '-',
  '4',
  '5',
  '6',
  '+',
  '1',
  '2',
  '3',
  '.',
  '0',
  '='
] as const;

function normalizeExpression(input: string): string {
  return input.replace(/×/g, '*').replace(/÷/g, '/');
}

function evaluateExpression(input: string): number | null {
  const expression = normalizeExpression(input).trim();
  if (!expression) {
    return null;
  }

  if (!/^[0-9+\-*/().\s]+$/.test(expression)) {
    return null;
  }

  try {
    const result = Function(`"use strict"; return (${expression});`)() as unknown;
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

function prettyNumber(value: number): string {
  const fixed = value.toFixed(10);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

function mapKeyboardKeyToCalculatorKey(key: string): (typeof KEYPAD)[number] | null {
  if (/^\d$/.test(key)) return key as (typeof KEYPAD)[number];
  if (key === '.' || key === '+') return key as (typeof KEYPAD)[number];
  if (key === '-') return '-';
  if (key === '/' || key === '÷') return '÷';
  if (key === '*' || key === 'x' || key === 'X' || key === '×') return '×';
  if (key === 'Enter' || key === '=') return '=';
  if (key === 'Backspace') return '⌫';
  if (key === 'Delete' || key === 'Escape') return 'C';
  return null;
}

export function ExchangeConverter({ rates, base }: ExchangeConverterProps) {
  const tf = useTFallback();
  const [fromCode, setFromCode] = useState(base);
  const [toCode, setToCode] = useState('USD');
  const [expression, setExpression] = useState('1');
  const [error, setError] = useState('');

  const allCurrencies = useMemo(() => {
    const codes = [base, ...rates.map((r) => r.code)];
    return [...new Set(codes)].sort();
  }, [rates, base]);

  const getRate = useCallback(
    (code: string): number => {
      if (code === base) return 1;
      const found = rates.find((r) => r.code === code);
      return found ? found.rate : 0;
    },
    [rates, base]
  );

  const fromRate = getRate(fromCode);
  const toRate = getRate(toCode);

  const numAmount = useMemo(() => {
    const parsed = evaluateExpression(expression);
    return parsed ?? 0;
  }, [expression]);

  const converted = fromRate > 0 && toRate > 0 ? (numAmount / fromRate) * toRate : 0;

  const swap = () => {
    setFromCode(toCode);
    setToCode(fromCode);
  };

  const appendToken = useCallback((token: string) => {
    setError('');
    setExpression((prev) => {
      if (prev === '0' && /^\d$/.test(token)) {
        return token;
      }
      return `${prev}${token}`;
    });
  }, []);

  const applyEqual = useCallback(() => {
    const value = evaluateExpression(expression);
    if (value === null) {
      setError(tf('exchange.converter.invalidExpression', '表达式无效\uFF0C无法计算'));
      return;
    }
    setError('');
    setExpression(prettyNumber(value));
  }, [expression, tf]);

  const applyKey = useCallback(
    (key: (typeof KEYPAD)[number]) => {
      if (key === 'C') {
        setExpression('0');
        setError('');
        return;
      }
      if (key === '⌫') {
        setError('');
        setExpression((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
        return;
      }
      if (key === '=') {
        applyEqual();
        return;
      }
      appendToken(key);
    },
    [appendToken, applyEqual]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        target?.isContentEditable ||
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select'
      ) {
        return;
      }
      // 焦点在按钮或链接上时，Enter 应交给原生激活（例如 Tab 到「5」后按 Enter 输入 5），
      // 不能被全局计算器快捷键抢先当成等号。
      if (
        event.key === 'Enter' &&
        typeof target?.closest === 'function' &&
        target.closest('button, a, [role="button"]')
      ) {
        return;
      }

      const mappedKey = mapKeyboardKeyToCalculatorKey(event.key);
      if (!mappedKey) {
        return;
      }

      event.preventDefault();
      applyKey(mappedKey);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [applyKey]);

  return (
    <section className="panel exchange-converter">
      <h3 style={{ marginTop: 0 }}>{tf('exchange.converter.title', '💱 货币换算')}</h3>

      <div className="exchange-converter-row">
        <div className="exchange-converter-field">
          <label htmlFor="exchange-from-code">{tf('exchange.converter.from', '从')}</label>
          <select
            id="exchange-from-code"
            aria-label={tf('exchange.converter.fromAria', '从货币')}
            value={fromCode}
            onChange={(e) => setFromCode(e.target.value)}
          >
            {allCurrencies.map((code) => (
              <option key={code} value={code}>
                {getCurrencyFlag(code)} {code} -{' '}
                {tf(getCurrencyNameKey(code), getCurrencyName(code))}
              </option>
            ))}
          </select>
        </div>

        <button
          className="exchange-swap-btn"
          type="button"
          onClick={swap}
          title={tf('exchange.converter.swap', '交换货币')}
          aria-label={tf('exchange.converter.swap', '交换货币')}
        >
          ⇄
        </button>

        <div className="exchange-converter-field">
          <label htmlFor="exchange-to-code">{tf('exchange.converter.to', '到')}</label>
          <select
            id="exchange-to-code"
            aria-label={tf('exchange.converter.toAria', '到货币')}
            value={toCode}
            onChange={(e) => setToCode(e.target.value)}
          >
            {allCurrencies.map((code) => (
              <option key={code} value={code}>
                {getCurrencyFlag(code)} {code} -{' '}
                {tf(getCurrencyNameKey(code), getCurrencyName(code))}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="exchange-calculator">
        <label>
          {tf('exchange.converter.amount', '金额')}
          {'\uFF08'}
          {getCurrencyFlag(fromCode)} {fromCode}
          {'\uFF09'}
        </label>
        <div
          className="exchange-calculator-screen mono-inline"
          role="textbox"
          aria-readonly="true"
          aria-label={`${tf('exchange.converter.amount', '金额')}(${fromCode})${tf(
            'exchange.converter.screenSeparator',
            '\uFF0C'
          )}${tf('exchange.converter.screenHint', '可用下方计算器键盘输入')}`}
          aria-live="polite"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? 'exchange-calculator-error' : undefined}
        >
          {expression}
        </div>
        {error ? (
          <p id="exchange-calculator-error" className="exchange-calculator-error" role="alert">
            {error}
          </p>
        ) : null}
        <div
          className="exchange-keypad"
          role="group"
          aria-label={tf('exchange.converter.keypadAria', '计算器键盘')}
        >
          {KEYPAD.map((key) => {
            const isNum = /^\d$/.test(key) || key === '.';
            const isOperator = ['÷', '×', '-', '+', '='].includes(key);
            const isDanger = key === 'C' || key === '⌫';
            const isZero = key === '0';

            return (
              <button
                key={key}
                type="button"
                className={`exchange-key ${isNum ? 'exchange-key-num' : ''} ${isOperator ? 'exchange-key-op' : ''} ${isDanger ? 'exchange-key-danger' : ''} ${isZero ? 'exchange-key-zero' : ''} ${key === '=' ? 'exchange-key-equal primary' : ''}`.trim()}
                onClick={() => applyKey(key)}
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="exchange-converter-result mono-inline"
        aria-label={tf('exchange.converter.resultAria', '换算结果')}
      >
        {converted === 0 ? '—' : converted.toFixed(converted < 1 ? 6 : 4)}
      </div>

      {fromRate > 0 && toRate > 0 && (
        <p className="exchange-converter-hint">
          1 {getCurrencyFlag(fromCode)} {fromCode} = {((1 / fromRate) * toRate).toFixed(6)}{' '}
          {getCurrencyFlag(toCode)} {toCode}
        </p>
      )}
    </section>
  );
}
