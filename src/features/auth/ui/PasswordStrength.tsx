import { useMemo } from 'react';
import { zxcvbn, zxcvbnOptions } from '@zxcvbn-ts/core';
import { adjacencyGraphs, dictionary } from '@zxcvbn-ts/language-common';
import { useTFallback } from '../../../shared/lib/useTFallback';

zxcvbnOptions.setOptions({ dictionary, graphs: adjacencyGraphs });

export default function PasswordStrength({ value }: { value: string }) {
  const tf = useTFallback();
  const level = useMemo(() => {
    if (!value) return 0;
    if (value.length < 10) return 1;
    return Math.max(1, zxcvbn(value).score);
  }, [value]);
  const labels = [
    '',
    tf('auth.weak', '弱'),
    tf('auth.fair', '一般'),
    tf('auth.good', '较强'),
    tf('auth.strong', '强')
  ];
  return (
    <div className="auth-strength" data-level={level}>
      {level > 0 && (
        <>
          <span>
            {tf('auth.strength', '密码强度')}：{labels[level]}
          </span>
          {[1, 2, 3, 4].map((n) => (
            <i key={n} aria-hidden="true" className={level >= n ? 'filled' : undefined} />
          ))}
          {value.length < 10 && <span>{tf('auth.passwordPlaceholder', '至少 10 个字符')}</span>}
        </>
      )}
    </div>
  );
}
