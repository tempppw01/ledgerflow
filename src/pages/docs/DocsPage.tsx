import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  DatabaseBackup,
  FileUp,
  List,
  Search,
  Sparkles,
  Wallet,
  X,
  CalendarDays,
  ReceiptText
} from 'lucide-react';
import { APP_LOGO_URL, APP_VERSION } from '../../shared/config/app';
import { LanguageSwitcher } from '../../features/language-switcher/LanguageSwitcher';
import { ThemeSwitcher } from '../../features/theme-switcher/ThemeSwitcher';
import { useDocumentTitle } from '../../shared/lib/documentTitle';
import { BillImportDocsPage } from './BillImportDocsPage';
import './docs.css';

const billSections = [
  { id: 'overview', key: 'overview' },
  { id: 'quick-start', key: 'quickStart' },
  { id: 'privacy', key: 'privacy' },
  { id: 'wechat', key: 'wechat' },
  { id: 'alipay', key: 'alipay' },
  { id: 'modes', key: 'modes' },
  { id: 'formats', key: 'formats' },
  { id: 'fields', key: 'fields' },
  { id: 'dedupe', key: 'dedupe' },
  { id: 'statuses', key: 'statuses' },
  { id: 'categories', key: 'categories' },
  { id: 'faq', key: 'faq' },
  { id: 'troubleshooting', key: 'troubleshooting' }
] as const;

const groups = [
  {
    title: 'wiki.basics',
    items: [
      {
        slug: 'transactions',
        icon: ReceiptText,
        title: 'nav.transactions',
        to: '/transactions',
        guide: 'flow'
      },
      {
        slug: 'bill-import',
        icon: FileUp,
        title: 'docTitle.billImportDocs',
        to: '/transactions?import=panel'
      },
      {
        slug: 'accounts',
        icon: Wallet,
        title: 'nav.categoriesAccounts',
        to: '/categories-accounts',
        guide: 'accounts'
      }
    ]
  },
  {
    title: 'wiki.planning',
    items: [
      {
        slug: 'budget',
        icon: CalendarDays,
        title: 'help.sections.plan.title',
        to: '/smart-budget',
        guide: 'plan'
      },
      {
        slug: 'investments',
        icon: ChartNoAxesCombined,
        title: 'nav.investments',
        to: '/investments',
        guide: 'investments'
      },
      {
        slug: 'assistant',
        icon: Sparkles,
        title: 'nav.assistant',
        to: '/assistant',
        guide: 'assistant'
      }
    ]
  },
  {
    title: 'wiki.system',
    items: [
      {
        slug: 'backup',
        icon: DatabaseBackup,
        title: 'help.sections.backup.title',
        to: '/database-settings',
        guide: 'backup'
      },
      { slug: 'faq', icon: CircleHelp, title: 'help.faq.title', to: '/help' }
    ]
  }
];
const topics = groups.flatMap((group) => group.items);
const faqKeys = ['databaseStatus', 'sqliteLocation', 'ai', 'shortcuts'];

