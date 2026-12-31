/**
 * 分类学习:从用户的一次「改分类」里学一个规则,之后同类交易自动归到那个分类。
 *
 * 三个概念:
 *   · token  —— 从备注/订单号里抽出来的**商户名**(去掉数字、标点、分店后缀),规则按它匹配;
 *   · rule   —— token + 交易类型 → 分类,带命中次数、优先级、排除词与启停开关;
 *   · event  —— 一次修正的记录(从哪个分类改到哪个分类、动了哪些 token),用于撤销与展示。
 *
 * 排序刻意是确定性的:优先级 > 关键词具体度(越长越具体) > 命中次数 > 最近应用 > id。
 * 先看具体度再看次数,是为了避免泛词(如「超市」)因为改得多就压过更具体的「永辉超市」。
 * 这个模块不读写数据库、不依赖浏览器 API,导入器、设置页试算与测试共用同一套实现。
 */

import type { TransactionItem, TransactionType } from '../../entities/transaction/types';
import { roundMoney } from './money';
import { isTransactionRefundLike } from './transactionMetrics';

export interface CategoryLearningRule {
  id: string;
  token: string;
  type: TransactionType;
  categoryId: string;
  hitCount: number;
  createdAt: string;
  lastAppliedAt: string;
  /** 停用后保留规则但不参与匹配(默认启用,兼容旧数据)。 */
  enabled?: boolean;
  /** 显式优先级 0–9,越大越先;缺省按 0 处理。 */
  priority?: number;
  /** 出现任意一个排除词时,整条规则不命中。 */
  excludeTokens?: string[];
  /** 手动创建或从改分类学习而来;旧数据缺省按 learned 处理。 */
  source?: 'learned' | 'manual';
  /** 通过导入确认或历史回填实际应用过的次数(不影响手动学习次数)。 */
  appliedCount?: number;
  /** 可选金额条件(按绝对值,元):交易金额在该闭区间内才命中。 */
  minAmount?: number;
  maxAmount?: number;
}

export interface CategoryLearningEvent {
  id: string;
  createdAt: string;
  type: TransactionType;
  fromCategoryId: string;
  toCategoryId: string;
  tokens: string[];
  ruleIds: string[];
}

export interface CategoryLearningInput {
  type: TransactionType;
  note: string;
  merchantOrderNo?: string;
  orderNo?: string;
  /** 可选交易金额(绝对值,元);规则设置了金额条件而这里没给时视为不命中。 */
  amount?: number;
}

export interface CategoryLearningSuggestion {
  categoryId: string;
  confidence: number;
  token: string;
  ruleId: string;
  priority: number;
  specificity: number;
  matchedToken: string;
  appliedCount: number;
  minAmount?: number;
  maxAmount?: number;
}

export interface CategoryLearningRuleUpsert {
  id?: string;
  token: string;
  type: TransactionType;
  categoryId: string;
  priority?: number;
  excludeTokens?: string[];
  enabled?: boolean;
  minAmount?: number;
  maxAmount?: number;
}

interface CategoryRuleDecision {
  ruleId: string;
  rule: CategoryLearningRule;
  status: 'matched' | 'excluded' | 'disabled';
  matchedToken: string;
  excludedBy?: string[];
  rank?: number;
}

interface CategoryRuleEvaluation {
  suggestion: CategoryLearningSuggestion | null;
  decisions: CategoryRuleDecision[];
}

interface CategoryRuleBackfillChange {
  transactionId: string;
  note: string;
  date: string;
  type: TransactionType;
  fromCategoryId: string;
  toCategoryId: string;
  ruleId: string;
  ruleToken: string;
}

interface CategoryRuleBackfillPlan {
  changes: CategoryRuleBackfillChange[];
  scannedCount: number;
  skippedRefundCount: number;
  skippedMissingCategoryCount: number;
}

interface LearningContext {
  tokens: string[];
  text: string;
  compactText: string;
}

/** 括号里的通常是分店名/门店地址,不是商户本体,匹配时要丢掉。 */
const BRANCH_PATTERN = /[（(][^）)]*[）)]/g;
/** 订单号、卡号这类纯数字串对分类没有信息量。 */
const DIGITS_PATTERN = /\d+/g;
/** 拆分符:账单里常见的是中点、空格、竖线、斜杠。 */
const SEPARATOR_PATTERN = /[\s·|/\\,，、;；:：-]+/g;
const FULLWIDTH_PATTERN = /[\uFF01-\uFF5E]/g;
const VALID_TYPES = new Set<TransactionType>(['expense', 'income', 'budget', 'repayment']);
const MAX_PRIORITY = 9;

