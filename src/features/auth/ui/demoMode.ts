import { createContext, useContext } from 'react';
import type { AuthUser } from '../../../shared/api/authClient';

/**
 * 演示模式的状态与常量(这里**只放非组件导出**)。
 *
 * 为什么不和 Provider 放在同一个文件:`react-refresh/only-export-components`
 * 要求「导出组件的文件只导出组件」—— 常量与 hook 混在里面会让热更新整页刷新。
 * 所以状态与常量在这里,Provider 在 `DemoModeProvider.tsx`。
 *
 * 演示模式是什么:未登录也能把应用用起来,但**一次都不碰数据库**。
 * 保证它的四层(结构:不挂同步层;入口:不给数据库页;同步层:自己认演示态;
 * 账号:不请求账号服务)写在 `docs/verified-invariants.md` 的「演示模式」那一节。
 */

/** 演示态的账本身份。草稿按 ledgerUserId 分键,所以演示态必须与真实账号分得非常干净。 */
export const DEMO_LEDGER_USER_ID = 'demo-local';

/**
 * 「这台浏览器想用真账号」的标记。
 *
 * 自动进演示只对**第一次来的人**发生:用户点过「登录」(退出演示)之后,下次打开就直接给登录卡 ——
 * 否则每次访问都要先看一遍演示再点一次登录。没有这个标记时,自动进演示与「退出演示」会互相打架
 * (退出 → 未登录 → 又自动进演示)。
 */
export const PREFER_LOGIN_STORAGE_KEY = 'ledgerflow-prefer-login';

/**
 * 演示态的「用户」。字段留给 useAuth() 的现有调用方(草稿按 ledgerUserId 分键、
 * 账号菜单显示名字),界面在演示态会用 demo.* 的文案覆盖掉名字,不会显示这个空壳。
 */
export const DEMO_USER: AuthUser = {
  id: DEMO_LEDGER_USER_ID,
  ledgerUserId: DEMO_LEDGER_USER_ID,
  email: '',
  displayName: '演示模式',
  status: 'demo',
  createdAt: null,
  lastLoginAt: null
};

export interface DemoModeContextValue {
  isDemo: boolean;
  setNoticeHost: (host: HTMLDivElement | null) => void;
  /** 用户主动进演示(登录卡 / 初始化页上的按钮)。 */
  enterDemo: () => void;
  /** 「未登录且这台实例已经有账号」时自动进演示;用户表达过要用真账号就不进。 */
  autoEnterDemo: () => void;
  /** 退出演示,回到登录流程。 */
  exitDemo: () => void;
}

export const DemoModeContext = createContext<DemoModeContextValue | null>(null);

export function useDemoMode(): DemoModeContextValue {
  const value = useContext(DemoModeContext);
  if (!value) throw new Error('useDemoMode must be used inside DemoModeProvider.');
  return value;
}

export function prefersLogin(): boolean {
  try {
    return window.localStorage.getItem(PREFER_LOGIN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberLoginPreference(): void {
  try {
    window.localStorage.setItem(PREFER_LOGIN_STORAGE_KEY, '1');
  } catch {
    // 存不进去也不是错误:最多是下次访问又自动进一次演示。
  }
}
