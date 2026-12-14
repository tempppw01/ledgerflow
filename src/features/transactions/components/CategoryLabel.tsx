import {
  BusFront,
  GraduationCap,
  HeartPulse,
  House,
  ReceiptText,
  Shirt,
  ShoppingBag,
  Ticket,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  Gift,
  TrendingUp,
  BriefcaseBusiness,
  Plane,
  Users,
  ShieldCheck,
  Landmark,
  CreditCard,
  RotateCcw,
  Ellipsis
} from 'lucide-react';

const categoryIcons = [
  [/旅行|旅游|travel/i, Plane],
  [/人情|往来/i, Users],
  [/保险|insurance/i, ShieldCheck],
  [/税费|tax/i, Landmark],
  [/还款|repayment/i, CreditCard],
  [/退款|返现|refund/i, RotateCcw],
  [/^其他$|^other$/i, Ellipsis],
  [/餐|饮|食品|外卖|food|dining/i, Utensils],
  [/交通|出行|打车|transport/i, BusFront],
  [/水电|燃气|utilities/i, Zap],
  [/居|房|租|rent|home/i, House],
  [/衣|穿搭|服饰|clothing/i, Shirt],
  [/购物|日用|shop/i, ShoppingBag],
  [/医|健康|health/i, HeartPulse],
  [/娱乐|休闲|电影|entertain/i, Ticket],
  [/通讯|网络|通信|internet/i, Wifi],
  [/教育|学习|education/i, GraduationCap],
  [/奖金|红包|礼|gift|bonus/i, Gift],
  [/投资|理财|收益|invest/i, TrendingUp],
  [/兼职|副业|freelance/i, BriefcaseBusiness],
  [/工资|薪|收入|salary|income/i, Wallet]
] as const;

export function CategoryLabel({ name }: { name: string }) {
  const Icon = categoryIcons.find(([pattern]) => pattern.test(name))?.[1] ?? ReceiptText;
  return (
    <span className="tx-category">
      <Icon size={16} aria-hidden="true" />
      <span>{name}</span>
    </span>
  );
}