function normalizeText(raw: unknown): string {
  return String(raw ?? '')
    .replace(BRANCH_PATTERN, ' ')
    .replace(DIGITS_PATTERN, ' ')
    .replace(FULLWIDTH_PATTERN, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase()
    .replace(SEPARATOR_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 归一化一个关键词 / 排除词。
 *
 * 与 `buildLearningTokens` 用同一套清洗规则,但保留词内空格,并允许关键词由多个词组成。
 * 清洗后不足 2 个有效字符(例如纯数字、单字)视为无效,返回空串。
 */
function normalizeCategoryLearningToken(raw: unknown): string {
  const normalized = normalizeText(raw);
  if (!normalized) return '';
  const compactLength = normalized.replace(/\s+/g, '').length;
  return compactLength >= 2 ? normalized : '';
}

function buildLearningContext(
  input: Pick<CategoryLearningInput, 'note' | 'merchantOrderNo' | 'orderNo'>
): LearningContext {
  const raw = [input.note, input.merchantOrderNo, input.orderNo]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join(' ');
  const text = normalizeText(raw);
  const tokens = text ? [...new Set(text.split(' ').filter((token) => token.length >= 2))] : [];
  return { tokens, text, compactText: text.replace(/\s+/g, '') };
}

/**
 * 把一段商户文本切成若干 token(已归一化)。
 *
 * 归一化做四件事:全角转半角、去掉括号里的分店名、去掉数字、去掉标点。
 * 全部做完再拆词 —— 这样「稻家乐社区厨房(寮步坑口店)」与「稻家乐社区厨房」能匹配上。
 */
export function buildLearningTokens(
  input: Pick<CategoryLearningInput, 'note' | 'merchantOrderNo' | 'orderNo'>
): string[] {
  return buildLearningContext(input).tokens;
}

function normalizeExcludeTokens(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    const token = normalizeCategoryLearningToken(item);
    if (token) unique.add(token);
  }
  return [...unique];
}

function normalizePriority(raw: unknown): number {
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(MAX_PRIORITY, Math.trunc(numeric)));
}

function parseAmountBound(raw: unknown): { valid: boolean; value?: number } {
  if (raw === undefined || raw === null) return { valid: true };
  if (typeof raw === 'string' && raw.trim() === '') return { valid: true };
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) return { valid: false };
  return { valid: true, value: roundMoney(numeric) };
}

