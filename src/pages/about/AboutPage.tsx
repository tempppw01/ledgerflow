import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { APP_GITHUB_URL, APP_LOGO_URL, APP_VERSION } from '../../shared/config/app';

interface GitHubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
}

interface ReleaseEntry {
  version: string;
  title: string;
  summary: string;
  url: string;
  publishedOn: string | null;
}

function parseReleases(data: GitHubRelease[]): ReleaseEntry[] {
  return data
    .filter(
      (release) =>
        !release.draft && !release.prerelease && /^v?\d+\.\d+\.\d+/.test(release.tag_name)
    )
    .map((release) => {
      const version = release.tag_name.replace(/^v/i, '');
      const lines = (release.body ?? '')
        .replace(/\r/g, '')
        .replace(/```[\s\S]*?```/g, '')
        .split('\n');
      const markdownTitle = lines
        .find((line) => /^##?\s+/.test(line))
        ?.replace(/^##?\s+/, '')
        .trim();
      const title = release.name?.trim() || markdownTitle || `v${version}`;
      const summary = lines
        .filter((line) => !/^##?\s+/.test(line) && !/^```/.test(line) && !/^\s*[-*]\s*$/.test(line))
        .join('\n')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]*>/g, ' ')
        .replace(/[`*_~>#|]/g, '')
        .trim()
        .split(/\n\s*\n/)[0]
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
      return {
        version,
        title,
        summary,
        url: release.html_url,
        publishedOn: release.published_at?.slice(0, 10) ?? null
      };
    });
}

function formatReleaseDay(date: string, language: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(new Date(year, month - 1, day));
}

interface UpdateCheckResult {
  status: 'idle' | 'checking' | 'error' | 'up-to-date' | 'update-available';
  messageKey?: string;
  messageParams?: Record<string, string | number>;
  latestVersion?: string;
  latestUrl?: string;
}

function normalizeVersion(version: string) {
  return version.trim().replace(/^v/i, '').split('-')[0] || '0';
}

function compareVersion(a: string, b: string) {
  const left = normalizeVersion(a)
    .split('.')
    .map((item) => Number(item) || 0);
  const right = normalizeVersion(b)
    .split('.')
    .map((item) => Number(item) || 0);

  const maxLength = Math.max(left.length, right.length);
  for (let i = 0; i < maxLength; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l > r) return 1;
    if (l < r) return -1;
  }
  return 0;
}

export function AboutPage() {
  const { t, i18n } = useTranslation();
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult>({
    status: 'idle'
  });
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);
  const [releaseStatus, setReleaseStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showAllReleases, setShowAllReleases] = useState(false);

  const loadReleases = async (signal?: AbortSignal) => {
    setReleaseStatus('loading');
    try {
      const response = await fetch('/api/github/releases?per_page=20', { signal });
      if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
      const data = (await response.json()) as GitHubRelease[];
      setReleases(parseReleases(data));
      setReleaseStatus('ready');
    } catch {
      if (signal?.aborted) return;
      setReleaseStatus('error');
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadReleases(controller.signal);
    return () => controller.abort();
  }, []);

  const handleCheckUpdate = async () => {
    setUpdateResult({ status: 'checking', messageKey: 'about.update.checking' });
    try {
      const response = await fetch('/api/github/releases/latest');

      if (!response.ok) {
        setUpdateResult({
          status: 'error',
          messageKey: 'about.update.httpError',
          messageParams: { status: response.status }
        });
        return;
      }

      const data = (await response.json()) as { tag_name?: string; html_url?: string };
      const latestTag = data.tag_name || '';
      if (!latestTag) {
        setUpdateResult({ status: 'error', messageKey: 'about.update.noVersion' });
        return;
      }

      const cmp = compareVersion(APP_VERSION, latestTag);
      if (cmp >= 0) {
        setUpdateResult({
          status: 'up-to-date',
          messageKey: 'about.update.latest',
          messageParams: { version: APP_VERSION },
          latestVersion: latestTag,
          latestUrl: data.html_url
        });
        return;
      }

      setUpdateResult({
        status: 'update-available',
        messageKey: 'about.update.available',
        messageParams: { version: latestTag },
        latestVersion: latestTag,
        latestUrl: data.html_url
      });
    } catch {
      setUpdateResult({
        status: 'error',
        messageKey: 'about.update.failed'
      });
    }
  };

  const updateMessage = updateResult.messageKey
    ? t(updateResult.messageKey, updateResult.messageParams)
    : '';

  return (
    <section className="about-page vi-page">
      <header className="about-console-header">
        <div>
          <p className="about-console-eyebrow">{t('about.kicker')}</p>
          <div className="about-product-title">
            <img src={APP_LOGO_URL} alt="" />
            <h2>LedgerFlow</h2>
          </div>
          <p>{t('about.intro')}</p>
        </div>
        <div className="about-console-stat">
          <strong>v{APP_VERSION}</strong>
          <span>{t('about.version.current')}</span>
        </div>
      </header>

      <section className="about-workspace" aria-labelledby="about-product-heading">
        <div className="about-workspace-head">
          <div>
            <p className="about-section-label">{t('about.version.title')}</p>
            <h2 id="about-product-heading">{t('about.title')}</h2>
            <p>{t('about.update.idle')}</p>
          </div>
          <button
            type="button"
            className="about-update-button"
            onClick={() => void handleCheckUpdate()}
            disabled={updateResult.status === 'checking'}
          >
            {updateResult.status === 'checking'
              ? t('about.update.checkingBtn')
              : t('about.update.check')}
          </button>
        </div>

        {updateMessage ? (
          <div className={`about-update-result ${updateResult.status}`} role="status">
            <p>{updateMessage}</p>
            {updateResult.status === 'update-available' && updateResult.latestUrl ? (
              <a href={updateResult.latestUrl} target="_blank" rel="noreferrer">
                {t('about.update.goLatest', { version: updateResult.latestVersion })}
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      <section
        className="about-content-section about-releases"
        aria-labelledby="about-releases-heading"
      >
        <div className="about-releases-head">
          <p className="about-section-label">{t('about.releases.label')}</p>
          <h2 id="about-releases-heading">{t('about.releases.title')}</h2>
          <a
            className="about-releases-all"
            href={`${APP_GITHUB_URL}/releases`}
            target="_blank"
            rel="noreferrer"
          >
            {t('about.releases.viewAll')}
          </a>
        </div>

        {releaseStatus === 'loading' ? <p role="status">{t('about.releases.loading')}</p> : null}
        {releaseStatus === 'error' ? (
          <div className="about-releases-error" role="alert">
            <span>{t('about.releases.failed')}</span>
            <button type="button" onClick={() => void loadReleases()}>
              {t('about.releases.retry')}
            </button>
          </div>
        ) : null}
        {releaseStatus === 'ready' && releases.length === 0 ? (
          <p>{t('about.releases.empty')}</p>
        ) : null}
        {releaseStatus === 'ready' && releases.length > 0 ? (
          <ol className="about-release-list">
            {releases.slice(0, showAllReleases ? releases.length : 2).map((release) => (
              <li key={release.version} className="about-release-item">
                <div className="about-release-meta">
                  <span className="about-release-version">v{release.version}</span>
                  {release.version === APP_VERSION ? (
                    <span className="about-release-badge">{t('about.releases.current')}</span>
                  ) : null}
                  {release.publishedOn ? (
                    <time className="about-release-date" dateTime={release.publishedOn}>
                      {formatReleaseDay(release.publishedOn, i18n.language)}
                    </time>
                  ) : null}
                </div>
                <div className="about-release-body">
                  <h3 className="about-release-title">{release.title}</h3>
                  {release.summary ? <p>{release.summary}</p> : null}
                  <a
                    className="about-release-link"
                    href={release.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('about.releases.openRelease', { version: release.version })}
                  </a>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {releaseStatus === 'ready' && releases.length > 2 ? (
          <button
            type="button"
            className="about-releases-toggle"
            aria-expanded={showAllReleases}
            onClick={() => setShowAllReleases((current) => !current)}
          >
            {showAllReleases
              ? t('about.releases.showLess')
              : t('about.releases.showMore', { count: releases.length - 2 })}
          </button>
        ) : null}
      </section>
    </section>
  );
}
