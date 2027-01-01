import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowUpRight, DatabaseBackup, ReceiptText, CalendarDays, Wallet } from 'lucide-react';
import { useDemoMode } from '../../features/auth/ui/demoMode';
import { listVisibleShortcuts } from '../../shared/config/keyboardShortcuts';

const guideSections = [
  {
    icon: ReceiptText,
    key: 'flow',
    to: '/transactions?quickAdd=1&entry=help'
  },
  {
    icon: Wallet,
    key: 'accounts',
    to: '/categories-accounts'
  },
  {
    icon: CalendarDays,
    key: 'plan',
    to: '/repayment-management'
  },
  {
    icon: DatabaseBackup,
    key: 'backup',
    to: '/database-settings'
  }
] as const;

const faqItems = [
  {
    questionKey: 'databaseStatusQuestion',
    answerKey: 'databaseStatusAnswer'
  },
  {
    questionKey: 'sqliteLocationQuestion',
    answerKey: 'sqliteLocationAnswer'
  },
  {
    questionKey: 'aiQuestion',
    answerKey: 'aiAnswer'
  },
  {
    questionKey: 'shortcutsQuestion',
    answerKey: 'shortcutsAnswer'
  }
] as const;

export function HelpPage() {
  const { t } = useTranslation();
  const { isDemo } = useDemoMode();
  const sections = guideSections
    .filter((section) => !isDemo || section.key !== 'backup')
    .map((section) => ({
      ...section,
      title: t(`help.sections.${section.key}.title`),
      steps: [1, 2, 3].map((step) => t(`help.sections.${section.key}.steps.${step}`)),
      action: t(`help.sections.${section.key}.action`)
    }));

  return (
    <section className="help-page vi-page" aria-labelledby="help-title">
      <h2 id="help-title">{t('help.title')}</h2>
      <Link className="button-with-icon" to="/docs" target="_blank" rel="noopener noreferrer">
        {t('wiki.title')} <ArrowUpRight size={16} aria-hidden="true" />
      </Link>
      <div className="help-topics">
        {sections.map((section) => (
          <details key={section.key}>
            <summary>
              <section.icon size={18} aria-hidden="true" />
              {section.title}
            </summary>
            <ol>
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <Link to={section.to}>
              {section.action} <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </details>
        ))}
      </div>
      <section className="help-shortcuts" aria-labelledby="help-shortcuts-title">
        <header>
          <h2 id="help-shortcuts-title">{t('layout.shortcuts.title')}</h2>
          <p>{t('layout.shortcuts.subtitle')}</p>
        </header>
        <ul className="shortcuts-list">
          {listVisibleShortcuts({ isDemo }).map((item) => (
            <li key={item.id} className="shortcuts-row">
              <span className="shortcuts-label">{t(item.labelKey, item.defaultLabel)}</span>
              <kbd className="shortcuts-key">{item.key}</kbd>
            </li>
          ))}
        </ul>
        <p className="help-shortcuts-hint">{t('layout.shortcuts.pauseHint')}</p>
      </section>
      <section id="help-faq" className="help-faq" aria-labelledby="help-faq-title">
        <header>
          <h2 id="help-faq-title">{t('help.faq.title')}</h2>
        </header>
        {faqItems.map((item) => (
          <details key={item.questionKey}>
            <summary>{t(`help.faq.${item.questionKey}`)}</summary>
            <p>{t(`help.faq.${item.answerKey}`)}</p>
          </details>
        ))}
      </section>
    </section>
  );
}