function normalizeAmountBounds(
  rawMin: unknown,
  rawMax: unknown
): { minAmount?: number; maxAmount?: number } {
  const min = parseAmountBound(rawMin);
  const max = parseAmountBound(rawMax);
  if (!min.valid || !max.valid) return {};
  if (min.value !== undefined && max.value !== undefined && min.value > max.value) return {};
  return { minAmount: min.value, maxAmount: max.value };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeRuleTimestamp(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return new Date(0).toISOString();
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : new Date(0).toISOString();
}

/**
 * 归一化从本地持久化 / 备份 / SQL 同步拿到的规则列表。
 *
 * 过滤掉缺字段、非法类型和无法匹配的空关键词;把关键词、优先级、排除词、时间戳与
 * 计数修正到引擎期望的形状。重复 id 或同类型同关键词只保留排序更靠前的一条,
 * 防止一条坏规则让规则面板排序或批量回填空指针崩溃。输出顺序与规则优先级一致。
 */
export function normalizeCategoryLearningRules(raw: unknown): CategoryLearningRule[] {
  if (!Array.isArray(raw)) return [];
  const candidates: CategoryLearningRule[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const token = normalizeCategoryLearningToken(item.token);
    const categoryId = typeof item.categoryId === 'string' ? item.categoryId.trim() : '';
    const type = item.type as TransactionType;
    if (!id || !token || !categoryId || !VALID_TYPES.has(type)) continue;

    const createdAt = normalizeRuleTimestamp(item.createdAt);
    const lastAppliedAt = normalizeRuleTimestamp(item.lastAppliedAt);
    const normalizedRule: CategoryLearningRule = {
      id,
      token,
      type,
      categoryId,
      hitCount: Math.max(0, Math.floor(Number(item.hitCount) || 0)),
      createdAt,
      lastAppliedAt,
      enabled: item.enabled !== false,
      priority: normalizePriority(item.priority),
      excludeTokens: normalizeExcludeTokens(item.excludeTokens),
      source: item.source === 'manual' ? 'manual' : 'learned',
      appliedCount: Math.max(0, Math.floor(Number(item.appliedCount) || 0))
    };
    const bounds = normalizeAmountBounds(item.minAmount, item.maxAmount);
    if (bounds.minAmount !== undefined) normalizedRule.minAmount = bounds.minAmount;
    if (bounds.maxAmount !== undefined) normalizedRule.maxAmount = bounds.maxAmount;
    candidates.push(normalizedRule);
  }

  candidates.sort(compareCategoryLearningRules);
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const normalized: CategoryLearningRule[] = [];
  for (const rule of candidates) {
    const key = `${rule.type}::${rule.token}`;
    if (seenIds.has(rule.id) || seenKeys.has(key)) continue;
    seenIds.add(rule.id);
    seenKeys.add(key);
    normalized.push(rule);
  }
  return normalized;
}

/**
 * 归一化分类学习事件(撤销记录)。
 *
 * 保留最近 200 条(与 store 写入上限一致),过滤无效条目/重复 id,并清洗时间、
 * 令牌与规则 id;undoLatestCategoryLearning 依赖的 ruleIds 不会包含非字符串。
 */
export function normalizeCategoryLearningEvents(raw: unknown): CategoryLearningEvent[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalized: CategoryLearningEvent[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const type = item.type as TransactionType;
    const fromCategoryId =
      typeof item.fromCategoryId === 'string' ? item.fromCategoryId.trim() : '';
    const toCategoryId = typeof item.toCategoryId === 'string' ? item.toCategoryId.trim() : '';
    if (!id || !toCategoryId || !VALID_TYPES.has(type) || seen.has(id)) continue;

    const tokens = Array.isArray(item.tokens)
      ? [
          ...new Set(
            item.tokens
              .filter((token): token is string => typeof token === 'string')
              .map((token) => token.trim())
              .filter(Boolean)
          )
        ]
      : [];
    const ruleIds = Array.isArray(item.ruleIds)
      ? [
          ...new Set(
            item.ruleIds
              .filter((ruleId): ruleId is string => typeof ruleId === 'string')
              .map((ruleId) => ruleId.trim())
              .filter(Boolean)
          )
        ]
      : [];
    seen.add(id);
    normalized.push({
      id,
      createdAt: normalizeRuleTimestamp(item.createdAt),
      type,
      fromCategoryId,
      toCategoryId,
      tokens,
      ruleIds
    });
  }

  return normalized.slice(0, 200);
}

function timeValue(value: string | undefined): number {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? time : 0;
}

function ruleSpecificity(rule: Pick<CategoryLearningRule, 'token'>): number {
  return normalizeCategoryLearningToken(rule.token).replace(/\s+/g, '').length;
}

/**
 * 规则排序:优先级 > 具体度 > 命中次数 > 最近应用 > id。
 * 导出给界面复用,保证列表顺序与真正匹配顺序一致。
 */
export function compareCategoryLearningRules(
  a: CategoryLearningRule,
  b: CategoryLearningRule
): number {
  const priorityDiff = normalizePriority(b.priority) - normalizePriority(a.priority);
  if (priorityDiff !== 0) return priorityDiff;

  const specificityDiff = ruleSpecificity(b) - ruleSpecificity(a);
  if (specificityDiff !== 0) return specificityDiff;

  const hitDiff = (Number(b.hitCount) || 0) - (Number(a.hitCount) || 0);
  if (hitDiff !== 0) return hitDiff;

  const timeDiff = timeValue(b.lastAppliedAt) - timeValue(a.lastAppliedAt);
  if (timeDiff !== 0) return timeDiff;

  return String(a.id).localeCompare(String(b.id));
}

function matchRuleToken(ruleToken: string, context: LearningContext): string | null {
  if (!ruleToken || context.tokens.length === 0) return null;
  for (const token of context.tokens) {
    if (token === ruleToken || token.includes(ruleToken)) {
      return token;
    }
  }
  const compactRule = ruleToken.replace(/\s+/g, '');
  if (!compactRule) return null;
  const direct = context.tokens.find((token) => token.replace(/\s+/g, '').includes(compactRule));
  if (direct) return direct;
  if (context.compactText.includes(compactRule)) return ruleToken;
  return null;
}

/**
 * 试算:返回命中建议以及每条相关规则的判定(命中/排除/停用),供界面解释结果。
 * 只包含同交易类型且关键词确实出现在文本里的规则,未命中的规则不占位置。
 */
export function explainCategoryRules(
  input: CategoryLearningInput,
  rules: CategoryLearningRule[]
): CategoryRuleEvaluation {
  const context = buildLearningContext(input);
  const safeRules = Array.isArray(rules) ? rules : [];
  const decisions: CategoryRuleDecision[] = [];
  const matched: Array<{ rule: CategoryLearningRule; matchedToken: string }> = [];
  const amount =
    typeof input.amount === 'number' && Number.isFinite(input.amount)
      ? Math.abs(input.amount)
      : null;

  if (context.tokens.length > 0) {
    for (const rule of safeRules) {
      if (
        !rule ||
        !VALID_TYPES.has(rule.type) ||
        rule.type !== input.type ||
        typeof rule.categoryId !== 'string' ||
        !rule.categoryId
      ) {
        continue;
      }
      const ruleToken = normalizeCategoryLearningToken(rule.token);
      if (!ruleToken) continue;
      const matchedToken = matchRuleToken(ruleToken, context);
      if (!matchedToken) continue;

      const minAmount =
        typeof rule.minAmount === 'number' && Number.isFinite(rule.minAmount) && rule.minAmount >= 0
          ? rule.minAmount
          : undefined;
      const maxAmount =
        typeof rule.maxAmount === 'number' && Number.isFinite(rule.maxAmount) && rule.maxAmount >= 0
          ? rule.maxAmount
          : undefined;
      if (minAmount !== undefined || maxAmount !== undefined) {
        if (amount === null) continue;
        if (minAmount !== undefined && amount < minAmount) continue;
        if (maxAmount !== undefined && amount > maxAmount) continue;
      }

      if (rule.enabled === false) {
        decisions.push({ ruleId: rule.id, rule, status: 'disabled', matchedToken });
        continue;
      }

      const excludedBy = normalizeExcludeTokens(rule.excludeTokens).filter(
        (excludeToken) => matchRuleToken(excludeToken, context) !== null
      );
      if (excludedBy.length > 0) {
        decisions.push({
          ruleId: rule.id,
          rule,
          status: 'excluded',
          matchedToken,
          excludedBy
        });
        continue;
      }

      matched.push({ rule, matchedToken });
    }
  }

  matched.sort((a, b) => compareCategoryLearningRules(a.rule, b.rule));

  let suggestion: CategoryLearningSuggestion | null = null;
  matched.forEach((entry, index) => {
    const { rule, matchedToken } = entry;
    decisions.push({
      ruleId: rule.id,
      rule,
      status: 'matched',
      matchedToken,
      rank: index + 1
    });
    if (index === 0) {
      const hitCount = Math.max(0, Number(rule.hitCount) || 0);
      const appliedCount = Math.max(0, Number(rule.appliedCount) || 0);
      // 置信度:学习命中 + 实际应用都会提高,上限 0.95(留一点余地给用户改回去)
      const evidence = hitCount + Math.min(appliedCount, 9);
      const confidence = Math.min(0.95, 0.5 + Math.min(evidence, 9) * 0.05);
      const minAmount =
        typeof rule.minAmount === 'number' && Number.isFinite(rule.minAmount) && rule.minAmount >= 0
          ? rule.minAmount
          : undefined;
      const maxAmount =
        typeof rule.maxAmount === 'number' && Number.isFinite(rule.maxAmount) && rule.maxAmount >= 0
          ? rule.maxAmount
          : undefined;
      suggestion = {
        categoryId: rule.categoryId,
        confidence,
        token: rule.token,
        ruleId: rule.id,
        priority: normalizePriority(rule.priority),
        specificity: ruleSpecificity(rule),
        matchedToken,
        appliedCount,
        ...(minAmount !== undefined ? { minAmount } : {}),
        ...(maxAmount !== undefined ? { maxAmount } : {})
      };
    }
  });

  const statusOrder: Record<CategoryRuleDecision['status'], number> = {
    matched: 0,
    excluded: 1,
    disabled: 2
  };
  decisions.sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) ||
      String(a.ruleId).localeCompare(String(b.ruleId))
  );

  return { suggestion, decisions };
}

