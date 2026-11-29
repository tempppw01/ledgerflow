/** 账户类型枚举与预设模板 */
import {
  ALIPAY_LOGO_URL,
  CREDIT_CARDS_ICON_URL,
  LANDMARK_ICON_URL,
  WALLET_CARDS_ICON_URL,
  WECHAT_LOGO_URL
} from '../../../shared/config/brandAssets';

/** 账户类型 */
export type AccountType =
  | 'cash'
  | 'debit'
  | 'savings'
  | 'credit'
  | 'virtual'
  | 'ewallet'
  | 'liability'
  | 'receivable';

/**
 * 账户图标种类 —— 由 `features/accounts/ui/accountIcons.tsx` 渲染成线性 SVG。
 * 定义放在 model 层:ui 只依赖 model,model 不反向依赖 ui。
 *
 * 这里刻意不复用 emoji:emoji 由操作系统字体渲染(彩色、各平台不一),
 * 和全站单色线性图标的语言不一致;而且 `debit` 与 `credit` 原本都用 💳,
 * 两种账户类型看起来完全一样。
 */
export type AccountIconKind =
  | 'cash'
  | 'debit'
  | 'bank'
  | 'credit'
  | 'virtual'
  | 'ewallet'
  | 'liability'
  | 'receivable'
  | 'wallet';

/** 各账户类型对应的图标种类 */
export const ACCOUNT_TYPE_ICON_KIND: Record<AccountType, AccountIconKind> = {
  cash: 'cash',
  debit: 'debit',
  savings: 'bank',
  credit: 'credit',
  virtual: 'virtual',
  ewallet: 'ewallet',
  liability: 'liability',
  receivable: 'receivable'
};

/** 账户类型中文标签 */
export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: '现金',
  debit: '借记卡',
  savings: '储蓄卡',
  credit: '信用卡',
  virtual: '虚拟账户',
  ewallet: '电子钱包',
  liability: '负债',
  receivable: '应收'
};

/**
 * 「资金账户」列表里显示并可管理的类型,同时也是「新增账户」下拉里能选的类型。
 *
 * 两件事共用同一份清单是刻意的:**能被管理的类型必须能被创建**。
 * 它们曾经各写一份 —— 下拉里漏了 ewallet,于是「电子钱包」这类账户
 * 在列表里看得见、却没法从界面新建(2026-11-29 修)。
 *
 * 不含 credit / liability / receivable —— 2026-02 的重构把它们有意移到了还款页统一管理。
 *
 * **ewallet 必须在这里**:它是后来(2026-11-22)才补进域类型的(电子钱包),
 * 而当时的过滤条件写在那之前,于是支付宝、微信钱包这类账户在「账户与分类」里
 * 完全不显示 —— 实测一个账本 300 笔交易里有 240 笔挂在这种账户上,
 * 用户却看不到、也没法改名或删除它们。
 */
export const GENERAL_ACCOUNT_TYPES: AccountType[] = [
  'cash',
  'debit',
  'savings',
  'virtual',
  'ewallet'
];

/** 预设账户模板 */
export interface AccountPreset {
  /** 预设名称 */
  name: string;
  /** 账户类型 */
  type: AccountType;
  /** 品牌图标地址;没有时按 type 用 AccountIcon 渲染线性图标 */
  iconUrl?: string;
}

/** 内置预设列表 */
export const ACCOUNT_PRESETS: AccountPreset[] = [
  { name: '现金', type: 'cash' },
  { name: '支付宝', type: 'virtual', iconUrl: ALIPAY_LOGO_URL },
  { name: '微信钱包', type: 'virtual', iconUrl: WECHAT_LOGO_URL },
  { name: '工商银行', type: 'debit', iconUrl: LANDMARK_ICON_URL },
  { name: '招商银行', type: 'debit', iconUrl: LANDMARK_ICON_URL },
  { name: '建设银行', type: 'debit', iconUrl: LANDMARK_ICON_URL },
  { name: '农业银行', type: 'debit', iconUrl: LANDMARK_ICON_URL },
  { name: '交通银行', type: 'debit', iconUrl: LANDMARK_ICON_URL },
  { name: '储蓄账户', type: 'savings', iconUrl: WALLET_CARDS_ICON_URL },
  { name: '信用卡', type: 'credit', iconUrl: CREDIT_CARDS_ICON_URL },
  { name: '花呗', type: 'credit', iconUrl: CREDIT_CARDS_ICON_URL },
  { name: '京东白条', type: 'credit', iconUrl: CREDIT_CARDS_ICON_URL },
  { name: '借款', type: 'liability' },
  { name: '应收款', type: 'receivable' }
];

/** 获取账户类型标签 */
export function getAccountTypeLabel(type?: AccountType): string {
  return type ? ACCOUNT_TYPE_LABELS[type] : '未分类';
}

export function isAlipayAccountName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return normalized.includes('支付宝') || normalized.includes('alipay');
}

export function isWechatAccountName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return (
    normalized.includes('微信') || normalized.includes('wechat') || normalized.includes('weixin')
  );
}

export function getAccountDisplayIconUrl(name: string, type?: AccountType): string | undefined {
  const normalized = name.trim().toLowerCase();

  if (isAlipayAccountName(name)) return ALIPAY_LOGO_URL;
  if (isWechatAccountName(name)) return WECHAT_LOGO_URL;
  if (normalized.includes('花呗') || normalized.includes('白条') || type === 'credit') {
    return CREDIT_CARDS_ICON_URL;
  }
  if (type === 'debit' || type === 'savings') {
    return type === 'savings' ? WALLET_CARDS_ICON_URL : LANDMARK_ICON_URL;
  }

  return undefined;
}

/**
 * 根据账户名称 + 类型推断展示图标。
 *
 * 返回的是**图标种类标识**,由 `AccountIcon` 组件渲染成线性 SVG。
 * 以前这里返回 emoji(💵 🧾 👛 📄 📥),两个问题:
 *   1. emoji 由操作系统字体渲染,彩色且各平台不一,和全站单色线性图标不是一套语言;
 *   2. `debit` 与 `credit` 原本都映射到 💳,两种账户类型看起来完全一样。
 */
export function getAccountDisplayIconKind(
  name: string,
  type?: AccountType
): AccountIconKind {
  const normalized = name.trim().toLowerCase();

  if (isAlipayAccountName(name)) {
    return 'virtual';
  }
  if (isWechatAccountName(name)) {
    return 'ewallet';
  }
  if (normalized.includes('云闪付')) {
    return 'ewallet';
  }
  if (normalized.includes('现金')) {
    return 'cash';
  }
  if (normalized.includes('花呗') || normalized.includes('白条')) {
    return 'credit';
  }

  return type ? ACCOUNT_TYPE_ICON_KIND[type] : 'wallet';
}