export function DocsPage() {
  const { t } = useTranslation();
  const { topic } = useParams();
  const { pathname, hash } = useLocation();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const current = topics.find((item) => item.slug === topic);
  const title = current ? t(current.title) : t(topic ? 'docTitle.notFound' : 'wiki.title');
  useDocumentTitle(pathname, title);
  useEffect(() => {
    setQuery('');
    setExpanded(false);
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);

  const term = query.trim().toLowerCase();
  const results = topics
    .map((item) => ({ path: '/docs/' + item.slug, label: t(item.title) }))
    .concat(
      billSections.map(({ id, key }) => ({
        path: '/docs/bill-import#' + id,
        label: t('docTitle.billImportDocs') + ' / ' + t(`billImportDocs.sections.${key}.title`)
      }))
    )
    .filter((item) => item.label.toLowerCase().includes(term));
  const prefix =
    current?.guide === 'investments' || current?.guide === 'assistant' ? 'wiki' : 'help.sections';
  const intro = (slug: string) => t(`wiki.intro.${slug}`);
  const resultSummary = results.length
    ? t(results.length === 1 ? 'wiki.resultCountOne' : 'wiki.resultCount', {
        count: results.length
      })
    : t('wiki.empty');
  return (
    <div className="wiki">
      <header className="wiki-header">
        <div className="wiki-bar">
          <Link to="/docs" className="wiki-brand">
            <img src={APP_LOGO_URL} width={32} height={32} alt="" />
            LedgerFlow <span>{t('wiki.title')}</span>
          </Link>
          <div className="wiki-tools">
            <LanguageSwitcher />
            <ThemeSwitcher />
            <Link
              to="/"
              className="wiki-return"
              aria-label={t('wiki.return')}
              title={t('wiki.return')}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{t('wiki.return')}</span>
            </Link>
          </div>
        </div>
      </header>
      <div className="wiki-layout">
        <aside className="wiki-sidebar">
          <button
            type="button"
            className="wiki-toggle"
            aria-expanded={expanded}
            aria-controls="wiki-nav"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <X size={18} /> : <List size={18} />}
            {t('wiki.catalog')}
          </button>
          <nav id="wiki-nav" aria-label={t('wiki.catalog')} className={expanded ? 'is-open' : ''}>
            <label className="wiki-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={query}
                aria-label={t('wiki.search')}
                placeholder={t('wiki.search')}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {term ? (
              <div className="wiki-results">
                {/*
                 * 状态区始终挂在同一个位置上:有结果时报数量,没结果时报空状态。
                 * 如果只在「有结果 / 没结果」之间切换挂载不同的节点,读屏对刚插入的
                 * live region 往往不播报首条内容;保持同一个节点才能稳定读出结果变化。
                 */}
                <p role="status" aria-live="polite">
                  {resultSummary}
                </p>
                {results.map((result) => (
                  <Link
                    key={result.path}
                    to={result.path}
                    onClick={() => {
                      setQuery('');
                      setExpanded(false);
                    }}
                  >
                    {result.label}
                  </Link>
                ))}
              </div>
            ) : (
              <>
                <Link to="/docs" aria-current={!topic ? 'page' : undefined}>
                  <BookOpen size={17} />
                  {t('wiki.home')}
                </Link>
                {groups.map((group) => (
                  <div className="wiki-group" key={group.title}>
                    <strong>{t(group.title)}</strong>
                    {group.items.map((item) => (
                      <Link
                        key={item.slug}
                        to={'/docs/' + item.slug}
                        aria-current={item === current ? 'page' : undefined}
                        onClick={() => setExpanded(false)}
                      >
                        <item.icon size={17} aria-hidden="true" />
                        {t(item.title)}
                      </Link>
                    ))}
                  </div>
                ))}
              </>
            )}
          </nav>
        </aside>
        <main className="wiki-main" id="main-content">
          {topic && (
            <div className="wiki-crumb">
              <Link to="/docs">{t('wiki.home')}</Link>
              <ChevronRight size={14} aria-hidden="true" />
              {title}
            </div>
          )}
          {!topic ? (
            <>
              <h1>{t('wiki.home')}</h1>
              {groups.map((group) => (
                <section key={group.title} className="wiki-index">
                  <h2>{t(group.title)}</h2>
                  {group.items.map((item) => (
                    <Link key={item.slug} to={'/docs/' + item.slug}>
                      <item.icon size={20} aria-hidden="true" />
                      <span>
                        <strong>{t(item.title)}</strong>
                        <small>{intro(item.slug)}</small>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  ))}
                </section>
              ))}
              <small>LedgerFlow v{APP_VERSION}</small>
            </>
          ) : !current ? (
            <h1>{title}</h1>
          ) : topic === 'bill-import' ? (
            <>
              <details className="wiki-contents" key={hash}>
                <summary>{t('billImportDocs.onThisPage')}</summary>
                <nav aria-label={t('billImportDocs.navigation')}>
                  {billSections.map(({ id, key }) => (
                    <Link key={id} to={'#' + id}>
                      {t(`billImportDocs.sections.${key}.title`)}
                    </Link>
                  ))}
                </nav>
              </details>
              <BillImportDocsPage />
            </>
          ) : (
            <article className="wiki-guide">
              <h1>{title}</h1>
              <p>{intro(topic)}</p>
              {current.guide ? (
                <ol>
                  {[1, 2, 3].map((step) => (
                    <li key={step}>{t(`${prefix}.${current.guide}.steps.${step}`)}</li>
                  ))}
                </ol>
              ) : (
                faqKeys.map((key) => (
                  <details key={key}>
                    <summary>{t(`help.faq.${key}Question`)}</summary>
                    <p>{t(`help.faq.${key}Answer`)}</p>
                  </details>
                ))
              )}
              <Link className="wiki-action" to={current.to}>
                {t('wiki.open')}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </article>
          )}
        </main>
      </div>
    </div>
  );
}