/**
 * 按已有规则给出建议。
 *
 * 命中规则 = 规则 token 出现在这段文本的归一化结果里。多条命中时先比优先级,
 * 再比关键词具体度、命中次数与最近更新时间。返回值保留旧字段(token/categoryId/confidence),
 * 另带 ruleId、priority、specificity 与 matchedToken 供调用方解释。
 */
export function suggestCategoryFromRules(
  input: CategoryLearningInput,
  rules: CategoryLearningRule[]
): CategoryLearningSuggestion | null {
  return explainCategoryRules(input, rules).suggestion;
}

/**
 * 按当前规则检查现有交易,生成「预览后再应用」的批量重分类计划。
 *
 *   · 不改金额/余额/日期,只建议 categoryId;
 *   · 跳过退款/冲正行(它们跟随原交易的分类,拆开改会让一笔退款与原交易不同分类);
 *   · 目标分类已不存在时跳过并计数,避免把交易指向已删除分类;
 *   · 纯函数,不读写 store;调用方确认后再用批量更新写入。
 */
export function planCategoryRuleBackfill(
  transactions: TransactionItem[],
  rules: CategoryLearningRule[],
  validCategoryIds?: ReadonlySet<string>
): CategoryRuleBackfillPlan {
  const rows = Array.isArray(transactions) ? transactions : [];
  const changes: CategoryRuleBackfillChange[] = [];
  let skippedRefundCount = 0;
  let skippedMissingCategoryCount = 0;

  for (const tx of rows) {
    if (!tx || !tx.id) continue;
    if (isTransactionRefundLike(tx) || Boolean(tx.refundOfTransactionId)) {
      skippedRefundCount += 1;
      continue;
    }
    const suggestion = suggestCategoryFromRules(
      {
        type: tx.type,
        note: tx.note || '',
        merchantOrderNo: tx.merchantOrderNo,
        orderNo: tx.orderNo,
        amount: tx.amount
      },
      rules
    );
    if (!suggestion || suggestion.categoryId === tx.categoryId) continue;
    if (validCategoryIds && !validCategoryIds.has(suggestion.categoryId)) {
      skippedMissingCategoryCount += 1;
      continue;
    }
    changes.push({
      transactionId: tx.id,
      note: tx.note || '',
      date: tx.date,
      type: tx.type,
      fromCategoryId: tx.categoryId || '',
      toCategoryId: suggestion.categoryId,
      ruleId: suggestion.ruleId,
      ruleToken: suggestion.token
    });
  }

  return {
    changes,
    scannedCount: rows.length,
    skippedRefundCount,
    skippedMissingCategoryCount
  };
}

