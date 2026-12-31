/**
 * 分类规则的独立导入/导出(JSON)。
 *
 * 与整份账本备份不同,这里只搬运 `categoryLearningRules`:方便把一个账本里
 * 调好的规则带到另一个账本。导入走 `normalizeCategoryLearningRules`,坏条目
 * 会被丢弃;合并按 id 或「类型 + 关键词」覆盖匹配项,未出现在文件里的本地规则保留。
 */

import { normalizeCategoryLearningRules, type CategoryLearningRule } from './categoryLearning';
import { toLocalDateKey } from './localDate';

export interface CategoryRulesExportResult {
  text: string;
  filename: string;
  count: number;
}

export interface CategoryRulesMergeResult {
  rules: CategoryLearningRule[];
  addedCount: number;
  updatedCount: number;
}

function resolveExportDate(value: Date | string | number | undefined): Date {
  const date = value === undefined ? new Date() : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function buildCategoryRulesExport(
  rules: CategoryLearningRule[],
  exportedAt?: Date | string | number
): CategoryRulesExportResult {
  const date = resolveExportDate(exportedAt);
  const normalized = normalizeCategoryLearningRules(rules);
  const payload = {
    schema: 'ledgerflow-category-rules@1',
    exportedAt: date.toISOString(),
    rules: normalized
  };
  return {
    text: JSON.stringify(payload, null, 2) + '\n',
    filename: `ledgerflow-category-rules-${toLocalDateKey(date)}.json`,
    count: normalized.length
  };
}

/**
 * 解析规则文件:支持 { schema, rules: [...] } 或直接数组。
 * JSON 损坏、结构不对或全部条目无效时返回空数组,由界面给出明确提示。
 */
export function parseCategoryRulesImport(rawText: string): CategoryLearningRule[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return normalizeCategoryLearningRules(parsed);
  if (typeof parsed === 'object' && parsed !== null && 'rules' in parsed) {
    return normalizeCategoryLearningRules((parsed as { rules?: unknown }).rules);
  }
  return [];
}

export function mergeCategoryLearningRules(
  existingRules: CategoryLearningRule[],
  incomingRules: CategoryLearningRule[]
): CategoryRulesMergeResult {
  const existing = normalizeCategoryLearningRules(existingRules);
  const incoming = normalizeCategoryLearningRules(incomingRules);
  const existingIds = new Set(existing.map((rule) => rule.id));
  const existingKeys = new Set(existing.map((rule) => `${rule.type}::${rule.token}`));
  const incomingIds = new Set(incoming.map((rule) => rule.id));
  const incomingKeys = new Set(incoming.map((rule) => `${rule.type}::${rule.token}`));
  // 一条导入规则可能同时按 id 命中本地 A、按「类型+关键词」命中本地 B;
  // A、B 都会被移出,更新数量必须按被影响的本地规则计,不能只数导入条目。
  const replacedExistingCount = existing.filter(
    (rule) => incomingIds.has(rule.id) || incomingKeys.has(`${rule.type}::${rule.token}`)
  ).length;

  const kept = existing.filter(
    (rule) => !incomingIds.has(rule.id) && !incomingKeys.has(`${rule.type}::${rule.token}`)
  );
  let addedCount = 0;
  for (const rule of incoming) {
    if (!existingIds.has(rule.id) && !existingKeys.has(`${rule.type}::${rule.token}`)) {
      addedCount += 1;
    }
  }

  return {
    rules: normalizeCategoryLearningRules([...kept, ...incoming]),
    addedCount,
    updatedCount: replacedExistingCount
  };
}

export function downloadCategoryRulesFile(
  result: Pick<CategoryRulesExportResult, 'text' | 'filename'>
): void {
  const blob = new Blob([result.text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = result.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
