import type {
  SubscriptionBillingCycle,
  SubscriptionKind
} from '../../../entities/subscription/types';

/**
 * 订阅服务目录。
 *
 * 价格口径统一为「公开渠道可查的常规月付价格」,核对日期见
 * SUBSCRIPTION_CATALOG_VERIFIED_AT。促销价、首月优惠与地区差异不写进
 * amount,而是放在 priceNote 里,用户仍可在表单里改成自己的实际支付价。
 *
 * 数据核对原则:
 * - 优先取官方定价页/官方帮助中心;官方页面无法抓取时用多个公开来源交叉核对;
 * - 每条记录标明地区/套餐与月付/年付口径;
 * - 价格会变化,界面会显示核对日期并提醒以官方结算页为准。
 */

export const SUBSCRIPTION_CATALOG_VERIFIED_AT = '2027-01-01';

export type SubscriptionCategory =
  | 'streaming'
  | 'music'
  | 'cloud'
  | 'productivity'
  | 'ai'
  | 'learning'
  | 'lifestyle';

export interface SubscriptionTemplate {
  id: string;
  name: string;
  provider: string;
  kind: SubscriptionKind;
  amount: number;
  currency: string;
  billingCycle: SubscriptionBillingCycle;
  autoRenew: boolean;
  category: SubscriptionCategory;
  /** 地区/套餐/月付年付口径与常见优惠说明。 */
  priceNote: string;
  verifiedAt: string;
  sourceUrl: string;
}

export const SUBSCRIPTION_CATALOG_CATEGORIES: Array<{
  id: SubscriptionCategory;
  labelKey: string;
  fallback: string;
}> = [
  { id: 'streaming', labelKey: 'subscriptions.form.catalogCategoryStreaming', fallback: '影音' },
  { id: 'music', labelKey: 'subscriptions.form.catalogCategoryMusic', fallback: '音乐' },
  { id: 'cloud', labelKey: 'subscriptions.form.catalogCategoryCloud', fallback: '云存储' },
  {
    id: 'productivity',
    labelKey: 'subscriptions.form.catalogCategoryProductivity',
    fallback: '效率'
  },
  { id: 'ai', labelKey: 'subscriptions.form.catalogCategoryAi', fallback: 'AI' },
  { id: 'learning', labelKey: 'subscriptions.form.catalogCategoryLearning', fallback: '学习' },
  { id: 'lifestyle', labelKey: 'subscriptions.form.catalogCategoryLifestyle', fallback: '生活' }
];

