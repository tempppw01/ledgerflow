import { afterEach, describe, expect, it, vi } from 'vitest';
import { preferredScrollBehavior, prefersReducedMotion } from './motion';

const originalMatchMedia = window.matchMedia;

function mockMatchMedia(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce') ? matches : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  if (originalMatchMedia) {
    window.matchMedia = originalMatchMedia;
  } else {
    delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
  }
  vi.restoreAllMocks();
});

describe('motion preferences', () => {
  it('系统未要求减少动效时使用平滑滚动', () => {
    mockMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(preferredScrollBehavior()).toBe('smooth');
  });

  it('系统开启「减弱动态效果」时使用瞬时滚动', () => {
    mockMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(preferredScrollBehavior()).toBe('instant');
  });

  it('测试环境缺少 matchMedia 时安全降级为不减少动效', () => {
    delete (window as { matchMedia?: typeof window.matchMedia }).matchMedia;
    expect(prefersReducedMotion()).toBe(false);
    expect(preferredScrollBehavior()).toBe('smooth');
  });

  it('matchMedia 抛错时不让页面崩溃', () => {
    window.matchMedia = vi.fn(() => {
      throw new Error('unsupported');
    }) as unknown as typeof window.matchMedia;
    expect(prefersReducedMotion()).toBe(false);
    expect(preferredScrollBehavior()).toBe('smooth');
  });
});
