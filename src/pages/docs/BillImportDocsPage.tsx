import { FileUp, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function BillImportDocsPage() {
  const { t } = useTranslation();
  const text = (key: string) => t('billImportDocs.' + key);
  return (
    <article className="bill-import-docs-article">
      <header className="bill-import-docs-hero">
        <h1>{text('title')}</h1>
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
  );
}
