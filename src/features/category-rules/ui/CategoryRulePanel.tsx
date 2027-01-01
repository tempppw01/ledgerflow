import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { FlaskConical, Plus, RefreshCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Category } from '../../../entities/category/types';
import type { TransactionType } from '../../../entities/transaction/types';
import {
  compareCategoryLearningRules,
  explainCategoryRules,
  planCategoryRuleBackfill,
  type CategoryLearningRule
} from '../../../shared/lib/categoryLearning';
import {
  buildCategoryRulesExport,
  downloadCategoryRulesFile,
  mergeCategoryLearningRules,
  parseCategoryRulesImport
} from '../../../shared/lib/categoryRulesTransfer';
import { useTFallback, type TfFallback } from '../../../shared/lib/useTFallback';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';

const TRANSACTION_TYPES: TransactionType[] = ['expense', 'income', 'budget', 'repayment'];
const TYPE_FALLBACK: Record<TransactionType, string> = {
  expense: '支出',
  income: '收入',
  budget: '预算',
  repayment: '还款'
};
const MAX_PRIORITY = 9;

function typeLabel(tf: TfFallback, type: TransactionType): string {
  return tf(`dataBackup.categoryRules.types.${type}`, TYPE_FALLBACK[type] ?? type);
}

function fill(template: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.split(`{${key}}`).join(String(value)),
    template
  );
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[,，、;；\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function clampPriority(raw: string): number {
  if (raw.trim() === '') return 0;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(MAX_PRIORITY, Math.trunc(numeric)));
}

function parseAmountInput(raw: string): number | undefined | null {
  if (raw.trim() === '') return undefined;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round((numeric + Number.EPSILON) * 100) / 100;
}

