import { BookOpen, ChevronRight, FileUp, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

const sections = [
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

export function BillImportDocsPage() {
  const { t } = useTranslation();
  const text = (key: string) => t('billImportDocs.' + key);
  return (
    <section className="bill-import-docs-page vi-page" aria-labelledby="bill-import-docs-title">
      <div className="bill-import-docs-layout">
        <aside className="bill-import-docs-sidebar">
          <div className="bill-import-docs-brand">
            <BookOpen size={18} aria-hidden="true" />
            <span>{text('brand')}</span>
          </div>
          <nav aria-label={text('navigation')}>
            <strong>{text('onThisPage')}</strong>
            {sections.map((section) => (
              <a key={section.id} href={'#' + section.id}>
                {text('sections.' + section.key + '.title')}
              </a>
            ))}
          </nav>
        </aside>
        <article className="bill-import-docs-article">
          <header className="bill-import-docs-hero">
            <span className="bill-import-docs-kicker">{text('kicker')}</span>
            <h2 id="bill-import-docs-title">{text('title')}</h2>
            <p>{text('intro')}</p>
            <div className="bill-import-docs-meta">
              <span>{text('readingTime')}</span>
              <span>{text('version')}</span>
              <span>
                <ShieldCheck size={15} aria-hidden="true" />
                {text('localOnly')}
              </span>
            </div>
            <div className="bill-import-docs-actions">
              <Link className="primary" to="/transactions?import=panel">
                <FileUp size={16} aria-hidden="true" />
                {text('openCenter')}
              </Link>
              <Link to="/transactions">{text('backTransactions')}</Link>
            </div>
          </header>
          <section id="overview">
            <h3>{text('sections.overview.title')}</h3>
            <p>{text('sections.overview.body')}</p>
          </section>
          <section id="quick-start">
            <h3>{text('sections.quickStart.title')}</h3>
            <ol>
              {[1, 2, 3].map((n) => (
                <li key={n}>{text('sections.quickStart.steps.' + n)}</li>
              ))}
            </ol>
          </section>
          <section id="privacy">
            <h3>{text('sections.privacy.title')}</h3>
            <p>{text('sections.privacy.body')}</p>
          </section>
          <section id="wechat">
            <h3>{text('sections.wechat.title')}</h3>
            <p>{text('sections.wechat.body')}</p>
            <div className="bill-import-docs-note">{text('sections.providerNote')}</div>
          </section>
          <section id="alipay">
            <h3>{text('sections.alipay.title')}</h3>
            <p>{text('sections.alipay.body')}</p>
            <div className="bill-import-docs-note">{text('sections.providerNote')}</div>
          </section>
          <section id="modes">
            <h3>{text('sections.modes.title')}</h3>
            <div className="bill-import-docs-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{text('sections.modes.headers.mode')}</th>
                    <th>{text('sections.modes.headers.when')}</th>
                    <th>{text('sections.modes.headers.result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {['incremental', 'merge', 'overwrite'].map((mode) => (
                    <tr key={mode}>
                      <th scope="row">{text('sections.modes.rows.' + mode + '.mode')}</th>
                      <td>{text('sections.modes.rows.' + mode + '.when')}</td>
                      <td>{text('sections.modes.rows.' + mode + '.result')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section id="formats">
            <h3>{text('sections.formats.title')}</h3>
            <p>{text('sections.formats.body')}</p>
          </section>
          <section id="fields">
            <h3>{text('sections.fields.title')}</h3>
            <p>{text('sections.fields.body')}</p>
          </section>
          <section id="dedupe">
            <h3>{text('sections.dedupe.title')}</h3>
            <p>{text('sections.dedupe.body')}</p>
          </section>
          <section id="statuses">
            <h3>{text('sections.statuses.title')}</h3>
            <p>{text('sections.statuses.body')}</p>
          </section>
          <section id="categories">
            <h3>{text('sections.categories.title')}</h3>
            <p>{text('sections.categories.body')}</p>
          </section>
          <section id="faq">
            <h3>{text('sections.faq.title')}</h3>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <details key={n}>
                <summary>{text('sections.faq.items.' + n + '.q')}</summary>
                <p>{text('sections.faq.items.' + n + '.a')}</p>
              </details>
            ))}
          </section>
          <section id="troubleshooting">
            <h3>{text('sections.troubleshooting.title')}</h3>
            <p>{text('sections.troubleshooting.body')}</p>
          </section>
        </article>
        <aside className="bill-import-docs-toc">
          <strong>{text('onThisPage')}</strong>
          {sections.slice(0, 8).map((section) => (
            <a key={section.id} href={'#' + section.id}>
              <ChevronRight size={14} aria-hidden="true" />
              {text('sections.' + section.key + '.title')}
            </a>
          ))}
        </aside>
      </div>
    </section>
  );
}