export const SUBSCRIPTION_CATALOG: SubscriptionTemplate[] = [
  // ── 影音流媒体 ────────────────────────────────────────────────
  {
    id: 'tencent-video-vip',
    name: '腾讯视频 VIP',
    provider: '腾讯视频',
    kind: 'membership',
    amount: 25,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '中国大陆连续包月 ¥25；连续包季 ¥68；连续包年 ¥238',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://v.qq.com/'
  },
  {
    id: 'iqiyi-gold-vip',
    name: '爱奇艺 黄金VIP',
    provider: '爱奇艺',
    kind: 'membership',
    amount: 25,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '中国大陆黄金VIP连续包月 ¥25；连续包季 ¥68；连续包年 ¥238',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://vip.iqiyi.com/'
  },
  {
    id: 'youku-vip',
    name: '优酷 VIP',
    provider: '优酷',
    kind: 'membership',
    amount: 25,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '中国大陆连续包月 ¥25；新用户首月/首季常有优惠',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://vip.youku.com/'
  },
  {
    id: 'bilibili-big-member',
    name: '哔哩哔哩 大会员',
    provider: '哔哩哔哩',
    kind: 'membership',
    amount: 15,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '中国大陆连续包月 ¥15；连续包季 ¥45',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://account.bilibili.com/big'
  },
  {
    id: 'netflix-standard',
    name: 'Netflix 标准版',
    provider: 'Netflix',
    kind: 'digital',
    amount: 19.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区标准版（无广告）$19.99/月；含广告版 $8.99/月；Premium $26.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://help.netflix.com/en/node/24926'
  },
  {
    id: 'disney-plus-premium',
    name: 'Disney+ Premium',
    provider: 'Disney+',
    kind: 'digital',
    amount: 21.49,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区 Premium（无广告）$21.49/月；含广告版 $12.49/月（2026-09 调价）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.disneyplus.com/'
  },
  {
    id: 'apple-tv-plus',
    name: 'Apple TV+',
    provider: 'Apple',
    kind: 'digital',
    amount: 14.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区 $14.99/月（2026-08 调价）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.apple.com/apple-tv-plus/'
  },
  {
    id: 'paramount-plus-essential',
    name: 'Paramount+ Essential',
    provider: 'Paramount+',
    kind: 'digital',
    amount: 8.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区 Essential（含广告）$8.99/月；Premium $13.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.paramountplus.com/'
  },
  {
    id: 'hbo-max-ads',
    name: 'HBO Max 含广告版',
    provider: 'HBO Max',
    kind: 'digital',
    amount: 10.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区含广告版官网起价 $10.99/月；无广告 Standard 约 $18.49/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.hbomax.com/'
  },
  {
    id: 'prime-video',
    name: 'Prime Video',
    provider: 'Amazon',
    kind: 'digital',
    amount: 8.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区独立订阅 $8.99/月（含广告）；Amazon Prime 会员 $14.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.primevideo.com/'
  },
  {
    id: 'youtube-premium',
    name: 'YouTube Premium',
    provider: 'YouTube',
    kind: 'digital',
    amount: 15.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'streaming',
    priceNote: '美国区个人版 $15.99/月（2026-04 调价）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.youtube.com/premium'
  },

  // ── 音乐 ──────────────────────────────────────────────────────
  {
    id: 'netease-cloud-music-vip',
    name: '网易云音乐 黑胶VIP',
    provider: '网易云音乐',
    kind: 'digital',
    amount: 15,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'music',
    priceNote: '中国大陆黑胶VIP连续包月 ¥15',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://music.163.com/'
  },
  {
    id: 'qq-music-green-diamond',
    name: 'QQ音乐 豪华绿钻',
    provider: 'QQ音乐',
    kind: 'digital',
    amount: 15,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'music',
    priceNote: '中国大陆安卓/网页端连续包月 ¥15；iOS 渠道约 ¥18',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://y.qq.com/'
  },
  {
    id: 'spotify-premium-individual',
    name: 'Spotify Premium',
    provider: 'Spotify',
    kind: 'digital',
    amount: 12.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'music',
    priceNote: '美国区个人版 $12.99/月；家庭版 $21.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.spotify.com/us/premium/'
  },
  {
    id: 'apple-music-individual',
    name: 'Apple Music 个人',
    provider: 'Apple',
    kind: 'digital',
    amount: 12,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'music',
    priceNote: '中国大陆个人方案 ¥12/月；家庭 ¥20/月；学生 ¥7/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.apple.com/cn/apple-music/'
  },

  // ── 云存储 ────────────────────────────────────────────────────
  {
    id: 'icloud-plus-200gb',
    name: 'iCloud+ 200GB',
    provider: 'Apple',
    kind: 'digital',
    amount: 21,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'cloud',
    priceNote: '中国大陆 200GB ¥21/月；50GB ¥6/月；2TB ¥68/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://support.apple.com/zh-cn/108047'
  },
  {
    id: 'baidu-netdisk-svip',
    name: '百度网盘 超级会员',
    provider: '百度网盘',
    kind: 'digital',
    amount: 30,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'cloud',
    priceNote: '中国大陆连续包月 ¥30；连续包季 ¥88；连续包年 ¥328',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://pan.baidu.com/'
  },
  {
    id: 'dropbox-plus',
    name: 'Dropbox Plus',
    provider: 'Dropbox',
    kind: 'digital',
    amount: 11.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'cloud',
    priceNote: '美国区 Plus 2TB 月付 $11.99/月；年付折合约 $9.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.dropbox.com/plans'
  },

  // ── 效率与设计 ────────────────────────────────────────────────
  {
    id: 'microsoft-365-personal',
    name: 'Microsoft 365 个人版',
    provider: 'Microsoft',
    kind: 'digital',
    amount: 39,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '中国大陆个人版 ¥39/月；年付 ¥398/年',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl:
      'https://www.microsoft.com/zh-cn/microsoft-365/buy/compare-all-microsoft-365-products'
  },
  {
    id: 'microsoft-365-family',
    name: 'Microsoft 365 家庭版',
    provider: 'Microsoft',
    kind: 'digital',
    amount: 50,
    currency: 'CNY',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '中国大陆家庭版（1-6 人）¥50/月；年付 ¥498/年',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl:
      'https://www.microsoft.com/zh-cn/microsoft-365/buy/compare-all-microsoft-365-products'
  },
  {
    id: 'notion-plus',
    name: 'Notion Plus',
    provider: 'Notion',
    kind: 'digital',
    amount: 12,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Plus 按席位月付 $12/月；年付 $10/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.notion.com/pricing'
  },
  {
    id: 'figma-professional',
    name: 'Figma Professional',
    provider: 'Figma',
    kind: 'digital',
    amount: 20,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Professional Full seat 月付 $20/月；年付 $16/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.figma.com/pricing/'
  },
  {
    id: 'canva-pro',
    name: 'Canva Pro',
    provider: 'Canva',
    kind: 'digital',
    amount: 18,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Pro $18/月；年付 $144/年（约 $12/月）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.canva.com/pricing/'
  },
  {
    id: 'adobe-creative-cloud-pro',
    name: 'Adobe Creative Cloud Pro',
    provider: 'Adobe',
    kind: 'digital',
    amount: 69.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Creative Cloud Pro（原 All Apps）$69.99/月（年付承诺、按月扣款）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.adobe.com/creativecloud/plans.html'
  },
  {
    id: 'todoist-pro',
    name: 'Todoist Pro',
    provider: 'Todoist',
    kind: 'digital',
    amount: 7,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Pro 月付 $7/月；年付 $5/月（$60/年）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.todoist.com/pricing'
  },
  {
    id: 'trello-standard',
    name: 'Trello Standard',
    provider: 'Trello',
    kind: 'digital',
    amount: 6,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Standard 月付 $6/用户/月；年付 $5/用户/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://trello.com/pricing'
  },
  {
    id: 'asana-starter',
    name: 'Asana Starter',
    provider: 'Asana',
    kind: 'digital',
    amount: 13.49,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Starter 月付 $13.49/用户/月；年付 $10.99/用户/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://asana.com/pricing'
  },
  {
    id: 'airtable-team',
    name: 'Airtable Team',
    provider: 'Airtable',
    kind: 'digital',
    amount: 24,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Team 月付 $24/席位/月；年付 $20/席位/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.airtable.com/pricing'
  },
  {
    id: 'linear-basic',
    name: 'Linear Basic',
    provider: 'Linear',
    kind: 'digital',
    amount: 12,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Basic 月付 $12/用户/月；年付 $10/用户/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://linear.app/pricing'
  },
  {
    id: 'evernote-advanced',
    name: 'Evernote Advanced',
    provider: 'Evernote',
    kind: 'digital',
    amount: 24.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Advanced 月付 $24.99/月；年付 $249.99/年',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://evernote.com/compare-plans'
  },
  {
    id: 'slack-pro',
    name: 'Slack Pro',
    provider: 'Slack',
    kind: 'digital',
    amount: 8.75,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Pro 月付 $8.75/活跃用户/月；年付 $7.25/活跃用户/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://slack.com/pricing'
  },
  {
    id: 'zoom-pro',
    name: 'Zoom Workplace Pro',
    provider: 'Zoom',
    kind: 'digital',
    amount: 16.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Pro 月付 $16.99/用户/月；年付 $14.16/用户/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://zoom.us/pricing'
  },
  {
    id: '1password-individual',
    name: '1Password Individual',
    provider: '1Password',
    kind: 'digital',
    amount: 4.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'productivity',
    priceNote: '美国区 Individual 月付 $4.99/月；年付折合 $3.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://1password.com/pricing/password-manager'
  },

  // ── AI ────────────────────────────────────────────────────────
  {
    id: 'chatgpt-plus',
    name: 'ChatGPT Plus',
    provider: 'OpenAI',
    kind: 'digital',
    amount: 20,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'ai',
    priceNote: '美国区 Plus $20/月；另有 ChatGPT Go $8/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus'
  },
  {
    id: 'claude-pro',
    name: 'Claude Pro',
    provider: 'Anthropic',
    kind: 'digital',
    amount: 20,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'ai',
    priceNote: '美国区 Pro 月付 $20/月；年付 $200/年（折合 $17/月）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://claude.com/pricing'
  },
  {
    id: 'perplexity-pro',
    name: 'Perplexity Pro',
    provider: 'Perplexity',
    kind: 'digital',
    amount: 20,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'ai',
    priceNote: '美国区 Pro $20/月；年付 $200/年',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.perplexity.ai/hub/pricing'
  },
  {
    id: 'github-copilot-pro',
    name: 'GitHub Copilot Pro',
    provider: 'GitHub',
    kind: 'digital',
    amount: 10,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'ai',
    priceNote: '个人 Pro $10/用户/月；Pro+ $39/月；Max $100/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://github.com/features/copilot/plans'
  },

  // ── 学习与生活 ────────────────────────────────────────────────
  {
    id: 'duolingo-super',
    name: 'Duolingo Super',
    provider: 'Duolingo',
    kind: 'digital',
    amount: 12.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'learning',
    priceNote: '美国区 Super $12.99/月（公开渠道价，年付另有优惠）',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.duolingo.com/'
  },
  {
    id: 'audible-premium-plus',
    name: 'Audible Premium Plus',
    provider: 'Audible',
    kind: 'digital',
    amount: 14.95,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'learning',
    priceNote: '美国区 Premium Plus $14.95/月；Standard $8.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://www.audible.com/'
  },
  {
    id: 'discord-nitro',
    name: 'Discord Nitro',
    provider: 'Discord',
    kind: 'digital',
    amount: 9.99,
    currency: 'USD',
    billingCycle: 'monthly',
    autoRenew: true,
    category: 'lifestyle',
    priceNote: '美国区 Nitro $9.99/月；Nitro Basic $2.99/月',
    verifiedAt: SUBSCRIPTION_CATALOG_VERIFIED_AT,
    sourceUrl: 'https://discord.com/nitro'
  }
];

/**
 * 按关键词与类别筛选目录。关键词匹配名称、提供方与价格说明,
 * 大小写与首尾空格不敏感。
 */
export function filterSubscriptionCatalog(
  templates: SubscriptionTemplate[],
  query: string,
  category: SubscriptionCategory | 'all'
): SubscriptionTemplate[] {
  const keyword = query.trim().toLowerCase();
  return templates.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!keyword) return true;
    return `${item.name} ${item.provider} ${item.priceNote}`.toLowerCase().includes(keyword);
  });
}