let ruleIdSeed = 0;
function nextId(prefix: string): string {
  ruleIdSeed += 1;
  return `${prefix}-${Date.now().toString(36)}-${ruleIdSeed}`;
}

function cloneRules(rules: CategoryLearningRule[]): CategoryLearningRule[] {
  return rules.map((rule) => ({
    ...rule,
    excludeTokens: Array.isArray(rule.excludeTokens) ? [...rule.excludeTokens] : rule.excludeTokens
  }));
}

/**
 * 记录一次分类修正:把每个 token 落成规则(同 token 同类则加次数,分类变了则重置),
 * 并生成一条事件(含动过的规则 id)供撤销与展示。
 *
 * 已有的优先级、排除词、启停状态原样保留;改动不会反向修改传入的 rules 对象。
 */
export function applyCategoryCorrection(
  rules: CategoryLearningRule[],
  input: CategoryLearningInput & { fromCategoryId: string; toCategoryId: string },
  now: string = new Date().toISOString()
): { rules: CategoryLearningRule[]; event: CategoryLearningEvent } {
  const tokens = buildLearningTokens(input);
  const existing = Array.isArray(rules) ? cloneRules(rules) : [];
  const ruleIds: string[] = [];
  const byKey = new Map(existing.map((rule, index) => [`${rule.type}::${rule.token}`, index]));

  for (const token of tokens) {
    const key = `${input.type}::${token}`;
    const at = byKey.get(key);
    if (at === undefined) {
      const rule: CategoryLearningRule = {
        id: nextId('rule'),
        token,
        type: input.type,
        categoryId: input.toCategoryId,
        hitCount: 1,
        createdAt: now,
        lastAppliedAt: now,
        source: 'learned',
        appliedCount: 0
      };
      existing.push(rule);
      byKey.set(key, existing.length - 1);
      ruleIds.push(rule.id);
      continue;
    }

    const rule = existing[at];
    /*
     * 先记住**旧分类**再赋值 —— 顺手写的第一版是「先赋值、再比较」,那个条件恒为真,
     * 「改分类时次数重置」就成了死代码(记账越改越"自信",实际是错的)。
     */
    const previousCategoryId = rule.categoryId;
    const sameCategory = previousCategoryId === input.toCategoryId;
    rule.categoryId = input.toCategoryId;
    rule.hitCount = sameCategory ? (rule.hitCount ?? 0) + 1 : 1;
    rule.lastAppliedAt = now;
    rule.source = 'learned';
    ruleIds.push(rule.id);
  }

  return {
    rules: existing,
    event: {
      id: nextId('event'),
      createdAt: now,
      type: input.type,
      fromCategoryId: input.fromCategoryId,
      toCategoryId: input.toCategoryId,
      tokens,
      ruleIds
    }
  };
}

