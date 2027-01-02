import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { getDateLocale } from '../../shared/lib/i18nDate';
import { CircleAlert, CircleCheck, FlaskConical, PlugZap, RefreshCw, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { GlobalMemoryPage } from '../global-memory/GlobalMemoryPage';
import { AssistantSkillsPanel } from './AssistantSkillsPanel';
import { fetchEmbeddings, fetchRerank } from '../../features/assistant/api/openaiEmbeddingClient';
import { fetchAiModels, sendAiChat } from '../../features/assistant/api/openaiCompatibleClient';
import { useAuth } from '../../features/auth/ui/authContext';
import { useDemoMode } from '../../features/auth/ui/demoMode';
import {
  changeAccountPassword,
  verifyAccountPassword,
  getAccountSessions,
  revokeAccountSession,
  revokeOtherAccountSessions,
  type AuthSession
} from '../../shared/api/authClient';
import {
  getRelationalDataStatus,
  resetRelationalData,
  type RelationalDataStatus
} from '../../shared/api/relationalDataClient';
import { CIRCLE_USER_ICON_URL, MONITOR_ICON_URL } from '../../shared/config/brandAssets';
import {
  chatPresets,
  resolveEmbeddingChannel,
  JINA_URL,
  JINA_EMBED,
  JINA_RERANK,
  getAiModelDisplayLabel,
  mergeAiModelOptions
} from '../../shared/config/aiModels';
import { useAiSettings } from '../../shared/store/useAiSettings';
import { useAppPreferences } from '../../shared/store/useAppPreferences';
import {
  LEDGER_BASE_CURRENCIES,
  setBaseCurrency as applyBaseCurrency,
  type LedgerBaseCurrency
} from '../../shared/lib/format';
import { useFinanceStore } from '../../shared/store/useFinanceStore';
import { useGlobalMemoryStore } from '../../shared/store/useGlobalMemoryStore';
import { useSmartBudgetStore } from '../../shared/store/useSmartBudgetStore';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { PasswordInput } from '../../shared/ui/PasswordInput';
import { PasskeyPanel } from '../../features/auth/ui/PasskeyPanel';
import { Toast } from '../../shared/ui/Toast';
import { AiModelFamilyIcon, AiProviderIcon, GenericModelIcon } from '../../shared/ui/brandIcons';
import { resolveAiModelFamily, type AiProviderKey } from '../../shared/ui/brandIconResolvers';
import { WebSearchSettingsPanel } from './WebSearchSettingsPanel';

const AI_PROVIDER_PRESETS: Array<{
  value: string;
  label?: string;
  labelKey?: string;
  provider: AiProviderKey;
}> = [
  { value: 'https://ai.shuaihong.fun/v1', label: 'SH API', provider: 'sh' },
  { value: 'https://api.openai.com/v1', label: 'OpenAI', provider: 'openai' },
  {
    value: 'https://generativelanguage.googleapis.com/v1beta/openai',
    label: 'Gemini',
    provider: 'gemini'
  },
  { value: 'https://api.deepseek.com/v1', label: 'DeepSeek', provider: 'deepseek' },
  { value: 'https://openrouter.ai/api/v1', label: 'OpenRouter', provider: 'openrouter' },
  {
    value: 'https://api.siliconflow.cn/v1',
    labelKey: 'settings.providerPreset.siliconflow',
    provider: 'siliconflow'
  }
];

const EMBEDDING_MODEL_PRESETS = [
  JINA_EMBED,
  'jina-embeddings-v5-text-nano',
  'jina-embeddings-v5-omni-small',
  'jina-embeddings-v5-omni-nano',
  'jina-embeddings-v4',
  'jina-embeddings-v3',
  'text-embedding-3-small',
  'text-embedding-3-large',
  'text-embedding-v4',
  'bge-m3',
  'gte-Qwen2-7B-instruct'
];

const RERANK_MODEL_PRESETS = [
  JINA_RERANK,
  'jina-reranker-v3',
  'jina-reranker-m0',
  'jina-reranker-v2-base-multilingual',
  'bge-reranker-v2-m3',
  'bge-reranker-large',
  'gte-rerank-v2',
  'cohere-rerank-3.5'
];

const EMBEDDING_MODEL_KEYWORDS = [
  'embedding',
  'embeddings',
  'bge',
  'gte',
  'jina',
  'e5',
  'm3'
] as const;

function isLikelyEmbeddingModelName(modelId: string): boolean {
  const value = modelId.trim().toLowerCase();
  if (!value) return false;
  if (value.includes('rerank')) return false;
  return EMBEDDING_MODEL_KEYWORDS.some((keyword) => value.includes(keyword));
}

function buildEmbeddingModelCandidates(remoteModels: string[]): string[] {
  return mergeAiModelOptions(
    '',
    EMBEDDING_MODEL_PRESETS,
    remoteModels.filter(isLikelyEmbeddingModelName)
  );
}

function getEmbeddingModelValidationMessage(modelId: string, candidates: string[]): string {
  const value = modelId.trim();
  if (!value) return 'settings.embeddingChannel.validation.empty';
  if (/\s{2,}/.test(value)) return 'settings.embeddingChannel.validation.spaces';
  if (/[^\w./:-]/.test(value)) return 'settings.embeddingChannel.validation.characters';
  if (candidates.includes(value)) return '';
  if (!isLikelyEmbeddingModelName(value)) {
    return 'settings.embeddingChannel.validation.uncommon';
  }
  return 'settings.embeddingChannel.validation.notInList';
}

function normalizeProviderBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function formatAccountSessionTime(value: string | null, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
}

type StatusMessage =
  | { key: string; params?: Record<string, unknown>; messageKey?: string }
  | { text: string }
  | null;

function resolveStatusMessage(
  message: StatusMessage,
  t: (key: string, params?: Record<string, unknown>) => string
): string {
  if (!message) return '';
  if ('text' in message) return message.text;
  const params = message.messageKey
    ? { ...message.params, message: t(message.messageKey) }
    : message.params;
  return t(message.key, params);
}

interface ModelSelectorProps {
  label: string;
  hint: string;
  value: string;
  presets: string[];
  onChange: (value: string) => void;
}

interface SettingsPageProps {
  initialWorkspace?: 'memory' | 'skills';
  variant?: 'page' | 'overlay';
  onClose?: () => void;
  reloadPage?: () => void;
}

type SettingsWorkspace =
  | 'memory'
  | 'skills'
  | 'preferences'
  | 'account'
  | 'data'
  | 'openai'
  | 'tavily'
  | 'embedding'
  | 'advanced';

const SETTINGS_WORKSPACES: Array<{ value: SettingsWorkspace; labelKey: string }> = [
  { value: 'preferences', labelKey: 'settings.workspaces.preferences' },
  { value: 'account', labelKey: 'settings.workspaces.account' },
  { value: 'memory', labelKey: 'nav.globalMemory' },
  { value: 'skills', labelKey: 'skills.title' },
  { value: 'data', labelKey: 'settings.workspaces.data' },
  { value: 'openai', labelKey: 'settings.workspaces.openai' },
  { value: 'tavily', labelKey: 'settings.workspaces.tavily' },
  { value: 'embedding', labelKey: 'settings.workspaces.embedding' },
  { value: 'advanced', labelKey: 'settings.workspaces.advanced' }
];

/** 可选主题色;与 shared/types/app.ts 的 AppAccentTheme 一一对应。 */
const ACCENT_THEMES = ['amber', 'blue', 'emerald', 'violet', 'rose', 'aurora'] as const;

/** 「默认打开页面」的可选项;空路径代表首页。与路由表保持一致,不要在这里写不存在的路径。 */
const LANDING_OPTIONS: Array<{ path: string; labelKey: string }> = [
  { path: '', labelKey: 'settings.preferences.landingHome' },
  { path: '/transactions', labelKey: 'nav.transactions' },
  { path: '/financial-analysis', labelKey: 'nav.financialAnalysis' },
  { path: '/assistant', labelKey: 'nav.assistant' },
  { path: '/smart-budget', labelKey: 'nav.smartBudget' },
  { path: '/investments', labelKey: 'nav.investments' },
  { path: '/repayment-management', labelKey: 'nav.repayment' },
  { path: '/balance-changes', labelKey: 'nav.balanceChanges' }
];

/** 币种的中文名(与 format.ts 里支持的短符号表一一对应)。 */
const CURRENCY_LABELS: Record<string, string> = {
  CNY: '人民币',
  USD: '美元',
  EUR: '欧元',
  HKD: '港币',
  JPY: '日元',
  GBP: '英镑',
  KRW: '韩元',
  SGD: '新加坡元',
  AUD: '澳元',
  CAD: '加元',
  CHF: '瑞士法郎',
  TWD: '新台币'
};

const DATA_COUNT_KEYS = [
  'accounts',
  'categories',
  'transactions',
  'subscriptions',
  'debts',
  'investment_positions',
  'investment_watchlists'
] as const;

function getProviderPresetLabel(
  preset: { label?: string; labelKey?: string },
  t: (key: string) => string
): string {
  if (preset.label) return preset.label;
  return preset.labelKey ? t(preset.labelKey) : '';
}

function ModelSelector({ label, hint, value, presets, onChange }: ModelSelectorProps) {
  const options = useMemo(() => mergeAiModelOptions(value, presets), [value, presets]);
  const listId = useId();

  return (
    <div className="field settings-model-field">
      <label>{label}</label>
      <small>{hint}</small>
      <div className="settings-model-select-row">
        <span className="settings-model-input-shell">
          <span className="settings-model-input-icon" aria-hidden="true">
            <AiModelFamilyIcon
              family={resolveAiModelFamily(value)}
              className="settings-model-glyph"
            />
          </span>
          <input
            type="text"
            list={listId}
            value={value}
            placeholder={getAiModelDisplayLabel(presets[0] ?? '')}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
        <datalist id={listId}>
          {options.map((item) => (
            <option key={item} value={item} label={getAiModelDisplayLabel(item)} />
          ))}
        </datalist>
      </div>
    </div>
  );
}

export function SettingsPage({
  initialWorkspace,
  variant = 'page',
  onClose,
  reloadPage = () => window.location.reload()
}: SettingsPageProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, updateProfile } = useAuth();
  const { isDemo } = useDemoMode();
  const settingsFieldId = useId();
  // 偏好里的两项:默认打开页面(仅本地)与本位币(随账本同步)
  const defaultLandingPath = useAppPreferences((state) => state.defaultLandingPath);
  const dashboardDensity = useAppPreferences((state) => state.dashboardDensity);
  const setDashboardDensity = useAppPreferences((state) => state.setDashboardDensity);
  const setDefaultLandingPath = useAppPreferences((state) => state.setDefaultLandingPath);
  const baseCurrency = useAppPreferences((state) => state.baseCurrency);
  const accentTheme = useAppPreferences((state) => state.accentTheme);
  const setAccentTheme = useAppPreferences((state) => state.setAccentTheme);
  const setBaseCurrencyPreference = useAppPreferences((state) => state.setBaseCurrency);
  // 改完立刻让格式化模块用上新符号(store 的订阅也会同步,这里是为了同帧生效)
  const handleBaseCurrencyChange = (code: LedgerBaseCurrency) => {
    setBaseCurrencyPreference(code);
    applyBaseCurrency(code);
  };

  const baseUrl = useAiSettings((s) => s.baseUrl);
  const apiKey = useAiSettings((s) => s.apiKey);
  const model = useAiSettings((s) => s.model);
  const embeddingModel = useAiSettings((s) => s.embeddingModel);
  const enableEmbeddingModel = useAiSettings((s) => s.enableEmbeddingModel);
  const embeddingChannel = useAiSettings((s) => s.embedding);
  const rerankModel = useAiSettings((s) => s.rerankModel);
  const enableRerankModel = useAiSettings((s) => s.enableRerankModel);
  const rememberApiKey = useAiSettings((s) => s.rememberApiKey);
  const setBaseUrl = useAiSettings((s) => s.setBaseUrl);
  const setApiKey = useAiSettings((s) => s.setApiKey);
  const setRememberApiKey = useAiSettings((s) => s.setRememberApiKey);
  const setModel = useAiSettings((s) => s.setModel);
  const setEmbeddingModel = useAiSettings((s) => s.setEmbeddingModel);
  const setEnableEmbeddingModel = useAiSettings((s) => s.setEnableEmbeddingModel);
  const setEmbeddingChannel = useAiSettings((s) => s.setEmbedding);
  const setRerankModel = useAiSettings((s) => s.setRerankModel);
  const setEnableRerankModel = useAiSettings((s) => s.setEnableRerankModel);
  const showEmbeddingDebug = useAiSettings((s) => s.showEmbeddingDebug);
  const showEmbeddingSummary = useAiSettings((s) => s.showEmbeddingSummary);
  const bulkRecategorizeConcurrency = useAiSettings((s) => s.bulkRecategorizeConcurrency);
  const setShowEmbeddingDebug = useAiSettings((s) => s.setShowEmbeddingDebug);
  const setShowEmbeddingSummary = useAiSettings((s) => s.setShowEmbeddingSummary);
  const setBulkRecategorizeConcurrency = useAiSettings((s) => s.setBulkRecategorizeConcurrency);

  const currentLanguage = getDateLocale(i18n.resolvedLanguage);
  const [activeWorkspace, setActiveWorkspace] = useState<SettingsWorkspace>(
    initialWorkspace ?? (isDemo ? 'preferences' : 'account')
  );

  /* 演示态不提供账号/数据管理,也不发出那些账号/数据库请求。 */
  const availableWorkspaces = useMemo(
    () =>
      isDemo
        ? SETTINGS_WORKSPACES.filter(
            (workspace) => workspace.value !== 'account' && workspace.value !== 'data'
          )
        : SETTINGS_WORKSPACES,
    [isDemo]
  );

  /**
   * 设置工作区的标签页键盘导航(ARIA Tabs 自动激活模式):
   * ←/→ 或 ↑/↓ 循环切换,Home/End 到首尾;选中项是唯一 Tab 停靠点(tabIndex=0)。
   * 以前这些标签只能逐个 Tab 或鼠标点,方向键完全没反应。
   */
  const handleWorkspaceTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const count = availableWorkspaces.length;
    if (count === 0) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % count;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      nextIndex = (index - 1 + count) % count;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = count - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const next = availableWorkspaces[nextIndex];
    setActiveWorkspace(next.value);
    document.getElementById(`settings-tab-${next.value}`)?.focus();
  };

  useEffect(() => {
    if (isDemo && (activeWorkspace === 'account' || activeWorkspace === 'data')) {
      setActiveWorkspace('preferences');
    }
  }, [activeWorkspace, isDemo]);
  const [toastVisible, setToastVisible] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [profileStatus, setProfileStatus] = useState<StatusMessage>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<StatusMessage>(null);
  const [passwordStatusTone, setPasswordStatusTone] = useState<'error' | 'success' | ''>('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordVerified, setPasswordVerified] = useState(false);
  const [passwordVerifying, setPasswordVerifying] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<StatusMessage>(null);
  const [sessionSaving, setSessionSaving] = useState(false);
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<StatusMessage>(null);
  const [dataStatus, setDataStatus] = useState<RelationalDataStatus | null>(null);
  const [dataStatusLoading, setDataStatusLoading] = useState(false);
  const [dataStatusError, setDataStatusError] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [embeddingTestStatus, setEmbeddingTestStatus] = useState<{
    loading: boolean;
    ok: boolean;
    message: StatusMessage;
  }>({ loading: false, ok: false, message: null });
  const [modelFetchStatus, setModelFetchStatus] = useState<{
    loading: boolean;
    ok: boolean;
    message: StatusMessage;
    models: string[];
  }>({ loading: false, ok: false, message: null, models: [] });
  const [modelTestStatus, setModelTestStatus] = useState<{
    loading: boolean;
    ok: boolean;
    message: StatusMessage;
  }>({ loading: false, ok: false, message: null });
  const modelFetchRequestRef = useRef(0);
  const modelTestRequestRef = useRef(0);
  const embeddingTestRequestRef = useRef(0);
  const embeddingModelCandidates = useMemo(() => buildEmbeddingModelCandidates([]), []);
  const embeddingChannelModelValidation = useMemo(
    () => getEmbeddingModelValidationMessage(embeddingChannel.model, embeddingModelCandidates),
    [embeddingChannel.model, embeddingModelCandidates]
  );

  const embeddingOverrideActive =
    Boolean(embeddingChannel.enabled) &&
    Boolean(
      embeddingChannel.baseUrl.trim() ||
      embeddingChannel.apiKey.trim() ||
      embeddingChannel.model.trim()
    );
  const selectedProviderPreset = useMemo(
    () =>
      AI_PROVIDER_PRESETS.find(
        (item) => normalizeProviderBaseUrl(item.value) === normalizeProviderBaseUrl(baseUrl)
      ) || null,
    [baseUrl]
  );
  const providerPresetValue = selectedProviderPreset?.value || (baseUrl.trim() ? '__custom__' : '');
  const providerSummary = selectedProviderPreset
    ? t('settings.provider.selected', {
        name: getProviderPresetLabel(selectedProviderPreset, t)
      })
    : baseUrl.trim()
      ? t('settings.provider.custom')
      : t('settings.provider.choose');
  const modelOptions = useMemo(
    () => mergeAiModelOptions(model, chatPresets(baseUrl), modelFetchStatus.models),
    [baseUrl, model, modelFetchStatus.models]
  );
  const modelDisplayLabel = model.trim() ? getAiModelDisplayLabel(model) : '';
  const hasDistinctModelDisplayLabel = Boolean(modelDisplayLabel) && modelDisplayLabel !== model;
  const remoteModelCount = modelFetchStatus.models.length;
  const presetModelCount = chatPresets(baseUrl).length;
  const modelPickerSummary =
    remoteModelCount > 0
      ? t(
          remoteModelCount === 1
            ? 'settings.openai.currentModel.remoteOptionsOne'
            : 'settings.openai.currentModel.remoteOptions',
          { count: remoteModelCount }
        )
      : t(
          presetModelCount === 1
            ? 'settings.openai.currentModel.presetOptionsOne'
            : 'settings.openai.currentModel.presetOptions',
          { count: presetModelCount }
        );
  const embeddingPanelHasContent = Boolean(
    embeddingChannel.enabled ||
    embeddingChannel.baseUrl.trim() ||
    embeddingChannel.apiKey.trim() ||
    embeddingChannel.model.trim()
  );
  const embeddingPanelStatus = embeddingOverrideActive
    ? t('settings.embeddingChannel.statusOverride')
    : embeddingChannel.enabled
      ? t('settings.embeddingChannel.statusEnabled')
      : t('settings.embeddingChannel.statusDisabled');
  const {
    baseUrl: embeddingEffectiveBaseUrl,
    model: embeddingEffectiveModel,
    apiKey: embeddingEffectiveKey
  } = resolveEmbeddingChannel({ baseUrl, apiKey }, embeddingModel, embeddingChannel);
  const [embeddingPanelExpanded, setEmbeddingPanelExpanded] = useState(embeddingPanelHasContent);
  const embeddingPanelToggleText = embeddingPanelExpanded
    ? t('settings.embeddingChannel.collapse')
    : t('settings.embeddingChannel.expand');
  const embeddingTestSnapshotKey = useMemo(
    () =>
      JSON.stringify({
        enabled: embeddingChannel.enabled,
        baseUrl: embeddingEffectiveBaseUrl.trim(),
        model: embeddingEffectiveModel.trim(),
        apiKey: embeddingEffectiveKey,
        enableRerankModel,
        rerankModel
      }),
    [
      embeddingChannel.enabled,
      embeddingEffectiveBaseUrl,
      embeddingEffectiveModel,
      embeddingEffectiveKey,
      enableRerankModel,
      rerankModel
    ]
  );
  useEffect(() => {
    // 嵌入配置变化后,旧配置发起的连接测试结果不再对应当前设置。
    embeddingTestRequestRef.current += 1;
    setEmbeddingTestStatus({ loading: false, ok: false, message: null });
  }, [embeddingTestSnapshotKey]);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSaveToast = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      setToastVisible(true);
    }, 260);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setDisplayName(user.displayName);
  }, [user.displayName]);

  const loadAccountSessions = useCallback(async () => {
    try {
      setSessionsLoading(true);
      setSessionsError(null);
      const result = await getAccountSessions();
      setSessions(result.sessions);
    } catch (error) {
      setSessionsError(
        error instanceof Error
          ? { text: error.message }
          : { key: 'settings.account.sessionsLoadFailed' }
      );
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isDemo) return;
    void loadAccountSessions();
  }, [isDemo, loadAccountSessions, user.id]);

  const loadDataStatus = useCallback(async () => {
    try {
      setDataStatusLoading(true);
      setDataStatusError('');
      setDataStatus(await getRelationalDataStatus());
    } catch (error) {
      setDataStatusError(
        error instanceof Error ? error.message : '读取数据库状态失败,请稍后重试。'
      );
    } finally {
      setDataStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isDemo || activeWorkspace !== 'data') return;
    void loadDataStatus();
  }, [activeWorkspace, isDemo, loadDataStatus]);

  const handleResetDatabase = async () => {
    if (resetting) return;
    try {
      setResetting(true);
      setResetError('');
      await resetRelationalData();
      setResetConfirmOpen(false);
      // 服务端已清空后,把本地缓存也一起清掉,否则刷新时本地旧账本会被重新同步回去。
      useFinanceStore.persist.clearStorage();
      useAppPreferences.persist.clearStorage();
      useGlobalMemoryStore.persist.clearStorage();
      useSmartBudgetStore.persist.clearStorage();
      reloadPage();
    } catch (error) {
      setResetConfirmOpen(false);
      setResetError(error instanceof Error ? error.message : '重置数据库失败,请稍后重试。');
      setResetting(false);
    }
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setProfileSaving(true);
      setProfileStatus(null);
      const updatedUser = await updateProfile({ displayName });
      setDisplayName(updatedUser.displayName);
      setProfileStatus({ key: 'settings.account.profileSaved' });
    } catch (error) {
      setProfileStatus(
        error instanceof Error
          ? { text: error.message }
          : { key: 'settings.account.profileSaveFailed' }
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!passwordVerified) {
      try {
        setPasswordVerifying(true);
        setPasswordStatusTone('');
        setPasswordStatus({ key: 'settings.account.verifyingPassword' });
        await verifyAccountPassword({ currentPassword });
        setPasswordVerified(true);
        setPasswordStatusTone('success');
        setPasswordStatus({ key: 'settings.account.passwordVerified' });
      } catch (error) {
        setPasswordStatusTone('error');
        setPasswordStatus(
          error instanceof Error
            ? { text: error.message }
            : { key: 'settings.account.passwordVerifyFailed' }
        );
      } finally {
        setPasswordVerifying(false);
      }
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatusTone('error');
      setPasswordStatus({ key: 'settings.account.passwordMismatch' });
      return;
    }
    try {
      setPasswordSaving(true);
      setPasswordStatusTone('');
      setPasswordStatus(null);
      await changeAccountPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordVerified(false);
      setPasswordStatusTone('success');
      setPasswordStatus({ key: 'settings.account.passwordUpdated' });
    } catch (error) {
      setPasswordStatusTone('error');
      setPasswordStatus(
        error instanceof Error
          ? { text: error.message }
          : { key: 'settings.account.passwordChangeFailed' }
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      setSessionSaving(true);
      setSessionStatus(null);
      await revokeOtherAccountSessions();
      setSessionStatus({ key: 'settings.account.othersRevoked' });
      await loadAccountSessions();
    } catch (error) {
      setSessionStatus(
        error instanceof Error
          ? { text: error.message }
          : { key: 'settings.account.revokeOthersFailed' }
      );
    } finally {
      setSessionSaving(false);
    }
  };

  const handleRevokeSession = async (session: AuthSession) => {
    try {
      setSessionSaving(true);
      setSessionStatus(null);
      await revokeAccountSession(session.id);
      setSessionStatus({
        key: 'settings.account.sessionRevoked',
        params: { device: session.deviceName }
      });
      await loadAccountSessions();
    } catch (error) {
      setSessionStatus(
        error instanceof Error ? { text: error.message } : { key: 'settings.account.revokeFailed' }
      );
    } finally {
      setSessionSaving(false);
    }
  };

  const handleTestEmbeddingChannel = useCallback(async () => {
    const effectiveBaseUrl = embeddingEffectiveBaseUrl;
    const effectiveApiKey = embeddingEffectiveKey;
    const effectiveModel = embeddingEffectiveModel;

    if (!effectiveBaseUrl.trim()) {
      setEmbeddingTestStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.embeddingChannel.test.missingBaseUrl' }
      });
      return;
    }
    if (!effectiveModel.trim()) {
      setEmbeddingTestStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.embeddingChannel.test.missingModel' }
      });
      return;
    }
    const modelValidationMessage = getEmbeddingModelValidationMessage(
      effectiveModel,
      embeddingModelCandidates
    );
    if (modelValidationMessage) {
      setEmbeddingTestStatus({
        loading: false,
        ok: false,
        message: {
          key: 'settings.embeddingChannel.test.validationFailed',
          messageKey: modelValidationMessage
        }
      });
      return;
    }
    if (!effectiveApiKey.trim()) {
      setEmbeddingTestStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.embeddingChannel.test.missingApiKey' }
      });
      return;
    }

    const startedAt = performance.now();
    setEmbeddingTestStatus({
      loading: true,
      ok: false,
      message: { key: 'settings.embeddingChannel.test.testing' }
    });
    const requestId = embeddingTestRequestRef.current + 1;
    embeddingTestRequestRef.current = requestId;
    try {
      const vectors = await fetchEmbeddings({
        baseUrl: effectiveBaseUrl,
        apiKey: effectiveApiKey,
        model: effectiveModel,
        inputs: ['ledgerflow embedding test']
      });
      if (embeddingTestRequestRef.current !== requestId) return;
      const testRank = enableRerankModel && rerankModel.startsWith('jina-reranker-');
      if (testRank)
        await fetchRerank({
          baseUrl: effectiveBaseUrl,
          apiKey: effectiveApiKey,
          model: rerankModel,
          query: 'coffee',
          documents: ['coffee', 'train'],
          topN: 1
        });
      if (embeddingTestRequestRef.current !== requestId) return;
      const latencyMs = Math.round(performance.now() - startedAt);
      const dim = Array.isArray(vectors?.[0]) ? vectors[0].length : 0;
      if (dim <= 0) {
        setEmbeddingTestStatus({
          loading: false,
          ok: false,
          message: {
            key: 'settings.embeddingChannel.test.emptyVector',
            params: { baseUrl: effectiveBaseUrl, model: effectiveModel }
          }
        });
        return;
      }
      setEmbeddingTestStatus({
        loading: false,
        ok: true,
        message: {
          key: 'settings.embeddingChannel.test.success',
          params: {
            dim,
            latency: latencyMs,
            baseUrl: effectiveBaseUrl,
            model: testRank ? effectiveModel + ' + ' + rerankModel : effectiveModel
          }
        }
      });
    } catch (error) {
      if (embeddingTestRequestRef.current !== requestId) return;
      const detail = error instanceof Error ? error.message : '';
      setEmbeddingTestStatus({
        loading: false,
        ok: false,
        message: detail
          ? { key: 'settings.embeddingChannel.test.failed', params: { detail } }
          : { key: 'settings.embeddingChannel.test.unknownError' }
      });
    }
  }, [
    embeddingEffectiveKey,
    embeddingEffectiveBaseUrl,
    embeddingEffectiveModel,
    embeddingModelCandidates,
    enableRerankModel,
    rerankModel
  ]);
  const handleFetchModels = useCallback(async () => {
    if (!baseUrl.trim()) {
      setModelFetchStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.openai.fetchModels.missingBaseUrl' },
        models: []
      });
      return;
    }
    setModelFetchStatus({
      loading: true,
      ok: false,
      message: { key: 'settings.openai.fetchModels.loading' },
      models: []
    });
    const requestId = modelFetchRequestRef.current + 1;
    modelFetchRequestRef.current = requestId;
    try {
      const models = await fetchAiModels(baseUrl.trim(), apiKey.trim() || undefined);
      if (requestId !== modelFetchRequestRef.current) return;
      setModelFetchStatus({
        loading: false,
        ok: true,
        message: {
          key:
            models.length === 1
              ? 'settings.openai.fetchModels.successOne'
              : 'settings.openai.fetchModels.success',
          params: { count: models.length }
        },
        models
      });
    } catch (error) {
      if (requestId !== modelFetchRequestRef.current) return;
      const detail = error instanceof Error ? error.message : '';
      setModelFetchStatus({
        loading: false,
        ok: false,
        message: detail
          ? { key: 'settings.openai.fetchModels.failed', params: { detail } }
          : { key: 'settings.openai.fetchModels.unknownError' },
        models: []
      });
    }
  }, [apiKey, baseUrl]);
  const handleTestModel = useCallback(async () => {
    if (!baseUrl.trim()) {
      setModelTestStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.openai.testModel.missingBaseUrl' }
      });
      return;
    }
    if (!model.trim()) {
      setModelTestStatus({
        loading: false,
        ok: false,
        message: { key: 'settings.openai.testModel.missingModel' }
      });
      return;
    }
    setModelTestStatus({
      loading: true,
      ok: false,
      message: { key: 'settings.openai.testModel.testing' }
    });
    const requestId = modelTestRequestRef.current + 1;
    modelTestRequestRef.current = requestId;
    try {
      const result = await sendAiChat({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
        model: model.trim(),
        messages: [{ role: 'user', text: 'Hi' }]
      });
      if (requestId !== modelTestRequestRef.current) return;
      setModelTestStatus({
        loading: false,
        ok: true,
        message: {
          key: 'settings.openai.testModel.success',
          params: { model: model.trim(), reply: result.content.slice(0, 80) }
        }
      });
    } catch (error) {
      if (requestId !== modelTestRequestRef.current) return;
      const detail = error instanceof Error ? error.message : '';
      setModelTestStatus({
        loading: false,
        ok: false,
        message: detail
          ? { key: 'settings.openai.testModel.failed', params: { detail } }
          : { key: 'settings.openai.testModel.unknownError' }
      });
    }
  }, [apiKey, baseUrl, model]);
  const handleSelectModel = (setter: (value: string) => void, value: string) => {
    setter(value.trim());
    showSaveToast();
  };
  const resetModelDiagnostics = () => {
    // 地址/密钥/模型变了,旧配置发起的拉取与连通性测试结果都作废。
    modelFetchRequestRef.current += 1;
    modelTestRequestRef.current += 1;
    setModelFetchStatus({ loading: false, ok: false, message: null, models: [] });
    setModelTestStatus({ loading: false, ok: false, message: null });
  };
  const handleClose = () => {
    if (variant === 'overlay') {
      onClose?.();
      return;
    }

    // 直接打开 /settings(新标签页或分享链接)时没有可回退的历史,兜底回首页,
    // 避免“返回”按钮点了没有反应。
    const historyIndex = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (historyIndex > 0) {
      navigate(-1);
      return;
    }

    navigate('/');
  };

  return (
    <div
      className={variant === 'overlay' ? 'settings-page settings-page--overlay' : 'settings-page'}
    >
      <section
        className={
          variant === 'overlay'
            ? 'settings-surface settings-surface--overlay'
            : 'panel settings-surface'
        }
      >
        <div
          className="row settings-page-header"
          style={{ justifyContent: 'space-between', alignItems: 'center' }}
        >
          <h2 style={{ margin: 0 }}>{t('settings.title')}</h2>
          <button type="button" className="settings-page-close" onClick={handleClose}>
            {variant === 'overlay' ? t('common.close') : t('settings.back')}
          </button>
        </div>

        <nav className="settings-console-tabs" aria-label={t('settings.tabsAria')} role="tablist">
          {availableWorkspaces.map((workspace, index) => (
            <button
              key={workspace.value}
              id={`settings-tab-${workspace.value}`}
              type="button"
              role="tab"
              className={activeWorkspace === workspace.value ? 'is-active' : ''}
              aria-selected={activeWorkspace === workspace.value}
              aria-controls={
                activeWorkspace === workspace.value
                  ? `settings-panel-${workspace.value}`
                  : undefined
              }
              tabIndex={activeWorkspace === workspace.value ? 0 : -1}
              onClick={() => setActiveWorkspace(workspace.value)}
              onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) =>
                handleWorkspaceTabKeyDown(event, index)
              }
            >
              {t(workspace.labelKey)}
            </button>
          ))}
        </nav>

        {activeWorkspace === 'memory' || activeWorkspace === 'skills' ? (
          <section
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeWorkspace}`}
          >
            {activeWorkspace === 'memory' ? <GlobalMemoryPage /> : <AssistantSkillsPanel />}
          </section>
        ) : null}
        {activeWorkspace === 'preferences' ? (
          <section
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby="preferences-settings-title"
          >
            <div className="settings-data-panel">
              <div className="settings-data-head">
                <div>
                  <p className="settings-data-eyebrow">{t('settings.preferences.eyebrow')}</p>
                  <h3 id="preferences-settings-title">{t('settings.preferences.title')}</h3>
                </div>
              </div>

              <label className="field">
                <span>{t('settings.preferences.landingLabel')}</span>
                <select
                  value={defaultLandingPath}
                  onChange={(event) => setDefaultLandingPath(event.target.value)}
                  aria-label={t('settings.preferences.landingLabel')}
                >
                  {LANDING_OPTIONS.map((option) => (
                    <option key={option.path || 'home'} value={option.path}>
                      {t(option.labelKey)}
                    </option>
                  ))}
                </select>
                <small className="muted">{t('settings.preferences.landingHint')}</small>
              </label>

              <label className="field">
                <span>{t('dashboard.ui.densityTitle')}</span>
                <select
                  aria-label={t('dashboard.ui.densityLabel')}
                  value={dashboardDensity}
                  onChange={(event) =>
                    setDashboardDensity(event.target.value === 'full' ? 'full' : 'core')
                  }
                >
                  <option value="core">{t('dashboard.ui.densityCore')}</option>
                  <option value="full">{t('dashboard.ui.densityFull')}</option>
                </select>
              </label>

              <div className="field">
                <span>{t('settings.preferences.accentLabel')}</span>
                <div
                  className="settings-accent-grid"
                  role="radiogroup"
                  aria-label={t('settings.preferences.accentLabel')}
                >
                  {ACCENT_THEMES.map((accent) => (
                    <button
                      key={accent}
                      type="button"
                      role="radio"
                      aria-checked={accentTheme === accent}
                      className={
                        'settings-accent-option' + (accentTheme === accent ? ' is-active' : '')
                      }
                      onClick={() => setAccentTheme(accent)}
                    >
                      <span
                        className="settings-accent-swatch"
                        data-accent-swatch={accent}
                        aria-hidden="true"
                      />
                      {t('settings.preferences.accent.' + accent)}
                    </button>
                  ))}
                </div>
                <small className="muted">{t('settings.preferences.accentHint')}</small>
              </div>

              <label className="field">
                <span>{t('settings.preferences.currencyLabel')}</span>
                <select
                  value={baseCurrency}
                  onChange={(event) =>
                    handleBaseCurrencyChange(event.target.value as LedgerBaseCurrency)
                  }
                  aria-label={t('settings.preferences.currencyLabel')}
                >
                  {LEDGER_BASE_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code} · {CURRENCY_LABELS[code] || code}
                    </option>
                  ))}
                </select>
                <small className="muted">{t('settings.preferences.currencyHint')}</small>
              </label>
            </div>
          </section>
        ) : null}

        {activeWorkspace === 'data' ? (
          <section
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby="data-settings-title"
          >
            <div className="settings-data-panel">
              <div className="settings-data-head">
                <div>
                  <p className="settings-data-eyebrow">{t('settings.data.eyebrow')}</p>
                  <h3 id="data-settings-title">{t('settings.data.title')}</h3>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void loadDataStatus()}
                  disabled={dataStatusLoading}
                >
                  {dataStatusLoading ? t('settings.data.refreshing') : t('settings.data.refresh')}
                </button>
              </div>

              {dataStatusError ? (
                <p className="settings-data-error" role="alert">
                  {dataStatusError}
                </p>
              ) : dataStatus ? (
                <div className="settings-data-grid">
                  {DATA_COUNT_KEYS.map((key) => (
                    <div className="settings-data-stat" key={key}>
                      <span>{t(`settings.data.counts.${key}`)}</span>
                      <strong>{dataStatus.counts[key] ?? 0}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="settings-data-muted">{t('settings.data.loading')}</p>
              )}

              <div className="settings-data-danger">
                <div>
                  <strong>{t('settings.data.resetTitle')}</strong>
                  <p>{t('settings.data.resetDesc')}</p>
                </div>
                <button
                  type="button"
                  className="settings-data-danger-btn"
                  onClick={() => setResetConfirmOpen(true)}
                  disabled={resetting}
                >
                  {resetting ? t('settings.data.resetting') : t('settings.data.resetButton')}
                </button>
              </div>
              {resetError ? (
                <p className="settings-data-error" role="alert">
                  {resetError}
                </p>
              ) : null}
            </div>
          </section>
        ) : null}

        {activeWorkspace === 'account' ? (
          <section
            id={`settings-panel-${activeWorkspace}`}
            className="settings-account-section settings-tab-panel"
            aria-labelledby="account-settings-title"
            role="tabpanel"
          >
            <div className="settings-account-identity">
              <img className="settings-account-avatar" src={CIRCLE_USER_ICON_URL} alt="" />
              <div className="settings-account-heading">
                <div>
                  <p className="settings-account-eyebrow">{t('settings.account.eyebrow')}</p>
                  <h3 id="account-settings-title">{t('settings.account.title')}</h3>
                  <span className="settings-account-email" title={user.email}>
                    {user.email}
                  </span>
                </div>
                <span className="settings-account-current">{t('settings.account.current')}</span>
              </div>
              <form className="settings-account-profile-form" onSubmit={handleSaveProfile}>
                <label className="field">
                  <span>{t('settings.account.displayName')}</span>
                  <input
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    maxLength={80}
                    autoComplete="name"
                    required
                  />
                </label>
                <button type="submit" className="secondary" disabled={profileSaving}>
                  {profileSaving ? t('settings.account.saving') : t('settings.account.save')}
                </button>
                {profileStatus ? (
                  <small className="settings-account-status" role="status">
                    {resolveStatusMessage(profileStatus, t)}
                  </small>
                ) : null}
              </form>
            </div>

            <div className="settings-account-content">
              <section className="settings-account-panel" aria-labelledby="password-settings-title">
                <div className="settings-account-panel-head">
                  <div>
                    <h4 id="password-settings-title">{t('settings.account.passwordTitle')}</h4>
                    <p>{t('settings.account.passwordDesc')}</p>
                  </div>
                </div>
                <form
                  className={`settings-password-form${passwordVerified ? ' is-verified' : ''}`}
                  onSubmit={handleChangePassword}
                >
                  {!passwordVerified ? (
                    <div className="settings-password-step" key="verify">
                      <label className="field">
                        <span>{t('settings.account.currentPassword')}</span>
                        <PasswordInput
                          value={currentPassword}
                          onChange={(event) => setCurrentPassword(event.target.value)}
                          autoComplete="current-password"
                          showLabel={t('settings.show')}
                          hideLabel={t('settings.hide')}
                          required
                        />
                      </label>
                      <button type="submit" className="secondary" disabled={passwordVerifying}>
                        {passwordVerifying
                          ? t('settings.account.verifying')
                          : t('settings.account.verify')}
                      </button>
                    </div>
                  ) : (
                    <div
                      className="settings-password-step settings-password-step-new"
                      key="new-password"
                    >
                      <div className="settings-password-verified">
                        <span className="settings-password-verified-mark" aria-hidden="true">
                          ✓
                        </span>
                        {t('settings.account.verified')}
                        <button
                          type="button"
                          className="settings-password-reverify"
                          onClick={() => {
                            setPasswordVerified(false);
                            setNewPassword('');
                            setConfirmPassword('');
                            setPasswordStatus(null);
                            setPasswordStatusTone('');
                          }}
                        >
                          {t('settings.account.reverify')}
                        </button>
                      </div>
                      <label className="field">
                        <span>{t('settings.account.newPassword')}</span>
                        <PasswordInput
                          value={newPassword}
                          onChange={(event) => setNewPassword(event.target.value)}
                          autoComplete="new-password"
                          minLength={10}
                          maxLength={200}
                          showLabel={t('settings.show')}
                          hideLabel={t('settings.hide')}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>{t('settings.account.confirmPassword')}</span>
                        <PasswordInput
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          autoComplete="new-password"
                          minLength={10}
                          maxLength={200}
                          showLabel={t('settings.show')}
                          hideLabel={t('settings.hide')}
                          required
                        />
                      </label>
                      <button type="submit" className="secondary" disabled={passwordSaving}>
                        {passwordSaving
                          ? t('settings.account.updating')
                          : t('settings.account.updatePassword')}
                      </button>
                    </div>
                  )}
                  {passwordStatus ? (
                    <small
                      className={`settings-account-status${
                        passwordStatusTone === 'error'
                          ? ' is-error'
                          : passwordStatusTone === 'success'
                            ? ' is-success'
                            : passwordVerified
                              ? ' is-success'
                              : ''
                      }`}
                      role="status"
                    >
                      {resolveStatusMessage(passwordStatus, t)}
                    </small>
                  ) : null}
                </form>
                <PasskeyPanel key={user.id} />
              </section>

              <section className="settings-account-panel" aria-labelledby="device-settings-title">
                <div className="settings-account-panel-head">
                  <div>
                    <h4 id="device-settings-title">{t('settings.account.devicesTitle')}</h4>
                  </div>
                  <button
                    type="button"
                    className="secondary settings-account-revoke-all"
                    disabled={
                      sessionSaving || sessions.filter((session) => !session.current).length === 0
                    }
                    onClick={() => void handleRevokeOtherSessions()}
                  >
                    {t('settings.account.revokeOthers')}
                  </button>
                </div>
                <div className="settings-account-session-list" aria-live="polite">
                  {sessionsLoading ? <small>{t('settings.account.loadingSessions')}</small> : null}
                  {sessionsError ? (
                    <div className="settings-account-session-error">
                      <small className="settings-account-status">
                        {resolveStatusMessage(sessionsError, t)}
                      </small>
                      <button
                        type="button"
                        className="secondary"
                        disabled={sessionsLoading}
                        onClick={() => void loadAccountSessions()}
                      >
                        {t('common.retry')}
                      </button>
                    </div>
                  ) : null}
                  {!sessionsLoading && !sessionsError && sessions.length === 0 ? (
                    <small>{t('settings.account.noSessions')}</small>
                  ) : null}
                  {sessions.map((session) => (
                    <div className="settings-account-session-row" key={session.id}>
                      <img src={MONITOR_ICON_URL} alt="" aria-hidden="true" />
                      <div className="settings-account-session-copy">
                        <div>
                          <strong>{session.deviceName}</strong>
                          {session.current ? (
                            <span>{t('settings.account.currentDevice')}</span>
                          ) : null}
                        </div>
                        <small>
                          {t('settings.account.sessionMeta', {
                            lastSeen:
                              formatAccountSessionTime(session.lastSeenAt, currentLanguage) ??
                              t('common.justNow'),
                            created:
                              formatAccountSessionTime(session.createdAt, currentLanguage) ??
                              t('common.justNow')
                          })}
                        </small>
                        <small>
                          {t('settings.account.sessionIp', {
                            ip: session.ip ?? t('settings.account.sessionIpUnknown')
                          })}
                        </small>
                      </div>
                      {session.current ? null : (
                        <button
                          type="button"
                          className="settings-account-session-revoke"
                          disabled={sessionSaving}
                          onClick={() => void handleRevokeSession(session)}
                        >
                          {t('settings.account.revoke')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {sessionStatus ? (
                  <small className="settings-account-status" role="status">
                    {resolveStatusMessage(sessionStatus, t)}
                  </small>
                ) : null}
              </section>
            </div>
          </section>
        ) : null}

        {activeWorkspace === 'openai' ? (
          <div
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel settings-ai-panel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeWorkspace}`}
          >
            <section
              className="settings-ai-section"
              aria-labelledby={`${settingsFieldId}-connection-title`}
            >
              <div className="settings-ai-section-head">
                <div className="settings-ai-section-title">
                  <span className="settings-ai-section-icon" aria-hidden="true">
                    <PlugZap size={16} />
                  </span>
                  <div>
                    <h3 id={`${settingsFieldId}-connection-title`}>
                      {t('settings.openai.sections.connectionTitle')}
                    </h3>
                    <p>{t('settings.openai.sections.connectionDescription')}</p>
                  </div>
                </div>
                <span
                  className={`settings-provider-badge${selectedProviderPreset ? ' is-active' : ''}`}
                  aria-live="polite"
                >
                  <span className="settings-provider-badge-dot" aria-hidden="true" />
                  {providerSummary}
                </span>
              </div>

              <div className="settings-ai-connection-grid">
                <div className="field settings-ai-provider-field">
                  <label htmlFor={`${settingsFieldId}-provider`}>
                    {t('settings.provider.label')}
                  </label>
                  <span className="settings-provider-select-shell">
                    <span className="settings-provider-select-icon" aria-hidden="true">
                      {selectedProviderPreset ? (
                        <AiProviderIcon
                          provider={selectedProviderPreset.provider}
                          className="settings-provider-glyph"
                        />
                      ) : (
                        <GenericModelIcon className="settings-provider-glyph" />
                      )}
                    </span>
                    <select
                      id={`${settingsFieldId}-provider`}
                      className={
                        selectedProviderPreset
                          ? 'settings-provider-select active'
                          : 'settings-provider-select'
                      }
                      value={providerPresetValue}
                      onChange={(e) => {
                        const next = e.target.value;
                        if (!next || next === '__custom__') return;
                        setBaseUrl(next);
                        resetModelDiagnostics();
                        const nextPresets = chatPresets(next);
                        if (!model.trim() || chatPresets(baseUrl).includes(model)) {
                          setModel(nextPresets[0]);
                        }
                        showSaveToast();
                      }}
                    >
                      <option value="">{t('settings.provider.choosePlaceholder')}</option>
                      {AI_PROVIDER_PRESETS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {getProviderPresetLabel(item, t)}
                        </option>
                      ))}
                      {baseUrl.trim() && !selectedProviderPreset ? (
                        <option value="__custom__">{t('settings.provider.customOption')}</option>
                      ) : null}
                    </select>
                  </span>
                </div>

                <div className="field settings-ai-baseurl-field">
                  <label htmlFor={`${settingsFieldId}-baseurl`}>{t('settings.baseUrl')}</label>
                  <input
                    id={`${settingsFieldId}-baseurl`}
                    value={baseUrl}
                    onChange={(e) => {
                      setBaseUrl(e.target.value);
                      resetModelDiagnostics();
                      showSaveToast();
                    }}
                    placeholder="https://api.openai.com/v1"
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="settings-ai-key-field">
                <div className="settings-ai-key-heading">
                  <label htmlFor={`${settingsFieldId}-apikey`}>{t('settings.apiKey')}</label>
                  <label className="settings-ai-remember" title={t('settings.rememberApiKeyHint')}>
                    <input
                      type="checkbox"
                      checked={rememberApiKey}
                      onChange={(e) => {
                        setRememberApiKey(e.target.checked);
                        showSaveToast();
                      }}
                    />
                    <span>{t('settings.rememberApiKey')}</span>
                  </label>
                </div>
                <PasswordInput
                  id={`${settingsFieldId}-apikey`}
                  compactMask
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    resetModelDiagnostics();
                    showSaveToast();
                  }}
                  placeholder="sk-..."
                  showLabel={t('settings.show')}
                  hideLabel={t('settings.hide')}
                />
              </div>
            </section>

            <section
              className="settings-ai-section"
              aria-labelledby={`${settingsFieldId}-model-title`}
            >
              <div className="settings-ai-section-head">
                <div className="settings-ai-section-title">
                  <span className="settings-ai-section-icon" aria-hidden="true">
                    <Sparkles size={16} />
                  </span>
                  <div>
                    <h3 id={`${settingsFieldId}-model-title`}>
                      {t('settings.openai.sections.modelTitle')}
                    </h3>
                    <p>{t('settings.openai.sections.modelDescription')}</p>
                  </div>
                </div>
                <div className="settings-model-actions">
                  <button
                    type="button"
                    className="settings-model-action"
                    onClick={() => void handleFetchModels()}
                    disabled={modelFetchStatus.loading || !baseUrl.trim()}
                    aria-busy={modelFetchStatus.loading}
                  >
                    <RefreshCw
                      size={15}
                      aria-hidden="true"
                      className={modelFetchStatus.loading ? 'is-spinning' : undefined}
                    />
                    <span>
                      {modelFetchStatus.loading
                        ? t('settings.openai.fetchModels.loading')
                        : t('settings.openai.fetchModels.button')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="settings-model-action"
                    onClick={() => void handleTestModel()}
                    disabled={modelTestStatus.loading || !baseUrl.trim() || !model.trim()}
                    aria-busy={modelTestStatus.loading}
                  >
                    <FlaskConical size={15} aria-hidden="true" />
                    <span>
                      {modelTestStatus.loading
                        ? t('settings.openai.testModel.testing')
                        : t('settings.openai.testModel.button')}
                    </span>
                  </button>
                </div>
              </div>

              <div className="settings-model-console">
                <div className="settings-current-model-main">
                  <span
                    className={`settings-current-model-mark${model.trim() ? ' is-ready' : ''}`}
                    aria-hidden="true"
                  >
                    <AiModelFamilyIcon
                      family={resolveAiModelFamily(model)}
                      className="settings-model-glyph"
                    />
                  </span>
                  <div className="settings-current-model-copy">
                    <div className="settings-current-model-meta">
                      <span>{t('settings.openai.currentModel.label')}</span>
                      <span
                        className={`settings-current-model-badge${
                          model.trim() ? ' is-ready' : ' is-empty'
                        }`}
                      >
                        {model.trim() ? (
                          <CircleCheck size={12} aria-hidden="true" />
                        ) : (
                          <CircleAlert size={12} aria-hidden="true" />
                        )}
                        {model.trim()
                          ? t('settings.openai.currentModel.active')
                          : t('settings.openai.currentModel.empty')}
                      </span>
                    </div>
                    <strong title={model || undefined}>
                      {model.trim()
                        ? modelDisplayLabel
                        : t('settings.openai.currentModel.emptyTitle')}
                    </strong>
                    <small>
                      {model.trim()
                        ? hasDistinctModelDisplayLabel
                          ? t('settings.openai.currentModel.modelId', { model })
                          : t('settings.openai.currentModel.activeHint')
                        : t('settings.openai.currentModel.emptyHint')}
                    </small>
                  </div>
                </div>

                <div className="settings-model-picker">
                  <label htmlFor={`${settingsFieldId}-model`}>
                    {t('settings.openai.currentModel.selectLabel')}
                  </label>
                  <select
                    id={`${settingsFieldId}-model`}
                    value={model}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setModel(e.target.value);
                      setModelTestStatus({ loading: false, ok: false, message: null });
                      showSaveToast();
                    }}
                  >
                    {!model.trim() ? (
                      <option value="">
                        {t('settings.openai.currentModel.selectPlaceholder')}
                      </option>
                    ) : null}
                    {modelOptions.map((item) => (
                      <option key={item} value={item}>
                        {getAiModelDisplayLabel(item)}
                      </option>
                    ))}
                  </select>
                  <small>{modelPickerSummary}</small>
                </div>
              </div>

              {modelFetchStatus.message || modelTestStatus.message ? (
                <div className="settings-model-feedback-list" aria-live="polite">
                  {modelFetchStatus.message ? (
                    <p
                      className={`settings-model-feedback is-${
                        modelFetchStatus.loading
                          ? 'loading'
                          : modelFetchStatus.ok
                            ? 'success'
                            : 'error'
                      }`}
                    >
                      {modelFetchStatus.loading ? (
                        <RefreshCw size={14} aria-hidden="true" className="is-spinning" />
                      ) : modelFetchStatus.ok ? (
                        <CircleCheck size={14} aria-hidden="true" />
                      ) : (
                        <CircleAlert size={14} aria-hidden="true" />
                      )}
                      <span>{resolveStatusMessage(modelFetchStatus.message, t)}</span>
                    </p>
                  ) : null}
                  {modelTestStatus.message ? (
                    <p
                      className={`settings-model-feedback is-${
                        modelTestStatus.loading
                          ? 'loading'
                          : modelTestStatus.ok
                            ? 'success'
                            : 'error'
                      }`}
                    >
                      {modelTestStatus.loading ? (
                        <RefreshCw size={14} aria-hidden="true" className="is-spinning" />
                      ) : modelTestStatus.ok ? (
                        <CircleCheck size={14} aria-hidden="true" />
                      ) : (
                        <CircleAlert size={14} aria-hidden="true" />
                      )}
                      <span>{resolveStatusMessage(modelTestStatus.message, t)}</span>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {activeWorkspace === 'tavily' ? (
          <div
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeWorkspace}`}
          >
            <WebSearchSettingsPanel onSaved={showSaveToast} />
          </div>
        ) : null}

        {activeWorkspace === 'embedding' ? (
          <div
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeWorkspace}`}
          >
            <div
              className={`settings-subpanel settings-subpanel--embedding ${embeddingPanelExpanded ? 'is-expanded' : ''} ${
                embeddingOverrideActive ? 'is-active' : ''
              }`}
            >
              <div className="settings-subpanel-toggle">
                <button
                  type="button"
                  className="settings-subpanel-title-button"
                  aria-expanded={embeddingPanelExpanded}
                  aria-controls={
                    embeddingPanelExpanded ? 'settings-embedding-panel-body' : undefined
                  }
                  onClick={() => setEmbeddingPanelExpanded((current) => !current)}
                >
                  <span className="settings-subpanel-copy">
                    <strong>{t('settings.embeddingChannel.title')}</strong>
                  </span>
                </button>
                <span className="settings-subpanel-meta">
                  <span
                    className={`settings-subpanel-chip ${embeddingOverrideActive ? 'is-active' : ''}`}
                  >
                    {embeddingPanelStatus}
                  </span>
                  <label className="settings-toggle-switch">
                    <input
                      type="checkbox"
                      checked={embeddingChannel.enabled}
                      onChange={(event) => {
                        setEmbeddingChannel({ enabled: event.target.checked });
                        if (event.target.checked) setEmbeddingPanelExpanded(true);
                        showSaveToast();
                      }}
                      aria-label={t('settings.embeddingChannel.enableAria')}
                    />
                    <span aria-hidden="true" />
                  </label>
                  <button
                    type="button"
                    className="settings-subpanel-arrow"
                    aria-expanded={embeddingPanelExpanded}
                    aria-controls={
                      embeddingPanelExpanded ? 'settings-embedding-panel-body' : undefined
                    }
                    onClick={() => setEmbeddingPanelExpanded((current) => !current)}
                  >
                    {embeddingPanelToggleText}
                  </button>
                </span>
              </div>

              <div className="settings-subpanel-summary">
                <button
                  type="button"
                  onClick={() => {
                    setEmbeddingChannel({
                      enabled: true,
                      baseUrl: JINA_URL,
                      model: JINA_EMBED,
                      apiKey: embeddingChannel.baseUrl === JINA_URL ? embeddingChannel.apiKey : ''
                    });
                    setRerankModel(JINA_RERANK);
                    setEnableEmbeddingModel(true);
                    setEnableRerankModel(true);
                    setEmbeddingPanelExpanded(true);
                    showSaveToast();
                  }}
                >
                  {t('settings.embeddingChannel.useJina')}
                </button>
                <a href="https://jina.ai/zh-CN/models" target="_blank" rel="noreferrer">
                  Jina AI ↗
                </a>
                <label>
                  <input
                    type="checkbox"
                    checked={enableEmbeddingModel}
                    onChange={(e) => setEnableEmbeddingModel(e.target.checked)}
                  />
                  {t('settings.embeddingToggle.label')}
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={enableRerankModel}
                    onChange={(e) => setEnableRerankModel(e.target.checked)}
                  />
                  {t('settings.rerankToggle.label')}
                </label>
              </div>
              <div className="settings-subpanel-summary">
                <span>
                  {t('settings.embeddingChannel.summaryEffectiveModel')}:
                  <strong>
                    {embeddingEffectiveModel || t('settings.embeddingChannel.summaryNotSet')}
                  </strong>
                </span>
                <span>
                  {t('settings.embeddingChannel.summaryServiceUrl')}:
                  <strong>
                    {embeddingEffectiveBaseUrl || t('settings.embeddingChannel.summaryNotSet')}
                  </strong>
                </span>
                <small>{t('settings.embeddingChannel.summaryPrivacy')}</small>
              </div>

              {embeddingPanelExpanded ? (
                <div id="settings-embedding-panel-body" className="settings-subpanel-body">
                  <div className="settings-inline-grid settings-inline-grid--double">
                    <div className="field">
                      <label>{t('settings.embeddingChannel.modelLabel')}</label>
                      <small>{t('settings.embeddingChannel.modelHint')}</small>
                      <input
                        value={embeddingChannel.model}
                        list="embedding-model-candidates"
                        placeholder={t('settings.embeddingChannel.modelPlaceholder')}
                        onChange={(e) => {
                          setEmbeddingChannel({ model: e.target.value });
                          showSaveToast();
                        }}
                      />
                      <datalist id="embedding-model-candidates">
                        {embeddingModelCandidates.map((item) => (
                          <option key={item} value={item} />
                        ))}
                      </datalist>
                      {embeddingChannel.model.trim() ? (
                        <small
                          style={{
                            color: embeddingChannelModelValidation
                              ? 'var(--color-warning, #b45309)'
                              : 'var(--color-success, #15803d)'
                          }}
                        >
                          {embeddingChannelModelValidation
                            ? t(embeddingChannelModelValidation)
                            : t('settings.embeddingChannel.modelValid')}
                        </small>
                      ) : (
                        <small>
                          {t('settings.embeddingChannel.commonModels', {
                            models: embeddingModelCandidates.slice(0, 4).join(' / ')
                          })}
                        </small>
                      )}
                    </div>

                    <div className="field">
                      <label>{t('settings.embeddingChannel.baseUrlLabel')}</label>
                      <small>{t('settings.embeddingChannel.baseUrlHint')}</small>
                      <input
                        value={embeddingChannel.baseUrl}
                        placeholder="https://api.example.com/v1"
                        onChange={(e) => {
                          setEmbeddingChannel({ baseUrl: e.target.value, apiKey: '' });
                          showSaveToast();
                        }}
                      />
                    </div>
                    <ModelSelector
                      label={t('settings.model.rerankLabel')}
                      hint={t('settings.model.rerankHint')}
                      value={rerankModel}
                      presets={
                        embeddingEffectiveBaseUrl === JINA_URL
                          ? RERANK_MODEL_PRESETS.filter((m) => m.startsWith('jina-'))
                          : RERANK_MODEL_PRESETS
                      }
                      onChange={(value) => handleSelectModel(setRerankModel, value)}
                    />

                    <div className="field settings-embedding-api-field">
                      <label>{t('settings.embeddingChannel.apiKeyLabel')}</label>
                      <small>{t('settings.embeddingChannel.apiKeyHint')}</small>
                      <PasswordInput
                        value={embeddingChannel.apiKey}
                        placeholder="sk-..."
                        onChange={(e) => {
                          setEmbeddingChannel({ apiKey: e.target.value });
                          showSaveToast();
                        }}
                        showLabel={t('settings.show')}
                        hideLabel={t('settings.hide')}
                      />
                    </div>
                  </div>

                  <div className="settings-embedding-note">
                    <div className="settings-embedding-effective-title">
                      {t('settings.embeddingChannel.howItWorks')}
                    </div>
                    <div className="settings-embedding-effective-copy">
                      {t('settings.embeddingChannel.howItWorksBody')}{' '}
                      {t('settings.embeddingChannel.currentlyUsing')}{' '}
                      <strong>
                        {embeddingEffectiveModel || t('settings.embeddingChannel.summaryNotSet')}
                      </strong>
                      ，{t('settings.embeddingChannel.summaryServiceUrl')}{' '}
                      <strong>
                        {embeddingEffectiveBaseUrl || t('settings.embeddingChannel.summaryNotSet')}
                      </strong>
                      。
                    </div>
                  </div>

                  <div className="settings-model-input-row settings-model-input-row--inline">
                    <button
                      type="button"
                      onClick={() => void handleTestEmbeddingChannel()}
                      disabled={embeddingTestStatus.loading}
                    >
                      {embeddingTestStatus.loading
                        ? t('settings.model.refreshing')
                        : t('settings.embeddingChannel.testButton')}
                    </button>
                    {embeddingTestStatus.message ? (
                      <small
                        role="status"
                        style={{
                          color: embeddingTestStatus.ok
                            ? 'var(--color-success)'
                            : 'var(--color-danger)'
                        }}
                      >
                        {resolveStatusMessage(embeddingTestStatus.message, t)}
                      </small>
                    ) : null}
                  </div>

                  <small className="muted">{t('settings.embeddingChannel.fallbackHint')}</small>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {activeWorkspace === 'advanced' ? (
          <div
            id={`settings-panel-${activeWorkspace}`}
            className="settings-tab-panel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeWorkspace}`}
          >
            <div className="settings-model-grid">
              <ModelSelector
                label={t('settings.model.defaultLabel')}
                hint={t('settings.model.defaultHint')}
                value={model}
                presets={chatPresets(baseUrl)}
                onChange={(value) => handleSelectModel(setModel, value)}
              />
              <ModelSelector
                label={t('settings.model.embeddingLabel')}
                hint={t('settings.model.embeddingHint')}
                value={embeddingModel}
                presets={EMBEDDING_MODEL_PRESETS}
                onChange={(value) => handleSelectModel(setEmbeddingModel, value)}
              />
              <ModelSelector
                label={t('settings.model.rerankLabel')}
                hint={t('settings.model.rerankHint')}
                value={rerankModel}
                presets={RERANK_MODEL_PRESETS}
                onChange={(value) => handleSelectModel(setRerankModel, value)}
              />
            </div>

            <div className="settings-inline-grid settings-inline-grid--double">
              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={enableEmbeddingModel}
                    onChange={(e) => {
                      setEnableEmbeddingModel(e.target.checked);
                      showSaveToast();
                    }}
                  />
                  {t('settings.embeddingToggle.label')}
                </label>
                <small>{t('settings.embeddingToggle.hint')}</small>
              </div>

              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={enableRerankModel}
                    onChange={(e) => {
                      setEnableRerankModel(e.target.checked);
                      showSaveToast();
                    }}
                  />
                  {t('settings.rerankToggle.label')}
                </label>
                <small>{t('settings.rerankToggle.hint')}</small>
              </div>

              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showEmbeddingSummary}
                    onChange={(e) => {
                      setShowEmbeddingSummary(e.target.checked);
                      showSaveToast();
                    }}
                  />
                  {t('settings.embeddingSummaryToggle.label')}
                </label>
                <small>{t('settings.embeddingSummaryToggle.hint')}</small>
              </div>

              <div className="field">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showEmbeddingDebug}
                    onChange={(e) => {
                      setShowEmbeddingDebug(e.target.checked);
                      showSaveToast();
                    }}
                  />
                  {t('settings.embeddingDebugToggle.label')}
                </label>
                <small>{t('settings.embeddingDebugToggle.hint')}</small>
              </div>
            </div>

            <div className="field">
              <label>{t('settings.bulkConcurrency.label')}</label>
              <div className="settings-concurrency-slider-row">
                <input
                  type="range"
                  min={5}
                  max={30}
                  step={1}
                  value={bulkRecategorizeConcurrency}
                  onChange={(e) => {
                    setBulkRecategorizeConcurrency(Number(e.target.value));
                    showSaveToast();
                  }}
                  aria-label={t('settings.bulkConcurrency.aria')}
                />
                <strong>{bulkRecategorizeConcurrency}</strong>
              </div>
              <small>{t('settings.bulkConcurrency.hint')}</small>
            </div>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        open={resetConfirmOpen}
        title={t('settings.data.resetConfirmTitle')}
        description={t('settings.data.resetConfirmDesc')}
        confirmText={t('settings.data.resetConfirmButton')}
        danger
        confirmDisabled={resetting}
        onConfirm={() => void handleResetDatabase()}
        onCancel={() => {
          if (resetting) return;
          setResetConfirmOpen(false);
        }}
      />

      <Toast
        visible={toastVisible}
        variant="success"
        message={t('settings.toastSaved')}
        onClose={() => setToastVisible(false)}
      />
    </div>
  );
}
