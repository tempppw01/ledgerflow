/**
 * 动效可访问性工具(Apple HIG Motion › Make motion optional)。
 *
 * 系统开启「减弱动态效果」时:
 * - 程序化滚动改为瞬时跳转(用 'instant' 而不是 'auto' —— 后者会沿用 CSS 的
 *   scroll-behavior: smooth,仍然会播一段滚动动画);
 * - 数字滚动 / 图表入场等 JS 动画直接落到终态,不再逐帧插值。
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** 程序化滚动应使用的 behavior:减少动效时瞬时落位,否则平滑滚动。 */
export function preferredScrollBehavior(): 'smooth' | 'instant' {
  return prefersReducedMotion() ? 'instant' : 'smooth';
}
