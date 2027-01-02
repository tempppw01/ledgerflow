import { useTranslation } from 'react-i18next';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Plus
} from 'lucide-react';
import { formatCurrencyAuto } from '../../../shared/lib/format';

export interface DashboardWelcomeBannerProps {
  isExpanded: boolean;
  greeting: string;
  welcomeSubtitle: string;
  monthlyIncome: number;
  monthlyExpense: number;
  showActions: boolean;
  onToggleExpanded: () => void;
  onNavigateToQuickAdd: () => void;
  onNavigateToAssistant: () => void;
}

export function DashboardWelcomeBanner({
  isExpanded,
  greeting,
  welcomeSubtitle,
  monthlyIncome,
  monthlyExpense,
  showActions,
  onToggleExpanded,
  onNavigateToQuickAdd,
  onNavigateToAssistant
}: DashboardWelcomeBannerProps) {
  const { t } = useTranslation();
  const toggleLabel = t(isExpanded ? 'dashboard.ui.collapseWelcome' : 'dashboard.ui.expandWelcome');
  const ToggleIcon = isExpanded ? ChevronUp : ChevronDown;

  return (
    <section className="welcome-banner dashboard-intro">
      <div className="dashboard-intro-heading">
        <h2>{greeting}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleExpanded}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={isExpanded}
          aria-controls={isExpanded ? 'dashboard-welcome-summary' : undefined}
        >
          <ToggleIcon size={18} aria-hidden="true" />
        </button>
      </div>
      {showActions && (
        <div className="dashboard-intro-actions">
          <button type="button" className="primary" onClick={onNavigateToQuickAdd}>
            <Plus size={17} aria-hidden="true" />
            {t('dashboard.ui.addTransaction')}
          </button>
          <button type="button" onClick={onNavigateToAssistant}>
            <MessageSquareText size={16} aria-hidden="true" />
            {t('dashboard.ui.askAi')}
          </button>
        </div>
      )}
      {isExpanded && (
        <div
          id="dashboard-welcome-summary"
          className="dashboard-monthly"
          role="group"
          aria-label={t('dashboard.ui.welcomeSummaryAria')}
        >
          <span>{welcomeSubtitle}</span>
          <div>
            <span>
              <ArrowDownLeft size={17} aria-hidden="true" />
              {t('dashboard.ui.monthlyIncome')}
            </span>
            <strong>{formatCurrencyAuto(monthlyIncome)}</strong>
          </div>
          <div>
            <span>
              <ArrowUpRight size={17} aria-hidden="true" />
              {t('dashboard.ui.monthlyExpense')}
            </span>
            <strong>{formatCurrencyAuto(monthlyExpense)}</strong>
          </div>
        </div>
      )}
    </section>
  );
}
