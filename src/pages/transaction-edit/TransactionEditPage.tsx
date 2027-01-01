import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTFallback, type TfFallback } from '../../shared/lib/useTFallback';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { TransactionStatus } from '../../entities/transaction/types';
import { sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import { extractJsonString } from '../../features/assistant/workbench/workbenchUtils';
import { AmountKeypad } from '../../features/transactions/components/AmountKeypad';
import { useAuth } from '../../features/auth/ui/authContext';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { useAiSettings } from '../../shared/store/useAiSettings';
import {
  clearTransactionDraft,
  readTransactionDraft,
  writeTransactionDraft,
  type TransactionDraft
} from './transactionDraft';
import { roundMoney } from '../../shared/lib/money';
import { buildCategoryLabelIndex } from '../../shared/lib/categoryLabels';
import { isBalanceAffectingStatus } from '../../shared/lib/localDate';
import { suggestCategoryFromRules } from '../../shared/lib/categoryLearning';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';

interface RecognitionSuggestion {
  merchant: string;
  category: string;
  reason: string;
}

const MAX_AMOUNT = 999999999.99;
const MIN_DATE = '2000-01-01T00:00';
const MAX_DATE = '2100-12-31T23:59';
const CALCULATOR_KEYS = [
  'C',
  '⌫',
  '7',
  '8',
  '9',
  '-',
  '4',
  '5',
  '6',
  '+',
  '1',
  '2',
  '3',
  '=',
  '0',
  '.'
] as const;

type CalculatorKey = string;

void CALCULATOR_KEYS;

function normalizeExpression(input: string): string {
  return input;
}

function evaluateExpression(input: string): number | null {
  const expression = normalizeExpression(input).trim();
  if (!expression) {
    return null;
  }

  if (!/^[0-9+\-().\s]+$/.test(expression)) {
    return null;
  }

  try {
    const result = Function(`"use strict"; return (${expression});`)() as unknown;
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

function formatAmountFromNumber(value: number): string {
  const rounded = roundMoney(value);
  const fixed = rounded.toFixed(2);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

function isCalculatorOperator(token: string): boolean {
  return token === '+' || token === '-';
}

function appendCalculatorToken(prev: string, token: CalculatorKey): string {
  if (/^\d$/.test(token)) {
    if (prev === '0') {
      return token;
    }
    return `${prev}${token}`;
  }

  if (token === '.') {
    if (!prev || isCalculatorOperator(prev.slice(-1))) {
      return `${prev}0.`;
    }
    const lastSegment = prev.split(/[+-]/).pop() || '';
    if (lastSegment.includes('.')) {
      return prev;
    }
    return `${prev}.`;
  }

  if (isCalculatorOperator(token)) {
    if (!prev) {
      return token === '-' ? '-' : `0${token}`;
    }
    if (isCalculatorOperator(prev.slice(-1))) {
      return `${prev.slice(0, -1)}${token}`;
    }
    return `${prev}${token}`;
  }

  return prev;
}

function parseTags(raw: string) {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

function formatLocalDateTime(raw: string): string {
  const d = new Date(raw);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function suggestTags(note: string, merchantOrderNo: string, orderNo: string): string[] {
  const source = `${note} ${merchantOrderNo} ${orderNo}`.toLowerCase();
  const rules: Array<{ keyword: RegExp; tag: string }> = [
    { keyword: /(星巴克|咖啡|奶茶|茶饮)/, tag: '饮品' },
    { keyword: /(超市|便利店|盒马|永辉)/, tag: '日用品' },
    { keyword: /(地铁|公交|打车|滴滴|高铁)/, tag: '出行' },
    { keyword: /(外卖|美团|饿了么|餐)/, tag: '餐饮' },
    { keyword: /(工资|薪资|奖金)/, tag: '工资收入' },
    { keyword: /(淘宝|京东|拼多多)/, tag: '网购' }
  ];
  return rules.filter((item) => item.keyword.test(source)).map((item) => item.tag);
}

function validateAmount(
  raw: string,
  tf: TfFallback
): { ok: true; value: number } | { ok: false; message: string } {
  const normalized = raw.trim();
  if (!normalized) {
    return { ok: false, message: tf('transactions.edit.error.amountRequired', '请输入金额。') };
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return {
      ok: false,
      message: tf('transactions.edit.error.amountFormat', '金额格式不正确，仅支持最多 2 位小数。')
    };
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, message: tf('transactions.edit.error.amountPositive', '金额必须大于 0。') };
  }

  if (value > MAX_AMOUNT) {
    return {
      ok: false,
      message: tf(
        'transactions.edit.error.amountTooLarge',
        '金额过大,请输入不超过 {max} 的数值。'
      ).replace('{max}', String(MAX_AMOUNT))
    };
  }

  return { ok: true, value };
}

function validateDate(
  raw: string,
  tf: TfFallback
): { ok: true; value: string } | { ok: false; message: string } {
  if (!raw) {
    return { ok: false, message: tf('transactions.edit.error.dateRequired', '请输入日期时间。') };
  }

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) {
    return { ok: false, message: tf('transactions.edit.error.dateFormat', '日期时间格式不正确。') };
  }

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return {
      ok: false,
      message: tf('transactions.edit.error.dateInvalid', '日期时间无效，请重新输入。')
    };
  }

  if (formatLocalDateTime(date.toISOString()) !== raw) {
    return {
      ok: false,
      message: tf('transactions.edit.error.dateInvalidDetail', '日期时间无效，请检查年月日和时间。')
    };
  }

  if (raw < MIN_DATE || raw > MAX_DATE) {
    return {
      ok: false,
      message: tf(
        'transactions.edit.error.dateRange',
        '日期超出允许范围（2000-01-01 ~ 2100-12-31）。'
      )
    };
  }

  return { ok: true, value: date.toISOString() };
}

export function TransactionEditPage() {
  const tf = useTFallback();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const categories = useFinanceStore((s) => s.categories);
  const accounts = useFinanceStore((s) => s.accounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const categoryLearningRules = useFinanceStore((s) => s.categoryLearningRules);
  const recordCategoryRuleApplications = useFinanceStore((s) => s.recordCategoryRuleApplications);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const updateTransaction = useFinanceStore((s) => s.updateTransaction);
  const clearCategoryLearning = useFinanceStore((s) => s.clearCategoryLearning);
  const aiBaseUrl = useAiSettings((s) => s.baseUrl);
  const aiApiKey = useAiSettings((s) => s.apiKey);
  const aiModel = useAiSettings((s) => s.model);

  const current = useMemo(() => transactions.find((item) => item.id === id), [transactions, id]);
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const presetTypeRaw = searchParams.get('type');
  const presetType =
    presetTypeRaw === 'income' ||
    presetTypeRaw === 'expense' ||
    presetTypeRaw === 'budget' ||
    presetTypeRaw === 'repayment'
      ? presetTypeRaw
      : null;
  const quickMode = !id && searchParams.get('quick') === '1';

  const initialDraft = useMemo(
    () => (!id ? readTransactionDraft(user.ledgerUserId) : null),
    [id, user.ledgerUserId]
  );
  const draftStorageId = user.ledgerUserId;

  const [type, setType] = useState<'income' | 'expense' | 'budget' | 'repayment'>(
    current?.type ?? initialDraft?.type ?? presetType ?? 'expense'
  );
  const [categoryId, setCategoryId] = useState(
    current?.categoryId ?? initialDraft?.categoryId ?? categories[0]?.id ?? ''
  );
  const [accountId, setAccountId] = useState(
    current?.accountId ?? initialDraft?.accountId ?? accounts[0]?.id ?? ''
  );
  const [amount, setAmount] = useState(initialDraft?.amount ?? String(current?.amount ?? ''));
  const [date, setDate] = useState(() => {
    if (initialDraft?.date) return initialDraft.date;
    const raw = current?.date ?? new Date().toISOString();
    return formatLocalDateTime(raw);
  });
  const [note, setNote] = useState(initialDraft?.note ?? current?.note ?? '');
  const [tags, setTags] = useState(initialDraft?.tags ?? current?.tags.join(',') ?? '');
  const [orderNo, setOrderNo] = useState(initialDraft?.orderNo ?? current?.orderNo ?? '');
  const [merchantOrderNo, setMerchantOrderNo] = useState(
    initialDraft?.merchantOrderNo ?? current?.merchantOrderNo ?? ''
  );
  const [status, setStatus] = useState<TransactionStatus>(
    initialDraft?.status ?? current?.status ?? 'completed'
  );
  const [amountError, setAmountError] = useState('');
  const [calculatorError, setCalculatorError] = useState('');
  const [calculatorExpression, setCalculatorExpression] = useState(
    current?.amount ? String(current.amount) : '0'
  );
  const [dateError, setDateError] = useState('');
  const [learningCleared, setLearningCleared] = useState(false);
  const [formError, setFormError] = useState('');
  const [formErrorField, setFormErrorField] = useState<'' | 'category' | 'account' | 'general'>('');
  const clearFormError = () => {
    setFormError('');
    setFormErrorField('');
  };
  const [recognizing, setRecognizing] = useState(false);
  const [suggestion, setSuggestion] = useState<RecognitionSuggestion | null>(null);
  const [ruleAppliedId, setRuleAppliedId] = useState('');
  // 分类来自规则或 AI 建议时,保存不应把这次「机器选出的分类」当成用户手改来学习;
  // 与 ruleAppliedId 独立,因为改金额等会让规则失去计数资格,但分类仍不是用户手选的。
  const [categoryFromSuggestion, setCategoryFromSuggestion] = useState(false);
  // 金额区间也是规则命中条件。采用建议后金额若发生变化(含计算器键盘),
  // 之前记下的规则不再能代表最终保存的交易,不能再计入应用次数。
  useEffect(() => {
    setRuleAppliedId('');
  }, [amount]);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const recognizeRequestRef = useRef(0);
  const [draftStatus, setDraftStatus] = useState(
    initialDraft ? tf('transactions.edit.draftRestored', '已恢复未完成草稿') : ''
  );
  const [clearLearningOpen, setClearLearningOpen] = useState(false);

  const draftHasContent = Boolean(
    amount.trim() ||
    note.trim() ||
    tags.trim() ||
    orderNo.trim() ||
    merchantOrderNo.trim() ||
    type !== 'expense' ||
    categoryId !== (categories[0]?.id ?? '') ||
    accountId !== (accounts[0]?.id ?? '') ||
    status !== 'completed'
  );

  useEffect(() => {
    if (id) return;
    if (!draftHasContent) {
      clearTransactionDraft(draftStorageId);
      return;
    }
    const draft: TransactionDraft = {
      type,
      categoryId,
      accountId,
      amount,
      date,
      note,
      tags,
      orderNo,
      merchantOrderNo,
      status,
      calculatorExpression
    };
    writeTransactionDraft(draftStorageId, draft);
    setDraftStatus(tf('transactions.edit.draftSaved', '草稿已自动保存'));
  }, [
    accountId,
    amount,
    accounts,
    calculatorExpression,
    categoryId,
    categories,
    date,
    draftHasContent,
    draftStorageId,
    id,
    merchantOrderNo,
    note,
    orderNo,
    status,
    tags,
    type,
    tf
  ]);

  const suggestedTags = useMemo(
    () =>
      suggestTags(note, merchantOrderNo, orderNo).filter((tag) => !parseTags(tags).includes(tag)),
    [note, merchantOrderNo, orderNo, tags]
  );
  const aiCategoryLabelIndex = useMemo(
    () => buildCategoryLabelIndex(categories, tf('txExport.value.uncategorized', '未分类')),
    [categories, tf]
  );
  const ruleCategorySuggestion = useMemo(() => {
    if (!note.trim()) return null;
    const numericAmount = Number(amount);
    const suggestion = suggestCategoryFromRules(
      {
        type,
        note,
        merchantOrderNo,
        orderNo,
        amount: Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : undefined
      },
      categoryLearningRules ?? []
    );
    if (!suggestion || suggestion.categoryId === categoryId) return null;
    const category = categories.find((item) => item.id === suggestion.categoryId);
    if (!category) return null;
    return {
      categoryId: category.id,
      categoryName: category.name,
      token: suggestion.token,
      ruleId: suggestion.ruleId
    };
  }, [amount, categories, categoryId, categoryLearningRules, merchantOrderNo, note, orderNo, type]);

  const handleBack = useCallback(() => {
    navigate('/transactions');
  }, [navigate]);

  const recognizeMerchant = useCallback(async () => {
    const text = note.trim();
    if (!text || !aiBaseUrl || !aiModel) return;
    const requestId = recognizeRequestRef.current + 1;
    recognizeRequestRef.current = requestId;
    setRecognizing(true);
    try {
      const prompt = `请识别交易备注中的商户名称与分类，只返回 JSON：{"merchant":"", "category":"", "reason":""}。可选分类：${JSON.stringify(aiCategoryLabelIndex.labels)}。备注：${text}`;
      const res = await sendAiChat({
        baseUrl: aiBaseUrl,
        apiKey: aiApiKey,
        model: aiModel,
        messages: [{ role: 'user', text: prompt }]
      });
      const raw = extractJsonString(res?.content || '');
      if (!raw || requestId !== recognizeRequestRef.current) return;
      const parsed = JSON.parse(raw) as RecognitionSuggestion;
      if (requestId !== recognizeRequestRef.current || (!parsed?.merchant && !parsed?.category)) {
        return;
      }
      setSuggestion(parsed);
    } catch {
      // ignore suggestion failures
    } finally {
      if (requestId === recognizeRequestRef.current) {
        setRecognizing(false);
      }
    }
  }, [aiApiKey, aiBaseUrl, aiCategoryLabelIndex.labels, aiModel, note]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        clearLearningOpen ||
        document.querySelector('[aria-modal="true"], [role="menu"]')
      ) {
        return;
      }
      event.preventDefault();
      handleBack();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearLearningOpen, handleBack]);

  useEffect(() => {
    if (!quickMode || id) {
      return;
    }

    const timer = window.requestAnimationFrame(() => {
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
    });

    return () => window.cancelAnimationFrame(timer);
  }, [id, quickMode]);

  const handleAmountKeypadInput = useCallback(
    (key: CalculatorKey) => {
      if (key === 'C') {
        setCalculatorExpression('0');
        setCalculatorError('');
        setAmount('');
        if (amountError) {
          setAmountError('');
        }
        return;
      }

      if (key === 'backspace') {
        setCalculatorError('');
        setCalculatorExpression((prev) => {
          const next = prev.length <= 1 ? '0' : prev.slice(0, -1);
          if (!isCalculatorOperator(next.slice(-1))) {
            setAmount(next === '0' ? '' : next);
            if (amountError) setAmountError('');
          }
          return next;
        });
        return;
      }

      if (key === '⌫') {
        setCalculatorError('');
        setCalculatorExpression((prev) => {
          const next = prev.length <= 1 ? '0' : prev.slice(0, -1);
          if (!isCalculatorOperator(next.slice(-1))) {
            setAmount(next === '0' ? '' : next);
            if (amountError) {
              setAmountError('');
            }
          }
          return next;
        });
        return;
      }

      if (key === '=') {
        const value = evaluateExpression(calculatorExpression);
        if (value === null) {
          setCalculatorError(tf('transactions.edit.error.expression', '表达式无效，无法计算'));
          return;
        }
        const normalized = formatAmountFromNumber(value);
        setCalculatorError('');
        setCalculatorExpression(normalized || '0');
        setAmount(normalized);
        if (amountError) {
          setAmountError('');
        }
        return;
      }

      setCalculatorError('');
      setCalculatorExpression((prev) => {
        const next = appendCalculatorToken(prev, key);
        if (/^\d+(\.\d{0,2})?$/.test(next)) {
          setAmount(next === '0' ? '' : next);
          if (amountError) setAmountError('');
        }
        return next;
      });
    },
    [amountError, calculatorExpression, tf]
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAmountError('');
    setDateError('');
    setFormError('');
    setFormErrorField('');

    if (!categoryId) {
      setFormErrorField('category');
      setFormError(
        tf('transactions.edit.error.categoryRequired', '分类不能为空，请先选择或新建分类。')
      );
      document.getElementById('tx-category')?.focus();
      return;
    }

    if (!accountId) {
      setFormErrorField('account');
      setFormError(tf('transactions.edit.error.accountRequired', '请先选择账户。'));
      document.getElementById('tx-account')?.focus();
      return;
    }

    const amountResult = validateAmount(amount, tf);
    if (!amountResult.ok) {
      setAmountError(amountResult.message);
      amountInputRef.current?.focus();
      return;
    }

    const dateResult = validateDate(date, tf);
    if (!dateResult.ok) {
      setDateError(dateResult.message);
      document.getElementById('tx-date')?.focus();
      return;
    }

    const mergedTags = Array.from(
      new Set([...parseTags(tags), ...suggestTags(note, merchantOrderNo, orderNo)])
    );
    const payload = {
      type,
      categoryId,
      accountId,
      amount: amountResult.value,
      date: dateResult.value,
      note,
      tags: mergedTags,
      source: current?.source ?? 'manual',
      orderNo: orderNo.trim() || undefined,
      merchantOrderNo: merchantOrderNo.trim() || undefined,
      status
    };

    if (id) {
      // updateTransaction 会在「金额低于已退总额」等情况下抛错(守退款不变量),把原因显示在表单里。
      try {
        // 采用规则或 AI 建议得到的分类不是用户手动改分类:不能让「改分类」路径
        // 再写学习记录/累加 hitCount(规则应用计数由下面单独处理,避免双重计数)。
        updateTransaction(
          id,
          payload,
          ruleAppliedId || categoryFromSuggestion ? { skipCategoryLearning: true } : undefined
        );
      } catch (error) {
        setFormErrorField('general');
        setFormError(
          error instanceof Error
            ? error.message
            : tf('transactions.edit.error.saveFailed', '保存失败,请稍后重试。')
        );
        return;
      }
    } else {
      addTransaction(payload);
      clearTransactionDraft(draftStorageId);
    }
    if (ruleAppliedId) {
      recordCategoryRuleApplications([ruleAppliedId]);
    }
    /*
     * 保存成功后跳回列表,并把「保存了什么」交给列表页去提示。
     *
     * 这里原来只是 `navigate('/transactions')` —— 点了保存、页面跳走,没有任何反馈,
     * 用户只能自己回列表里翻找那笔改没改(失败时反而有提示:上面的 catch 会显示原因)。
     * 成功路径比失败路径还安静,是不对的。
     */
    navigate('/transactions', {
      state: {
        notice: id
          ? tf('transactions.edit.notice.updated', '已更新这笔记录。')
          : tf('transactions.edit.notice.created', '已新增这笔记录。')
      }
    });
  }

  return (
    <section className="panel transaction-edit-panel vi-page">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <button
          type="button"
          onClick={handleBack}
          aria-label={tf('transactions.edit.backAria', '返回交易列表')}
        >
          {tf('transactions.edit.back', '← 返回')}
        </button>
      </div>
      <h2>
        {id
          ? tf('transactions.edit.titleEdit', '编辑账目')
          : quickMode
            ? tf('transactions.edit.titleQuick', '秒速记账')
            : tf('transactions.edit.titleNew', '新增账目')}
      </h2>
      {!id ? (
        <small
          style={{ color: 'var(--color-text-secondary)', display: 'block', marginBottom: 10 }}
          role="status"
        >
          {draftStatus || tf('transactions.edit.draftHint', '输入内容会自动保存为草稿')}
        </small>
      ) : null}
      <form onSubmit={handleSubmit} className="transaction-edit-form">
        <div className={`transaction-edit-layout${quickMode ? ' is-quick' : ''}`}>
          <div className="transaction-edit-main">
            <section
              className="transaction-edit-group"
              aria-label={tf('transactions.edit.sections.basic', '基础信息')}
            >
              <h3>{tf('transactions.edit.sections.basic', '基础信息')}</h3>
              <div className="field">
                <label htmlFor="tx-type">{tf('transactions.table.col.type', '类型')}</label>
                <select
                  id="tx-type"
                  aria-label={tf('transactions.edit.typeAria', '交易类型')}
                  value={type}
                  onChange={(e) => {
                    setType(e.target.value as 'income' | 'expense' | 'budget' | 'repayment');
                    setRuleAppliedId('');
                  }}
                >
                  <option value="expense">{tf('transactions.table.type.expense', '支出')}</option>
                  <option value="income">{tf('transactions.table.type.income', '收入')}</option>
                  <option value="budget">{tf('transactions.table.type.budget', '预算')}</option>
                  <option value="repayment">
                    {tf('transactions.table.type.repayment', '还款')}
                  </option>
                </select>
                {/*
                  预算型的语义在 2026-11-24 定案:钱划出账户(余额减少),但**不算花掉**
                  (不计入各处支出统计)。定案依据见 shared/lib/transactionMetrics.isExpenseLike
                  的注释 —— 全项目 5 处不计入、1 处计入,所以对齐到那 5 处。

                  之前界面上只写「预算」两个字,没有任何解释,用户不可能知道它到底算不算支出。
                  这里把这个已定的语义直接说出来。
                */}
                {type === 'budget' ? (
                  <small className="muted">
                    {tf(
                      'transactions.edit.budgetHint',
                      '预算型:把钱划出账户作预留,账户余额会减少,但不计入支出统计。'
                    )}
                  </small>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="tx-category">{tf('transactions.table.col.category', '分类')}</label>
                <select
                  id="tx-category"
                  aria-label={tf('transactions.edit.categoryAria', '交易分类')}
                  aria-invalid={formErrorField === 'category' || undefined}
                  aria-describedby={formErrorField === 'category' ? 'tx-form-error' : undefined}
                  value={categoryId}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setRuleAppliedId('');
                    setCategoryFromSuggestion(false);
                    if (formErrorField === 'category') clearFormError();
                  }}
                >
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {(item.icon || '📁') + ' ' + item.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="tx-account">{tf('transactions.table.col.account', '账户')}</label>
                <select
                  id="tx-account"
                  aria-label={tf('transactions.edit.accountAria', '交易账户')}
                  aria-invalid={formErrorField === 'account' || undefined}
                  aria-describedby={formErrorField === 'account' ? 'tx-form-error' : undefined}
                  value={accountId}
                  onChange={(e) => {
                    setAccountId(e.target.value);
                    if (formErrorField === 'account') clearFormError();
                  }}
                >
                  {accounts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="tx-status">{tf('transactions.edit.statusAria', '交易状态')}</label>
                <select
                  id="tx-status"
                  aria-label={tf('transactions.edit.statusAria', '交易状态')}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                >
                  <option value="pending">
                    {tf('transactions.table.status.pending', '待处理')}
                  </option>
                  <option value="completed">
                    {tf('transactions.table.status.completed', '已完成')}
                  </option>
                  <option value="refunded">
                    {tf('transactions.table.status.refunded', '已退款')}
                  </option>
                  <option value="closed">{tf('transactions.table.status.closed', '已关闭')}</option>
                  <option value="failed">{tf('transactions.table.status.failed', '失败')}</option>
                </select>
                {/*
                  状态直接影响钱:`isBalanceAffectingStatus` 只让「已完成」「已退款」计入余额与
                  各项收支统计,「待处理」「已关闭」「失败」**不计入**。

                  在此之前界面上没有任何说明 —— 用户把一笔账改成「待处理」,它就悄悄从余额和
                  本月支出里消失了,而屏幕上没有任何提示。这里只在**选了不计入的状态**时说明,
                  避免正常记账时多一行噪声。
                */}
                {!isBalanceAffectingStatus(status) ? (
                  <small className="muted">
                    {tf(
                      'transactions.edit.statusNotCountedHint',
                      '「待处理」「已关闭」「失败」的交易只记在账上,不计入余额与收支统计。'
                    )}
                  </small>
                ) : null}
              </div>
            </section>

            <section
              className="transaction-edit-group"
              aria-label={tf(
                'transactions.edit.sections.amountTime',
                tf('transactions.edit.sections.amountTime', '金额与时间')
              )}
            >
              <h3>{tf('transactions.edit.sections.amountTime', '金额与时间')}</h3>
              <div className="field">
                <label htmlFor="tx-amount">{tf('transactions.table.col.amount', '金额')}</label>
                <input
                  id="tx-amount"
                  aria-label={tf('transactions.edit.amountAria', '交易金额')}
                  // 校验失败时把错误连到输入框上:读屏用户不会「点保存后什么都没发生」,
                  // 焦点回到金额框时能听到为什么没保存。
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? 'tx-amount-error' : undefined}
                  ref={amountInputRef}
                  value={amount}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAmount(next);
                    setCalculatorExpression(next || '0');
                    setCalculatorError('');
                    if (amountError) {
                      setAmountError('');
                    }
                  }}
                  type="text"
                  inputMode="decimal"
                  placeholder={tf(
                    'transactions.edit.amountPlaceholder',
                    tf('transactions.edit.amountPlaceholder', '例如 88.50')
                  )}
                  maxLength={16}
                />
                {amountError ? (
                  <small className="error" id="tx-amount-error" role="alert">
                    {amountError}
                  </small>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="tx-date">{tf('transactions.edit.dateTime', '日期时间')}</label>
                <input
                  id="tx-date"
                  aria-invalid={dateError ? true : undefined}
                  aria-describedby={dateError ? 'tx-date-error' : undefined}
                  aria-label={tf('transactions.edit.dateAria', '交易日期时间')}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    if (dateError) {
                      setDateError('');
                    }
                  }}
                  type="datetime-local"
                  min={MIN_DATE}
                  max={MAX_DATE}
                />
                {dateError ? (
                  <small className="error" id="tx-date-error" role="alert">
                    {dateError}
                  </small>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="tx-order-no">
                  {tf('transactions.edit.orderNoAria', '交易订单号')}
                </label>
                <input
                  id="tx-order-no"
                  aria-label={tf('transactions.edit.orderNoAria', '交易订单号')}
                  value={orderNo}
                  onChange={(e) => setOrderNo(e.target.value)}
                  placeholder={tf(
                    'transactions.edit.orderNoPlaceholder',
                    tf('transactions.edit.orderNoPlaceholder', '如：202602100001')
                  )}
                />
              </div>

              <div className="field">
                <label htmlFor="tx-merchant-order-no">
                  {tf('transactions.edit.merchantOrderNoAria', '商家订单号')}
                </label>
                <input
                  id="tx-merchant-order-no"
                  aria-label={tf(
                    'transactions.edit.merchantOrderNoAria',
                    tf('transactions.edit.merchantOrderNoAria', '商家订单号')
                  )}
                  value={merchantOrderNo}
                  onChange={(e) => setMerchantOrderNo(e.target.value)}
                  placeholder={tf(
                    'transactions.edit.merchantOrderPlaceholder',
                    tf('transactions.edit.merchantOrderPlaceholder', '如：MCH-20260210-01')
                  )}
                />
              </div>
            </section>

            <section
              className="transaction-edit-group"
              aria-label={tf(
                'transactions.edit.sections.noteTags',
                tf('transactions.edit.sections.noteTags', '备注与标签')
              )}
            >
              <h3>{tf('transactions.edit.sections.noteTags', '备注与标签')}</h3>
              <div className="field">
                <label htmlFor="tx-note">{tf('transactions.table.col.note', '备注')}</label>
                <textarea
                  id="tx-note"
                  aria-label={tf('transactions.edit.noteAria', '交易备注')}
                  placeholder={tf('transactions.edit.notePlaceholder', '例如：工作日午餐')}
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setRuleAppliedId('');
                    // 备注变了,针对旧备注识别出的商户/分类就不再适用;
                    // 同时让仍在途的旧请求失效,防止它回来后把旧建议又填上。
                    recognizeRequestRef.current += 1;
                    setSuggestion(null);
                    setRecognizing(false);
                  }}
                />
                <div className="row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => void recognizeMerchant()}
                    disabled={recognizing}
                    /* 文案在按钮上原地切换成「AI 识别中...」,焦点还停在这个按钮上;
                       aria-busy 让读屏器知道它正忙,而不是只念了个改了名字的按钮。 */
                    aria-busy={recognizing}
                  >
                    {recognizing
                      ? tf('transactions.edit.aiRecognizing', 'AI 识别中...')
                      : tf('transactions.edit.aiRecognize', 'AI 识别商户与分类')}
                  </button>
                </div>
                {ruleCategorySuggestion ? (
                  <small
                    className="transaction-edit-rule-suggestion"
                    role="status"
                    aria-live="polite"
                  >
                    <span>
                      {tf(
                        'transactions.edit.ruleSuggestion',
                        '规则建议：{category}（命中“{token}”）'
                      )
                        .replace('{category}', ruleCategorySuggestion.categoryName)
                        .replace('{token}', ruleCategorySuggestion.token)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryId(ruleCategorySuggestion.categoryId);
                        setRuleAppliedId(ruleCategorySuggestion.ruleId);
                        setCategoryFromSuggestion(true);
                      }}
                    >
                      {tf('transactions.edit.ruleApply', '使用')}
                    </button>
                  </small>
                ) : null}
                {suggestion ? (
                  <small>
                    {tf('transactions.edit.suggestionPrefix', '建议:商户「')}
                    {suggestion.merchant || tf('transactions.edit.unrecognized', '未识别')}
                    {tf('transactions.edit.suggestionMiddle', '」\uFF0C分类「')}
                    {suggestion.category || tf('transactions.edit.unrecognized', '未识别')}
                    {tf('transactions.edit.suggestionSuffix', '」。')}
                    <button
                      type="button"
                      onClick={() => {
                        // AI 建议可能改写备注或分类;它一旦被采用,之前点过的
                        // 规则建议就不再代表最终保存结果,不能再计为规则应用。
                        setRuleAppliedId('');
                        if (suggestion.merchant) {
                          setNote((prev) =>
                            prev.includes(suggestion.merchant)
                              ? prev
                              : `${suggestion.merchant} ${prev}`.trim()
                          );
                        }
                        if (suggestion.category) {
                          const rawCategory = suggestion.category.trim();
                          const normalizedCategory = rawCategory.replace(/\s*\/\s*/g, ' / ');
                          const matchedId =
                            aiCategoryLabelIndex.labelToId.get(rawCategory) ??
                            aiCategoryLabelIndex.labelToId.get(normalizedCategory);
                          if (matchedId) {
                            setCategoryId(matchedId);
                            setCategoryFromSuggestion(true);
                          }
                        }
                      }}
                    >
                      {tf('transactions.edit.applySuggestion', '应用建议')}
                    </button>
                  </small>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor="tx-tags">
                  {tf('transactions.edit.tagsLabel', '标签（逗号分隔）')}
                </label>
                <input
                  id="tx-tags"
                  aria-label={tf('transactions.edit.tagsAria', '交易标签')}
                  placeholder={tf('transactions.edit.tagsPlaceholder', '如：餐饮\uFF0C工作日')}
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                />
                {suggestedTags.length > 0 ? (
                  <small style={{ color: 'var(--color-text-secondary)' }}>
                    {tf('transactions.edit.autoSuggestion', '自动建议:')}
                    {suggestedTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className="tag-count-chip"
                        onClick={() => setTags((prev) => [...parseTags(prev), tag].join(','))}
                        style={{ marginLeft: 6 }}
                      >
                        {tag}
                      </button>
                    ))}
                  </small>
                ) : null}
              </div>
            </section>

            {formError ? (
              <p id="tx-form-error" className="error" role="alert">
                {formError}
              </p>
            ) : null}

            <button className="primary transaction-edit-save" type="submit">
              {tf('common.save', '保存')}
            </button>
          </div>

          {!quickMode ? (
            <aside
              className="transaction-edit-keypad-panel"
              aria-label={tf('transactions.edit.keypadPanelAria', '金额快捷输入')}
            >
              <div className="transaction-edit-keypad-sticky">
                <small className="transaction-edit-keypad-title">
                  {tf('transactions.edit.keypadTitle', '金额辅助键盘（加减）')}
                </small>
                <div
                  className="transaction-edit-calculator-screen mono-inline"
                  aria-live="polite"
                  aria-describedby={calculatorError ? 'tx-calculator-error' : undefined}
                >
                  {calculatorExpression}
                </div>
                {calculatorError ? (
                  <small id="tx-calculator-error" className="error" role="alert">
                    {calculatorError}
                  </small>
                ) : null}
                <div className="quick-add-amount-display transaction-edit-amount-display">
                  {tf('transactions.edit.currentAmount', '当前金额:')}¥{amount || '0'}
                </div>
                <AmountKeypad
                  className="transaction-edit-keypad"
                  label={tf('transactions.edit.keypadAria', '金额计算器键盘')}
                  onKey={(key) => handleAmountKeypadInput(key === 'clear' ? 'C' : key)}
                />
              </div>
            </aside>
          ) : null}
        </div>
      </form>

      <section
        style={{ marginTop: 16, borderTop: '1px solid var(--color-border)', paddingTop: 12 }}
        aria-label={tf(
          'transactions.edit.categoryLearning',
          tf('transactions.edit.categoryLearning', '分类学习')
        )}
      >
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <strong>{tf('transactions.edit.categoryLearning', '分类学习')}</strong>
          <button
            type="button"
            onClick={() => {
              setClearLearningOpen(true);
            }}
          >
            {tf('transactions.edit.clearLearning', '清空历史学习记录')}
          </button>
        </div>
        <small style={{ color: 'var(--color-text-secondary)' }}>
          {tf(
            'transactions.edit.categoryLearningPaused',
            '自动推荐已暂停，仍可手动选择分类或使用 AI 重新分类。'
          )}
        </small>
        {learningCleared ? (
          <small style={{ color: 'var(--color-text-secondary)', display: 'block' }} role="status">
            {tf('transactions.edit.learningCleared', '已清空历史学习记录。')}
          </small>
        ) : null}
      </section>
      <ConfirmDialog
        open={clearLearningOpen}
        title={tf('transactions.edit.clearLearningTitle', '清空分类学习记录？')}
        description={tf(
          'transactions.edit.clearLearningDescription',
          '这会删除已保存的分类学习规则，之后需要重新建立。'
        )}
        confirmText={tf('transactions.edit.clearLearningConfirm', '清空记录')}
        danger
        onCancel={() => setClearLearningOpen(false)}
        onConfirm={() => {
          clearCategoryLearning();
          setClearLearningOpen(false);
          setLearningCleared(true);
        }}
      />
    </section>
  );
}