function formatAmountInput(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

function categoriesForType(categories: Category[], type: TransactionType): Category[] {
  if (type !== 'expense' && type !== 'income') return categories;
  const matching = categories.filter((category) => !category.kind || category.kind === type);
  return matching.length > 0 ? matching : categories;
}

function categoryName(categories: Category[], categoryId: string): string {
  return categories.find((category) => category.id === categoryId)?.name || categoryId;
}

/**
 * 「数据与备份 → 账单导入」里的确定性分类规则面板。
 *
 *   · 列出学习/手动规则,可改目标分类、优先级、排除词、启停或删除;
 *   · 手动添加关键词规则,与「改分类自动学习」写入同一份 categoryLearningRules;
 *   · 规则试算直接复用导入器的 explainCategoryRules,输入即显示命中与排除原因。
 */
export function CategoryRulePanel() {
  const tf = useTFallback();
  const rules = useFinanceStore((s) => s.categoryLearningRules);
  const categories = useFinanceStore((s) => s.categories);
  const transactions = useFinanceStore((s) => s.transactions);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const upsertRule = useFinanceStore((s) => s.upsertCategoryLearningRule);
  const removeRule = useFinanceStore((s) => s.removeCategoryLearningRule);
  const restoreRule = useFinanceStore((s) => s.restoreCategoryLearningRule);
  const importRules = useFinanceStore((s) => s.importCategoryLearningRules);
  const setRuleEnabled = useFinanceStore((s) => s.setCategoryLearningRuleEnabled);
  const recordRuleApplications = useFinanceStore((s) => s.recordCategoryRuleApplications);

  const [token, setToken] = useState('');
  const [type, setType] = useState<TransactionType>('expense');
  const [categoryId, setCategoryId] = useState('');
  const [priority, setPriority] = useState(0);
  const [excludeText, setExcludeText] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const [previewType, setPreviewType] = useState<TransactionType>('expense');
  const [previewText, setPreviewText] = useState('');
  const [previewAmount, setPreviewAmount] = useState('');
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [backfillNotice, setBackfillNotice] = useState('');
  const [backfillOnlyUncategorized, setBackfillOnlyUncategorized] = useState(false);
  const [ruleQuery, setRuleQuery] = useState('');
  const [ruleStatusFilter, setRuleStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [removedRule, setRemovedRule] = useState<CategoryLearningRule | null>(null);
  const [pendingRuleImport, setPendingRuleImport] = useState<{
    rules: CategoryLearningRule[];
    addedCount: number;
    updatedCount: number;
  } | null>(null);
  const ruleFileInputRef = useRef<HTMLInputElement | null>(null);
  const ruleImportRequestRef = useRef(0);

  const addCategories = useMemo(() => categoriesForType(categories, type), [categories, type]);
  const effectiveCategoryId = addCategories.some((item) => item.id === categoryId)
    ? categoryId
    : (addCategories[0]?.id ?? '');
  const sortedRules = useMemo(() => [...rules].sort(compareCategoryLearningRules), [rules]);
  const visibleRules = useMemo(() => {
    const query = ruleQuery.trim().toLowerCase();
    return sortedRules.filter((rule) => {
      if (ruleStatusFilter === 'enabled' && rule.enabled === false) return false;
      if (ruleStatusFilter === 'disabled' && rule.enabled !== false) return false;
      if (!query) return true;
      const category = categoryName(categories, rule.categoryId);
      return `${rule.token} ${category}`.toLowerCase().includes(query);
    });
  }, [categories, ruleQuery, ruleStatusFilter, sortedRules]);
  const enabledCount = useMemo(
    () => rules.filter((rule) => rule.enabled !== false).length,
    [rules]
  );
  const previewAmountValue = parseAmountInput(previewAmount);
  const evaluation = useMemo(
    () =>
      explainCategoryRules(
        {
          type: previewType,
          note: previewText,
          amount: typeof previewAmountValue === 'number' ? previewAmountValue : undefined
        },
        rules
      ),
    [previewAmountValue, previewText, previewType, rules]
  );
  const validCategoryIds = useMemo(
    () => new Set(categories.map((category) => category.id)),
    [categories]
  );
  const backfillPlan = useMemo(
    () =>
      planCategoryRuleBackfill(
        backfillOnlyUncategorized ? transactions.filter((item) => !item.categoryId) : transactions,
        rules,
        validCategoryIds
      ),
    [backfillOnlyUncategorized, transactions, rules, validCategoryIds]
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!effectiveCategoryId) {
      setNotice({
        text: tf('dataBackup.categoryRules.noCategories', '请先创建分类后再添加规则。'),
        tone: 'error'
      });
      return;
    }

    const parsedMinAmount = parseAmountInput(minAmount);
    const parsedMaxAmount = parseAmountInput(maxAmount);
    if (
      parsedMinAmount === null ||
      parsedMaxAmount === null ||
      (parsedMinAmount !== undefined &&
        parsedMaxAmount !== undefined &&
        parsedMinAmount > parsedMaxAmount)
    ) {
      setNotice({
        text: tf(
          'dataBackup.categoryRules.invalidAmountRange',
          '金额范围无效：请输入不小于 0 的数字，且下限不能大于上限。'
        ),
        tone: 'error'
      });
      return;
    }

    const id = upsertRule({
      token,
      type,
      categoryId: effectiveCategoryId,
      priority,
      excludeTokens: splitTokens(excludeText),
      enabled: true,
      minAmount: parsedMinAmount,
      maxAmount: parsedMaxAmount
    });
    if (!id) {
      setNotice({
        text: tf(
          'dataBackup.categoryRules.invalid',
          '关键词无效：至少需要 2 个有效字符，不能只有数字。'
        ),
        tone: 'error'
      });
      return;
    }

    const savedToken =
      useFinanceStore.getState().categoryLearningRules.find((rule) => rule.id === id)?.token ||
      token.trim();
    setToken('');
    setExcludeText('');
    setMinAmount('');
    setMaxAmount('');
    setNotice({
      text: fill(tf('dataBackup.categoryRules.added', '已保存规则“{token}”'), {
        token: savedToken
      }),
      tone: 'success'
    });
  };

  const updateRuleConfig = (
    rule: CategoryLearningRule,
    patch: Partial<
      Pick<
        CategoryLearningRule,
        'categoryId' | 'priority' | 'excludeTokens' | 'enabled' | 'minAmount' | 'maxAmount'
      >
    >
  ) => {
    const nextMinAmount = 'minAmount' in patch ? patch.minAmount : rule.minAmount;
    const nextMaxAmount = 'maxAmount' in patch ? patch.maxAmount : rule.maxAmount;
    upsertRule({
      id: rule.id,
      token: rule.token,
      type: rule.type,
      categoryId: patch.categoryId ?? rule.categoryId,
      priority: patch.priority ?? rule.priority ?? 0,
      excludeTokens: patch.excludeTokens ?? rule.excludeTokens ?? [],
      enabled: patch.enabled ?? rule.enabled !== false,
      minAmount: nextMinAmount,
      maxAmount: nextMaxAmount
    });
  };

  const handleBoundBlur = (
    rule: CategoryLearningRule,
    bound: 'minAmount' | 'maxAmount',
    input: HTMLInputElement
  ) => {
    const parsed = parseAmountInput(input.value);
    if (parsed === null) {
      input.value = formatAmountInput(rule[bound]);
      return;
    }
    const nextMin = bound === 'minAmount' ? parsed : rule.minAmount;
    const nextMax = bound === 'maxAmount' ? parsed : rule.maxAmount;
    if (nextMin !== undefined && nextMax !== undefined && nextMin > nextMax) {
      input.value = formatAmountInput(rule[bound]);
      return;
    }
    updateRuleConfig(rule, { minAmount: nextMin, maxAmount: nextMax });
  };

  const handleApplyBackfill = () => {
    if (backfillPlan.changes.length === 0) {
      setBackfillOpen(false);
      return;
    }
    const currentTransactions = useFinanceStore.getState().transactions;
    const appliedRuleIds: string[] = [];
    const operations = backfillPlan.changes.flatMap((change) => {
      const tx = currentTransactions.find((item) => item.id === change.transactionId);
      if (!tx) return [];
      appliedRuleIds.push(change.ruleId);
      const { id, ...rest } = tx;
      return [
        {
          operation: 'update' as const,
          id,
          payload: { ...rest, categoryId: change.toCategoryId }
        }
      ];
    });
    if (operations.length > 0) {
      addTransaction(operations);
      recordRuleApplications(appliedRuleIds);
    }
    setBackfillOpen(false);
    setBackfillNotice(
      fill(tf('dataBackup.categoryRules.backfillApplied', '已按规则更新 {count} 笔交易的分类。'), {
        count: operations.length
      })
    );
  };

  const handleRemoveRule = (rule: CategoryLearningRule) => {
    removeRule(rule.id);
    setRemovedRule(rule);
  };

  const handleUndoRemove = () => {
    if (!removedRule) return;
    restoreRule(removedRule);
    setNotice({
      text: fill(tf('dataBackup.categoryRules.restoredNotice', '已恢复规则“{token}”。'), {
        token: removedRule.token
      }),
      tone: 'success'
    });
    setRemovedRule(null);
  };

  // 删除后的撤销只对「仍处于删除状态」的规则有效:若此后又新建/导入了同 id
  // 或同「类型+关键词」的规则,旧的快照已经过期,恢复它会覆盖刚写入的新规则。
  useEffect(() => {
    if (!removedRule) return;
    const removedKey = `${removedRule.type}::${removedRule.token}`;
    const hasConflict = rules.some(
      (rule) => rule.id === removedRule.id || `${rule.type}::${rule.token}` === removedKey
    );
    if (hasConflict) setRemovedRule(null);
  }, [removedRule, rules]);

  const handleExportRules = () => {
    try {
      const result = buildCategoryRulesExport(rules);
      downloadCategoryRulesFile(result);
      setNotice({
        text: fill(
          tf('dataBackup.categoryRules.rulesExported', '已导出 {count} 条规则到 {filename}'),
          { count: result.count, filename: result.filename }
        ),
        tone: 'success'
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNotice({
        text: fill(tf('dataBackup.categoryRules.rulesExportFailed', '导出规则失败：{message}'), {
          message
        }),
        tone: 'error'
      });
    }
  };

  const handleImportRulesFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const requestId = ruleImportRequestRef.current + 1;
    ruleImportRequestRef.current = requestId;
    try {
      const text = await file.text();
      // 连选多个规则文件时,较早文件的读取若晚到,不能再覆盖新文件的导入预览。
      if (requestId !== ruleImportRequestRef.current) return;
      const imported = parseCategoryRulesImport(text);
      if (imported.length === 0) {
        setNotice({
          text: tf(
            'dataBackup.categoryRules.importInvalid',
            '没有识别到有效规则，请检查文件格式。'
          ),
          tone: 'error'
        });
        return;
      }
      const plan = mergeCategoryLearningRules(
        useFinanceStore.getState().categoryLearningRules,
        imported
      );
      setPendingRuleImport({
        rules: imported,
        addedCount: plan.addedCount,
        updatedCount: plan.updatedCount
      });
    } catch (error) {
      if (requestId !== ruleImportRequestRef.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setNotice({
        text: fill(tf('dataBackup.categoryRules.importFailed', '导入规则失败：{message}'), {
          message
        }),
        tone: 'error'
      });
    }
  };

  const handleConfirmRuleImport = () => {
    if (!pendingRuleImport) return;
    const result = importRules(pendingRuleImport.rules);
    setPendingRuleImport(null);
    setNotice({
      text: fill(
        tf(
          'dataBackup.categoryRules.rulesImported',
          '已导入规则：新增 {added} 条，更新 {updated} 条'
        ),
        { added: result.addedCount, updated: result.updatedCount }
      ),
      tone: 'success'
    });
  };

  const pendingRuleImportPreview = (() => {
    if (!pendingRuleImport) return null;
    return pendingRuleImport.rules.slice(0, 5).map((rule) => {
      const key = `${rule.type}::${rule.token}`;
      const affectedLocalCount = rules.filter(
        (local) => local.id === rule.id || `${local.type}::${local.token}` === key
      ).length;
      return {
        ...rule,
        action: affectedLocalCount > 0 ? 'updated' : 'added',
        affectedLocalCount
      };
    });
  })();

  const suggestion = evaluation.suggestion;
  const suggestionAmountRange = suggestion
    ? suggestion.minAmount !== undefined && suggestion.maxAmount !== undefined
      ? `${suggestion.minAmount} – ${suggestion.maxAmount}`
      : suggestion.minAmount !== undefined
        ? `≥ ${suggestion.minAmount}`
        : suggestion.maxAmount !== undefined
          ? `≤ ${suggestion.maxAmount}`
          : ''
    : '';
  const matchedOthers = evaluation.decisions.filter(
    (decision) => decision.status === 'matched' && decision.rank !== 1
  );
  const excludedDecisions = evaluation.decisions.filter(
    (decision) => decision.status === 'excluded'
  );
  const disabledDecisions = evaluation.decisions.filter(
    (decision) => decision.status === 'disabled'
  );
  const renderBackfillChange = (change: (typeof backfillPlan.changes)[number]) => {
    const from =
      categoryName(categories, change.fromCategoryId) ||
      tf('dataBackup.categoryRules.uncategorized', '未分类');
    const to =
      categoryName(categories, change.toCategoryId) ||
      tf('dataBackup.categoryRules.uncategorized', '未分类');
    return (
      <li key={change.transactionId} className="category-rules-backfill-row">
        <div>
          <strong>{change.note || tf('dataBackup.categoryRules.backfillNoNote', '无备注')}</strong>
          <span>
            {from} → {to}
          </span>
        </div>
        <small>
          {fill(tf('dataBackup.categoryRules.backfillRule', '规则“{token}”'), {
            token: change.ruleToken
          })}
        </small>
      </li>
    );
  };

  return (
    <section className="category-rules-panel" aria-labelledby="category-rules-title">
      <div className="category-rules-head">
        <div className="category-rules-heading">
          <span className="category-rules-eyebrow">
            <SlidersHorizontal size={14} aria-hidden="true" />
            {tf('dataBackup.categoryRules.kicker', '确定性分类规则')}
          </span>
          <h3 id="category-rules-title">
            {tf('dataBackup.categoryRules.title', '分类规则与试算')}
          </h3>
          <p>
            {tf(
              'dataBackup.categoryRules.description',
              '改分类会自动学习规则，导入账单时优先按规则归类；更具体的关键词优先。'
            )}
          </p>
        </div>
        <div className="category-rules-head-actions">
          <button type="button" onClick={handleExportRules}>
            {tf('dataBackup.categoryRules.exportRules', '导出规则')}
          </button>
          <button type="button" onClick={() => ruleFileInputRef.current?.click()}>
            {tf('dataBackup.categoryRules.importRules', '导入规则')}
          </button>
          <input
            ref={ruleFileInputRef}
            type="file"
            accept="application/json,.json"
            aria-label={tf('dataBackup.categoryRules.importRulesAria', '选择规则 JSON 文件')}
            style={{ display: 'none' }}
            onChange={(event) => void handleImportRulesFile(event)}
          />
        </div>
      </div>

      <form
        className="category-rules-form"
        onSubmit={handleSubmit}
        aria-label={tf('dataBackup.categoryRules.addTitle', '手动添加规则')}
      >
        <h4>{tf('dataBackup.categoryRules.addTitle', '手动添加规则')}</h4>
        <div className="category-rules-form-grid">
          <label className="category-rules-token-field">
            <span>{tf('dataBackup.categoryRules.tokenLabel', '关键词 / 商户名')}</span>
            <input
              type="text"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={tf('dataBackup.categoryRules.tokenPlaceholder', '例如：永辉超市')}
              aria-label={tf('dataBackup.categoryRules.tokenLabel', '关键词 / 商户名')}
              autoComplete="off"
            />
          </label>
          <label>
            <span>{tf('dataBackup.categoryRules.typeLabel', '交易类型')}</span>
            <select
              value={type}
              onChange={(event) => {
                setType(event.target.value as TransactionType);
                setCategoryId('');
              }}
              aria-label={tf('dataBackup.categoryRules.typeLabel', '交易类型')}
            >
              {TRANSACTION_TYPES.map((item) => (
                <option key={item} value={item}>
                  {typeLabel(tf, item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{tf('dataBackup.categoryRules.categoryLabel', '目标分类')}</span>
            <select
              value={effectiveCategoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              aria-label={tf('dataBackup.categoryRules.categoryLabel', '目标分类')}
              disabled={addCategories.length === 0}
            >
              {addCategories.length > 0 ? (
                addCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))
              ) : (
                <option value="">
                  {tf('dataBackup.categoryRules.noCategoriesShort', '暂无分类')}
                </option>
              )}
            </select>
          </label>
          <label className="category-rules-priority-field">
            <span>{tf('dataBackup.categoryRules.priorityLabel', '优先级')}</span>
            <input
              type="number"
              min={0}
              max={MAX_PRIORITY}
              step={1}
              value={priority}
              onChange={(event) => setPriority(clampPriority(event.target.value))}
              aria-label={tf('dataBackup.categoryRules.priorityLabel', '优先级')}
            />
            <small>{tf('dataBackup.categoryRules.priorityHint', '0–9，越大越先')}</small>
          </label>
          <label>
            <span>{tf('dataBackup.categoryRules.minAmountLabel', '金额下限')}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={minAmount}
              onChange={(event) => setMinAmount(event.target.value)}
              placeholder={tf('dataBackup.categoryRules.amountPlaceholder', '不限')}
              aria-label={tf('dataBackup.categoryRules.minAmountLabel', '金额下限')}
              autoComplete="off"
            />
          </label>
          <label>
            <span>{tf('dataBackup.categoryRules.maxAmountLabel', '金额上限')}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={maxAmount}
              onChange={(event) => setMaxAmount(event.target.value)}
              placeholder={tf('dataBackup.categoryRules.amountPlaceholder', '不限')}
              aria-label={tf('dataBackup.categoryRules.maxAmountLabel', '金额上限')}
              autoComplete="off"
            />
          </label>
          <button
            type="submit"
            className="primary category-rules-add"
            disabled={addCategories.length === 0}
          >
            <Plus size={15} aria-hidden="true" />
            {tf('dataBackup.categoryRules.addButton', '添加规则')}
          </button>
          <label className="category-rules-exclude-field">
            <span>{tf('dataBackup.categoryRules.excludeLabel', '排除词')}</span>
            <input
              type="text"
              value={excludeText}
              onChange={(event) => setExcludeText(event.target.value)}
              placeholder={tf(
                'dataBackup.categoryRules.excludePlaceholder',
                '逗号分隔，例如：单车、停车'
              )}
              aria-label={tf('dataBackup.categoryRules.excludeLabel', '排除词')}
              autoComplete="off"
            />
          </label>
        </div>
        <p
          className={`category-rules-notice${notice ? ` is-${notice.tone}` : ''}`}
          role="status"
          aria-live="polite"
        >
          {notice?.text ?? ''}
        </p>
      </form>

      <div className="category-rules-list-section">
        <div className="category-rules-list-head">
          <h4>{tf('dataBackup.categoryRules.rulesTitle', '已启用与停用规则')}</h4>
          <span>
            {fill(
              tf('dataBackup.categoryRules.rulesSummary', '{total} 条规则 · {enabled} 条启用'),
              { total: rules.length, enabled: enabledCount }
            )}
          </span>
        </div>
        {removedRule ? (
          <p
            className="category-rules-notice is-success category-rules-undo-notice"
            role="status"
            aria-live="polite"
          >
            <span>
              {fill(tf('dataBackup.categoryRules.removedNotice', '已删除规则“{token}”。'), {
                token: removedRule.token
              })}
            </span>
            <button type="button" className="category-rules-undo" onClick={handleUndoRemove}>
              {tf('dataBackup.categoryRules.undo', '撤销')}
            </button>
          </p>
        ) : null}
        {sortedRules.length > 0 ? (
          <>
            <div className="category-rules-filters">
              <input
                type="search"
                value={ruleQuery}
                onChange={(event) => setRuleQuery(event.target.value)}
                placeholder={tf('dataBackup.categoryRules.searchPlaceholder', '搜索关键词或分类')}
                aria-label={tf('dataBackup.categoryRules.searchAria', '搜索规则')}
              />
              <select
                value={ruleStatusFilter}
                onChange={(event) =>
                  setRuleStatusFilter(event.target.value as 'all' | 'enabled' | 'disabled')
                }
                aria-label={tf('dataBackup.categoryRules.statusFilterAria', '按启停状态筛选')}
              >
                <option value="all">{tf('dataBackup.categoryRules.filterAll', '全部规则')}</option>
                <option value="enabled">
                  {tf('dataBackup.categoryRules.filterEnabled', '仅已启用')}
                </option>
                <option value="disabled">
                  {tf('dataBackup.categoryRules.filterDisabled', '仅已停用')}
                </option>
              </select>
            </div>
            {visibleRules.length > 0 ? (
              <ul className="category-rules-list">
                {visibleRules.map((rule) => {
                  const options = categoriesForType(categories, rule.type);
                  const missingCurrent = !options.some(
                    (category) => category.id === rule.categoryId
                  );
                  return (
                    <li
                      key={rule.id}
                      className={`category-rule-row${rule.enabled === false ? ' is-disabled' : ''}`}
                    >
                      <label className="category-rule-switch">
                        <input
                          type="checkbox"
                          checked={rule.enabled !== false}
                          onChange={(event) => setRuleEnabled(rule.id, event.target.checked)}
                          aria-label={fill(
                            tf('dataBackup.categoryRules.toggleAria', '启用或停用规则 {token}'),
                            { token: rule.token }
                          )}
                        />
                      </label>
                      <div className="category-rule-body">
                        <div className="category-rule-title">
                          <strong>{rule.token}</strong>
                          <span className="category-rule-badge">{typeLabel(tf, rule.type)}</span>
                          <span
                            className={`category-rule-badge${
                              rule.source === 'manual' ? ' is-manual' : ''
                            }`}
                          >
                            {rule.source === 'manual'
                              ? tf('dataBackup.categoryRules.manual', '手动')
                              : fill(tf('dataBackup.categoryRules.learned', '学习 ×{count}'), {
                                  count: rule.hitCount ?? 0
                                })}
                          </span>
                          {(rule.appliedCount ?? 0) > 0 ? (
                            <span className="category-rule-badge is-applied">
                              {fill(
                                tf('dataBackup.categoryRules.appliedBadge', '已应用 ×{count}'),
                                {
                                  count: rule.appliedCount ?? 0
                                }
                              )}
                            </span>
                          ) : null}
                          {rule.enabled === false ? (
                            <span className="category-rule-badge is-off">
                              {tf('dataBackup.categoryRules.disabled', '已停用')}
                            </span>
                          ) : null}
                        </div>
                        <div className="category-rule-fields">
                          <label>
                            <span>{tf('dataBackup.categoryRules.categoryLabel', '目标分类')}</span>
                            <select
                              value={rule.categoryId}
                              onChange={(event) =>
                                updateRuleConfig(rule, { categoryId: event.target.value })
                              }
                              aria-label={fill(
                                tf(
                                  'dataBackup.categoryRules.changeCategoryAria',
                                  '修改规则 {token} 的目标分类'
                                ),
                                { token: rule.token }
                              )}
                            >
                              {missingCurrent ? (
                                <option value={rule.categoryId}>{rule.categoryId}</option>
                              ) : null}
                              {options.map((category) => (
                                <option key={category.id} value={category.id}>
                                  {category.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="category-rule-priority-field">
                            <span>{tf('dataBackup.categoryRules.priorityLabel', '优先级')}</span>
                            <input
                              type="number"
                              min={0}
                              max={MAX_PRIORITY}
                              step={1}
                              value={rule.priority ?? 0}
                              onChange={(event) =>
                                updateRuleConfig(rule, {
                                  priority: clampPriority(event.target.value)
                                })
                              }
                              aria-label={fill(
                                tf(
                                  'dataBackup.categoryRules.priorityAria',
                                  '设置规则 {token} 的优先级'
                                ),
                                { token: rule.token }
                              )}
                            />
                          </label>
                          <label className="category-rule-amount-field">
                            <span>{tf('dataBackup.categoryRules.minAmountLabel', '金额下限')}</span>
                            <input
                              key={`${rule.id}:min:${rule.minAmount ?? ''}:${rule.maxAmount ?? ''}`}
                              type="number"
                              min={0}
                              step="0.01"
                              defaultValue={formatAmountInput(rule.minAmount)}
                              placeholder={tf('dataBackup.categoryRules.amountPlaceholder', '不限')}
                              aria-label={fill(
                                tf(
                                  'dataBackup.categoryRules.minAmountAria',
                                  '设置规则 {token} 的金额下限'
                                ),
                                { token: rule.token }
                              )}
                              onBlur={(event) =>
                                handleBoundBlur(rule, 'minAmount', event.currentTarget)
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          </label>
                          <label className="category-rule-amount-field">
                            <span>{tf('dataBackup.categoryRules.maxAmountLabel', '金额上限')}</span>
                            <input
                              key={`${rule.id}:max:${rule.minAmount ?? ''}:${rule.maxAmount ?? ''}`}
                              type="number"
                              min={0}
                              step="0.01"
                              defaultValue={formatAmountInput(rule.maxAmount)}
                              placeholder={tf('dataBackup.categoryRules.amountPlaceholder', '不限')}
                              aria-label={fill(
                                tf(
                                  'dataBackup.categoryRules.maxAmountAria',
                                  '设置规则 {token} 的金额上限'
                                ),
                                { token: rule.token }
                              )}
                              onBlur={(event) =>
                                handleBoundBlur(rule, 'maxAmount', event.currentTarget)
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          </label>
                          <label className="category-rule-exclude-field">
                            <span>{tf('dataBackup.categoryRules.excludeLabel', '排除词')}</span>
                            <input
                              key={`${rule.id}:${(rule.excludeTokens ?? []).join('|')}`}
                              type="text"
                              defaultValue={(rule.excludeTokens ?? []).join(', ')}
                              placeholder={tf(
                                'dataBackup.categoryRules.excludePlaceholder',
                                '逗号分隔，例如：单车、停车'
                              )}
                              aria-label={fill(
                                tf(
                                  'dataBackup.categoryRules.excludeAria',
                                  '设置规则 {token} 的排除词'
                                ),
                                { token: rule.token }
                              )}
                              onBlur={(event) => {
                                const next = splitTokens(event.currentTarget.value);
                                const current = rule.excludeTokens ?? [];
                                if (next.join('|') !== current.join('|')) {
                                  updateRuleConfig(rule, { excludeTokens: next });
                                }
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="category-rule-delete"
                        onClick={() => handleRemoveRule(rule)}
                        aria-label={fill(
                          tf('dataBackup.categoryRules.deleteAria', '删除规则 {token}'),
                          { token: rule.token }
                        )}
                        title={tf(
                          'dataBackup.categoryRules.deleteAria',
                          '删除规则 {token}'
                        ).replace('{token}', rule.token)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="category-rules-empty">
                {tf('dataBackup.categoryRules.filteredEmpty', '没有符合筛选条件的规则。')}
              </p>
            )}
          </>
        ) : (
          <p className="category-rules-empty">
            {tf(
              'dataBackup.categoryRules.empty',
              '还没有规则。在交易里修改分类会自动学习，也可以在上方手动添加。'
            )}
          </p>
        )}
      </div>

      {rules.length > 0 ? (
        <section
          className="category-rules-backfill"
          aria-labelledby="category-rules-backfill-title"
        >
          <div className="category-rules-backfill-head">
            <div>
              <h4 id="category-rules-backfill-title">
                {tf('dataBackup.categoryRules.backfillTitle', '应用到现有交易')}
              </h4>
              <p>
                {tf(
                  'dataBackup.categoryRules.backfillDescription',
                  '按当前规则检查现有交易，预览确认后批量更正分类；不会修改金额、余额或新建规则。'
                )}
              </p>
            </div>
            {backfillPlan.changes.length > 0 && !backfillOpen ? (
              <button
                type="button"
                className="category-rules-backfill-trigger"
                onClick={() => {
                  setBackfillNotice('');
                  setBackfillOpen(true);
                }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                {fill(tf('dataBackup.categoryRules.backfillPreview', '预览重分类（{count} 笔）'), {
                  count: backfillPlan.changes.length
                })}
              </button>
            ) : null}
          </div>
          <label className="category-rules-backfill-filter">
            <input
              type="checkbox"
              checked={backfillOnlyUncategorized}
              onChange={(event) => {
                setBackfillOnlyUncategorized(event.target.checked);
                setBackfillOpen(false);
                setBackfillNotice('');
              }}
            />
            <span>
              {tf('dataBackup.categoryRules.backfillOnlyUncategorized', '仅处理未分类交易')}
            </span>
          </label>
          {backfillPlan.changes.length === 0 ? (
            <p className="category-rules-muted">
              {tf('dataBackup.categoryRules.backfillNoChanges', '当前没有需要按规则更正的交易。')}
            </p>
          ) : backfillOpen ? (
            <div className="category-rules-backfill-preview">
              <p>
                {fill(
                  tf(
                    'dataBackup.categoryRules.backfillSummary',
                    '将更正 {count} 笔交易；已跳过 {skipped} 笔（退款/冲正或目标分类不可用）。'
                  ),
                  {
                    count: backfillPlan.changes.length,
                    skipped:
                      backfillPlan.skippedRefundCount + backfillPlan.skippedMissingCategoryCount
                  }
                )}
              </p>
              <ul className="category-rules-backfill-list">
                {backfillPlan.changes.slice(0, 5).map(renderBackfillChange)}
              </ul>
              {backfillPlan.changes.length > 5 ? (
                <details className="category-rules-backfill-more">
                  <summary>
                    {fill(
                      tf('dataBackup.categoryRules.backfillMoreExpand', '查看其余 {count} 笔变更'),
                      { count: backfillPlan.changes.length - 5 }
                    )}
                  </summary>
                  <ul className="category-rules-backfill-list">
                    {backfillPlan.changes.slice(5).map(renderBackfillChange)}
                  </ul>
                </details>
              ) : null}
              <div className="category-rules-backfill-actions">
                <button type="button" className="primary" onClick={handleApplyBackfill}>
                  {fill(tf('dataBackup.categoryRules.backfillApply', '确认应用 {count} 笔'), {
                    count: backfillPlan.changes.length
                  })}
                </button>
                <button type="button" onClick={() => setBackfillOpen(false)}>
                  {tf('dataBackup.categoryRules.backfillCancel', '取消')}
                </button>
              </div>
            </div>
          ) : null}
          {backfillNotice ? (
            <p className="category-rules-notice is-success" role="status" aria-live="polite">
              {backfillNotice}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="category-rules-preview" aria-labelledby="category-rules-preview-title">
        <div className="category-rules-preview-head">
          <FlaskConical size={16} aria-hidden="true" />
          <div>
            <h4 id="category-rules-preview-title">
              {tf('dataBackup.categoryRules.previewTitle', '规则试算')}
            </h4>
            <p>
              {tf(
                'dataBackup.categoryRules.previewDescription',
                '输入一条商户备注，查看导入时会命中的规则、分类与原因。'
              )}
            </p>
          </div>
        </div>
        <div className="category-rules-preview-form">
          <label>
            <span>{tf('dataBackup.categoryRules.typeLabel', '交易类型')}</span>
            <select
              value={previewType}
              onChange={(event) => setPreviewType(event.target.value as TransactionType)}
              aria-label={tf('dataBackup.categoryRules.previewTypeAria', '试算交易类型')}
            >
              {TRANSACTION_TYPES.map((item) => (
                <option key={item} value={item}>
                  {typeLabel(tf, item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{tf('dataBackup.categoryRules.previewAmountLabel', '金额（可选）')}</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={previewAmount}
              onChange={(event) => setPreviewAmount(event.target.value)}
              placeholder={tf('dataBackup.categoryRules.amountPlaceholder', '不限')}
              aria-label={tf('dataBackup.categoryRules.previewAmountLabel', '金额（可选）')}
              autoComplete="off"
            />
          </label>
          <label className="category-rules-preview-input">
            <span>{tf('dataBackup.categoryRules.previewTextLabel', '备注 / 商户名')}</span>
            <input
              type="text"
              value={previewText}
              onChange={(event) => setPreviewText(event.target.value)}
              placeholder={tf(
                'dataBackup.categoryRules.previewTextPlaceholder',
                '例如：永辉超市日用品'
              )}
              aria-label={tf('dataBackup.categoryRules.previewTextAria', '试算备注')}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="category-rules-preview-result" role="status" aria-live="polite">
          {!previewText.trim() ? (
            <p className="category-rules-muted">
              {tf(
                'dataBackup.categoryRules.previewIdle',
                '输入备注后即时显示匹配结果，不会写入账本。'
              )}
            </p>
          ) : (
            <>
              {suggestion ? (
                <div className="category-rules-preview-hit">
                  <p>
                    <strong>
                      {fill(tf('dataBackup.categoryRules.previewHit', '命中规则“{token}”'), {
                        token: suggestion.token
                      })}
                    </strong>
                  </p>
                  <p>
                    {tf('dataBackup.categoryRules.previewTarget', '归类到')}{' '}
                    <strong>{categoryName(categories, suggestion.categoryId)}</strong>
                  </p>
                  <p className="category-rules-muted">
                    {fill(
                      tf(
                        'dataBackup.categoryRules.previewMeta',
                        '置信度 {percent}% · 优先级 {priority} · 关键词具体度 {specificity}'
                      ),
                      {
                        percent: Math.round(suggestion.confidence * 100),
                        priority: suggestion.priority,
                        specificity: suggestion.specificity
                      }
                    )}
                  </p>
                  {suggestionAmountRange ? (
                    <p className="category-rules-muted">
                      {fill(
                        tf('dataBackup.categoryRules.previewAmountRange', '金额条件：{range}'),
                        { range: suggestionAmountRange }
                      )}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p>
                  {evaluation.decisions.length > 0
                    ? tf(
                        'dataBackup.categoryRules.previewNoUsable',
                        '没有可用规则：命中的规则均被排除或停用。'
                      )
                    : tf(
                        'dataBackup.categoryRules.previewMiss',
                        '未命中任何规则，导入时将继续使用关键词推断或默认分类。'
                      )}
                </p>
              )}
              {matchedOthers.length > 0 ? (
                <p className="category-rules-muted">
                  {fill(tf('dataBackup.categoryRules.previewOtherMatches', '同时命中：{list}'), {
                    list: matchedOthers
                      .slice(0, 3)
                      .map((decision) => decision.rule.token)
                      .join('、')
                  })}
                </p>
              ) : null}
              {excludedDecisions.slice(0, 3).map((decision) => (
                <p
                  key={`excluded-${decision.ruleId}`}
                  className="category-rules-reason is-excluded"
                >
                  {fill(
                    tf(
                      'dataBackup.categoryRules.previewExcluded',
                      '已排除规则“{token}”：包含排除词 {words}'
                    ),
                    {
                      token: decision.rule.token,
                      words: (decision.excludedBy ?? []).join('、')
                    }
                  )}
                </p>
              ))}
              {disabledDecisions.slice(0, 3).map((decision) => (
                <p key={`disabled-${decision.ruleId}`} className="category-rules-reason">
                  {fill(tf('dataBackup.categoryRules.previewDisabled', '已跳过停用规则“{token}”'), {
                    token: decision.rule.token
                  })}
                </p>
              ))}
            </>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={Boolean(pendingRuleImport)}
        title={tf('dataBackup.categoryRules.importConfirmTitle', '确认导入分类规则')}
        description={
          pendingRuleImport ? (
            <div className="category-rules-import-preview">
              <p>
                {fill(
                  tf(
                    'dataBackup.categoryRules.importConfirmBody',
                    '将新增 {added} 条、更新 {updated} 条规则；匹配 id 或“类型+关键词”的本地规则会被文件内容覆盖，其余本地规则保留。'
                  ),
                  {
                    added: pendingRuleImport.addedCount,
                    updated: pendingRuleImport.updatedCount
                  }
                )}
              </p>
              {pendingRuleImportPreview && pendingRuleImportPreview.length > 0 ? (
                <ul className="category-rules-import-preview-list">
                  {pendingRuleImportPreview.map((rule) => (
                    <li key={rule.id}>
                      <strong>{rule.token}</strong>
                      <span className={`category-rules-import-action is-${rule.action}`}>
                        {rule.action === 'updated'
                          ? rule.affectedLocalCount > 1
                            ? fill(
                                tf(
                                  'dataBackup.categoryRules.importPreviewUpdatedMany',
                                  '更新 {count} 条本地'
                                ),
                                { count: rule.affectedLocalCount }
                              )
                            : tf('dataBackup.categoryRules.importPreviewUpdated', '更新')
                          : tf('dataBackup.categoryRules.importPreviewAdded', '新增')}
                      </span>
                      <small>
                        {typeLabel(tf, rule.type)} → {categoryName(categories, rule.categoryId)}
                      </small>
                    </li>
                  ))}
                </ul>
              ) : null}
              {pendingRuleImport.rules.length > 5 ? (
                <p className="category-rules-import-preview-more">
                  {fill(
                    tf('dataBackup.categoryRules.importPreviewMore', '另有 {count} 条规则未显示'),
                    { count: pendingRuleImport.rules.length - 5 }
                  )}
                </p>
              ) : null}
            </div>
          ) : (
            ''
          )
        }
        confirmText={tf('dataBackup.categoryRules.importConfirmAction', '确认导入')}
        cancelText={tf('dataBackup.categoryRules.importConfirmCancel', '取消')}
        onConfirm={handleConfirmRuleImport}
        onCancel={() => setPendingRuleImport(null)}
      />
    </section>
  );
}