/**
 * 新建或更新一条手动/学习规则。
 *
 *   · token 经同一套归一化清洗,无效(不足 2 个有效字符)或缺少目标分类时返回 null;
 *   · 没有 id 且同类型同关键词已存在时更新那一条,不产生重复规则;
 *   · 指定 id 但不存在、或改动后与另一条规则撞键时返回 null;
 *   · 目标分类变化时,旧的命中次数不再算数(重置为 1,手动规则保持 0)。
 */
export function upsertCategoryLearningRule(
  rules: CategoryLearningRule[],
  input: CategoryLearningRuleUpsert,
  now: string = new Date().toISOString()
): { rules: CategoryLearningRule[]; id: string } | null {
  const token = normalizeCategoryLearningToken(input.token);
  if (!token || !VALID_TYPES.has(input.type) || !String(input.categoryId || '').trim()) {
    return null;
  }

  const existing = Array.isArray(rules) ? cloneRules(rules) : [];
  const categoryId = String(input.categoryId).trim();
  const priority = normalizePriority(input.priority);
  const excludeTokens = normalizeExcludeTokens(input.excludeTokens);
  const enabled = input.enabled !== false;
  const parsedMin = parseAmountBound(input.minAmount);
  const parsedMax = parseAmountBound(input.maxAmount);
  if (
    !parsedMin.valid ||
    !parsedMax.valid ||
    (parsedMin.value !== undefined &&
      parsedMax.value !== undefined &&
      parsedMin.value > parsedMax.value)
  ) {
    return null;
  }
  const minAmount = parsedMin.value;
  const maxAmount = parsedMax.value;

  let at = -1;
  if (input.id) {
    at = existing.findIndex((rule) => rule.id === input.id);
    if (at < 0) return null;
  } else {
    at = existing.findIndex((rule) => rule.type === input.type && rule.token === token);
  }

  if (at >= 0) {
    const previous = existing[at];
    const conflict = existing.findIndex(
      (rule, index) => index !== at && rule.type === input.type && rule.token === token
    );
    if (conflict >= 0) return null;

    const sameCategory = previous.categoryId === categoryId;
    const hitCount = sameCategory
      ? Math.max(0, Number(previous.hitCount) || 0)
      : previous.source === 'manual'
        ? 0
        : 1;
    const updated: CategoryLearningRule = {
      ...previous,
      token,
      type: input.type,
      categoryId,
      priority,
      excludeTokens,
      enabled,
      hitCount,
      source: previous.source ?? (input.id ? 'learned' : 'manual'),
      appliedCount: Math.max(0, Math.floor(Number(previous.appliedCount) || 0)),
      lastAppliedAt: sameCategory ? previous.lastAppliedAt : now
    };
    if (minAmount !== undefined) updated.minAmount = minAmount;
    else delete updated.minAmount;
    if (maxAmount !== undefined) updated.maxAmount = maxAmount;
    else delete updated.maxAmount;
    existing[at] = updated;
    return { rules: existing, id: previous.id };
  }

  const rule: CategoryLearningRule = {
    id: nextId('rule'),
    token,
    type: input.type,
    categoryId,
    hitCount: 0,
    createdAt: now,
    lastAppliedAt: now,
    priority,
    excludeTokens,
    enabled,
    source: 'manual',
    appliedCount: 0
  };
  if (minAmount !== undefined) rule.minAmount = minAmount;
  if (maxAmount !== undefined) rule.maxAmount = maxAmount;
  existing.push(rule);
  return { rules: existing, id: rule.id };
}
