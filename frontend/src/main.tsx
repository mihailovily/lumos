import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AppleLogo,
  ArrowClockwise,
  ArrowRight,
  ArrowSquareOut,
  Check,
  CheckCircle,
  CircleNotch,
  DownloadSimple,
  FolderOpen,
  Headphones,
  LinkSimple,
  MagnifyingGlass,
  Moon,
  MusicNotes,
  Plugs,
  SlidersHorizontal,
  Sun,
  Trash,
  WarningCircle,
  Waveform,
  X,
  YoutubeLogo,
} from '@phosphor-icons/react';
import type { Connection, Format, Item, Job, Search, Settings, Source } from './api';
import { api, duration, names, post, size } from './api';
import './style.css';

type Page = 'search' | 'downloads' | 'library' | 'connections' | 'settings';
type Choice = { item: Item; format: Format };
const sourceList: Source[] = ['youtube', 'yandex', 'apple'];
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Что-то пошло не так');

function SourceIcon({ source, size = 18 }: { source: Source; size?: number }) {
  return source === 'youtube' ? (
    <YoutubeLogo size={size} weight="fill" />
  ) : source === 'apple' ? (
    <AppleLogo size={size} weight="fill" />
  ) : source === 'yandex' ? (
    <span className="ya-icon" style={{ fontSize: size }}>
      Я
    </span>
  ) : (
    <Waveform size={size} />
  );
}
function Artwork({ item, large = false }: { item: Item; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={'artwork ' + (large ? 'large' : '')}
      style={
        {
          '--art-hue': String([...item.title].reduce((n, c) => n + c.charCodeAt(0), 0) % 360),
        } as React.CSSProperties
      }
    >
      {item.artwork && !failed ? (
        <img
          src={item.artwork}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <MusicNotes size={large ? 48 : 22} weight="fill" />
      )}
    </div>
  );
}
function Spinner({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <span className="spinner">
      <CircleNotch className="spin" size={18} />
      {label}
    </span>
  );
}
function Empty({
  icon = 'music',
  title,
  children,
}: {
  icon?: 'music' | 'download';
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        {icon === 'music' ? <MusicNotes size={36} /> : <DownloadSimple size={36} />}
      </div>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

function App() {
  const [page, setPage] = useState<Page>('search');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'track' | 'album' | 'playlist'>('track');
  const [sources, setSources] = useState<Source[]>(sourceList);
  const [search, setSearch] = useState<Search | null>(null);
  const [resolved, setResolved] = useState<{ title: string; source: Source; items: Item[] } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [modal, setModal] = useState<Item | null>(null);
  const searchId = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);
  const refreshJobs = useCallback(
    () =>
      api<Job[]>('/jobs')
        .then(setJobs)
        .catch(() => {}),
    [],
  );
  const refreshConnections = useCallback(
    () =>
      api<Connection[]>('/connections')
        .then(setConnections)
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    api<Settings>('/settings')
      .then(setSettings)
      .catch((e) => setError(errorText(e)));
    void refreshJobs();
    void refreshConnections();
    const events = new EventSource('/api/v1/events');
    const refreshSearch = () => {
      if (searchId.current)
        api<Search>('/search/' + searchId.current)
          .then(setSearch)
          .catch(() => {});
    };
    events.addEventListener('jobs', refreshJobs);
    events.addEventListener('search', refreshSearch);
    events.addEventListener('ready', () => {
      void refreshJobs();
      refreshSearch();
    });
    return () => events.close();
  }, [refreshJobs, refreshConnections]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme =
        settings?.theme === 'system'
          ? media.matches
            ? 'dark'
            : 'light'
          : settings?.theme || 'light');
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings?.theme]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 5500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  useEffect(() => {
    setError('');
    window.scrollTo(0, 0);
  }, [page]);

  async function runSearch(text: string, reference?: Item) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    setPage('search');
    try {
      if (/^https?:\/\//i.test(text.trim())) {
        setSearch(null);
        searchId.current = '';
        const data = await post<{ title: string; source: Source; items: Item[] }>('/resolve', {
          url: text.trim(),
        });
        setResolved(data);
      } else {
        const data = await post<Search>('/search', {
          query: text.trim(),
          kind: reference ? 'track' : kind,
          sources,
          reference_id: reference?.id,
        });
        searchId.current = data.id;
        setSearch(data);
        // Fetch after creating the session as a fast provider may have already emitted its event.
        setSearch(await api<Search>('/search/' + data.id));
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function resolveItem(item: Item) {
    setQuery(item.url);
    await runSearch(item.url);
  }
  async function compare(item: Item) {
    const q = [item.artist, item.title, item.version].filter(Boolean).join(' ');
    setQuery(q);
    await runSearch(q, item);
  }
  async function enqueue() {
    setBusy(true);
    setError('');
    try {
      const selected = Object.values(choices);
      await post('/jobs', {
        items: selected.map((c) => ({ item_id: c.item.id, format_id: c.format.id })),
      });
      setChoices({});
      setNotice(`Добавлено в очередь: ${selected.length}`);
      await refreshJobs();
      setPage('downloads');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function action(path: string) {
    try {
      await post(path);
      await refreshJobs();
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function saveSettings(next: Settings) {
    const saved = await api<Settings>('/settings', { method: 'PUT', body: JSON.stringify(next) });
    setSettings(saved);
    setNotice('Настройки сохранены');
  }
  const active = jobs.filter((j) => ['running', 'queued'].includes(j.status));
  const nav = [
    { id: 'search', title: 'Поиск', icon: MagnifyingGlass },
    { id: 'downloads', title: 'Загрузки', icon: DownloadSimple },
    { id: 'library', title: 'Моя музыка', icon: MusicNotes },
    { id: 'connections', title: 'Подключения', icon: Plugs },
    { id: 'settings', title: 'Настройки', icon: SlidersHorizontal },
  ] as const;
  const hasResults = Boolean(resolved || search);
  const selectedCount = Object.keys(choices).length;

  function rows(items: Item[]) {
    return (
      <div className="track-list">
        {items.map((item, index) => {
          const choice = choices[item.id];
          return (
            <div className={'track-row ' + (choice ? 'selected' : '')} key={item.id}>
              <span className="track-number">{String(index + 1).padStart(2, '0')}</span>
              <Artwork item={item} />
              <div className="track-info">
                <strong>
                  {item.title}
                  {item.version && <span className="edition"> · {item.version}</span>}
                </strong>
                <span>
                  {item.artist || names[item.source]}
                  {item.album && ' · ' + item.album}
                </span>
                {item.match_note && (
                  <small className={item.match_note.includes('Отличается') ? 'mismatch' : ''}>
                    {item.match_note}
                    {item.match_score !== null && ' · ' + Math.round(item.match_score * 100) + '%'}
                  </small>
                )}
              </div>
              <span className="track-duration">
                {item.kind === 'track'
                  ? duration(item.duration)
                  : item.kind === 'album'
                    ? 'Альбом'
                    : 'Плейлист'}
              </span>
              {item.kind !== 'track' ? (
                <button className="row-button" onClick={() => void resolveItem(item)}>
                  Открыть <ArrowRight size={15} />
                </button>
              ) : (
                <>
                  <button
                    className="icon-button compare-button"
                    title="Найти в других источниках"
                    aria-label={'Найти ' + item.title + ' в других источниках'}
                    disabled={busy}
                    onClick={() => void compare(item)}
                  >
                    <MagnifyingGlass size={17} />
                  </button>
                  {item.source !== 'spotify' && (
                    <button
                      className={'row-button ' + (choice ? 'chosen' : '')}
                      onClick={() => setModal(item)}
                    >
                      {choice ? (
                        <>
                          <Check size={15} />
                          {choice.format.codec.toUpperCase()}
                        </>
                      ) : (
                        <>
                          Качество <DownloadSimple size={15} />
                        </>
                      )}
                    </button>
                  )}
                  {choice && (
                    <button
                      className="icon-button"
                      aria-label={'Убрать ' + item.title + ' из выбора'}
                      onClick={() =>
                        setChoices((prev) => {
                          const next = { ...prev };
                          delete next[item.id];
                          return next;
                        })
                      }
                    >
                      <X size={15} />
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setPage('search');
          }}
        >
          <span className="brand-mark">
            <Waveform size={24} weight="bold" />
          </span>
          Lumos<span className="brand-dot">.</span>
        </a>
        <div className="sidebar-label">ТВОЯ МУЗЫКА</div>
        <nav aria-label="Главная навигация">
          {nav.map((n) => (
            <button
              key={n.id}
              className={'nav-item ' + (page === n.id ? 'active' : '')}
              onClick={() => setPage(n.id)}
            >
              <n.icon size={21} weight={page === n.id ? 'fill' : 'regular'} />
              <span>{n.title}</span>
              {n.id === 'downloads' && active.length > 0 && <b>{active.length}</b>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-status">
            <i />
            Локально на этом ПК
          </div>
          <div className="theme-buttons">
            <button
              className="icon-button"
              aria-label="Светлая тема"
              title="Светлая тема"
              onClick={() =>
                settings &&
                void saveSettings({ ...settings, theme: 'light' }).catch((e) =>
                  setError(errorText(e)),
                )
              }
            >
              <Sun size={19} />
            </button>
            <button
              className="icon-button"
              aria-label="Тёмная тема"
              title="Тёмная тема"
              onClick={() =>
                settings &&
                void saveSettings({ ...settings, theme: 'dark' }).catch((e) =>
                  setError(errorText(e)),
                )
              }
            >
              <Moon size={19} />
            </button>
            <span>Музыка остаётся с тобой</span>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span>{nav.find((n) => n.id === page)?.title}</span>
          <div className="topbar-right">
            <span className="version-label">LUMOS / 01</span>
            <button
              className="icon-button"
              title="Подключения"
              aria-label="Открыть подключения"
              onClick={() => setPage('connections')}
            >
              <Plugs size={20} />
            </button>
          </div>
        </header>
        <main>
          {error && (
            <div className="alert" role="alert">
              <WarningCircle size={20} />
              <span>{error}</span>
              <button
                className="icon-button"
                aria-label="Закрыть ошибку"
                onClick={() => setError('')}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {page === 'search' && (
            <>
              <section className={'search-intro ' + (hasResults ? 'compact' : '')}>
                {!hasResults && (
                  <div className="eyebrow">
                    <span />
                    СОБЕРИ СВОЮ КОЛЛЕКЦИЮ
                  </div>
                )}
                <div className="intro-content">
                  <div className="intro-copy">
                    <h1>
                      {hasResults ? (
                        'Найти музыку'
                      ) : (
                        <>
                          Любимая музыка.
                          <br />
                          <span>Всегда под рукой.</span>
                        </>
                      )}
                    </h1>
                    <p>
                      Три источника. Твой выбор качества.
                      <br className="desktop-break" /> Скачивай записи в свою музыкальную
                      библиотеку.
                    </p>
                  </div>
                  {!hasResults && (
                    <div className="record-art" aria-hidden="true">
                      <div className="cover cover-back">
                        <SourceIcon source="youtube" size={35} />
                        <span>
                          PLAY IT
                          <br />
                          YOUR WAY.
                        </span>
                      </div>
                      <div className="record-disc">
                        <div />
                      </div>
                      <div className="cover cover-front">
                        <span className="cover-caption">YOUR PERSONAL COLLECTION</span>
                        <Waveform size={76} weight="light" />
                        <span className="cover-title">
                          Good music.
                          <br />
                          On repeat.
                        </span>
                        <span className="cover-foot">LUMOS SELECTS — VOL. 01</span>
                      </div>
                    </div>
                  )}
                </div>
                <form
                  className="search-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch(query);
                  }}
                >
                  <div className="search-input-wrap">
                    <MagnifyingGlass size={23} />
                    <input
                      ref={inputRef}
                      aria-label="Ссылка или название музыки"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Ссылка на трек, альбом, плейлист или название…"
                    />
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !query.trim() || !sources.length}
                    >
                      {busy ? (
                        <CircleNotch size={20} className="spin" />
                      ) : (
                        <>
                          Найти <ArrowRight size={18} />
                        </>
                      )}
                    </button>
                  </div>
                  <div className="search-options">
                    <div className="segmented" aria-label="Тип поиска">
                      {(['track', 'album', 'playlist'] as const).map((k) => (
                        <button
                          type="button"
                          key={k}
                          aria-pressed={kind === k}
                          onClick={() => setKind(k)}
                        >
                          {k === 'track' ? 'Треки' : k === 'album' ? 'Альбомы' : 'Плейлисты'}
                        </button>
                      ))}
                    </div>
                    <div className="source-options" aria-label="Источники поиска">
                      {sourceList.map((source) => (
                        <button
                          type="button"
                          key={source}
                          aria-pressed={sources.includes(source)}
                          onClick={() =>
                            setSources((prev) =>
                              prev.includes(source)
                                ? prev.filter((s) => s !== source)
                                : [...prev, source],
                            )
                          }
                        >
                          <SourceIcon source={source} />
                          <span>{names[source]}</span>
                          {sources.includes(source) && <Check size={12} />}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
                {!hasResults && (
                  <div className="link-hint">
                    <LinkSimple size={15} />
                    Также понимает ссылки Spotify и ищет записи в других сервисах
                  </div>
                )}
              </section>
              {!hasResults && !busy && (
                <section className="start-guide">
                  <div className="section-heading">
                    <h2>От ссылки до твоей библиотеки</h2>
                    <span>ВСЁ ПОД ТВОИМ КОНТРОЛЕМ</span>
                  </div>
                  <div className="guide-columns">
                    <div>
                      <span className="step">01</span>
                      <h3>Найди запись</h3>
                      <p>Вставь ссылку или ищи по названию сразу в нескольких сервисах.</p>
                    </div>
                    <div>
                      <span className="step">02</span>
                      <h3>Выбери звучание</h3>
                      <p>Сравни версии и доступные форматы. Lossless отмечен отдельно.</p>
                    </div>
                    <div>
                      <span className="step">03</span>
                      <h3>Сохрани себе</h3>
                      <p>Получай аудиофайлы с обложками и тегами в выбранную папку.</p>
                    </div>
                  </div>
                  <div className="connect-nudge">
                    <Headphones size={24} />
                    <div>
                      <strong>У тебя уже есть подписка?</strong>
                      <span>
                        Подключи Яндекс Музыку или Apple Music для доступа к своему качеству.
                      </span>
                    </div>
                    <button className="text-button" onClick={() => setPage('connections')}>
                      Подключить <ArrowRight size={16} />
                    </button>
                  </div>
                </section>
              )}
              {busy && (
                <div className="loading-line">
                  <Spinner label="Получаем информацию о музыке…" />
                </div>
              )}
              {resolved && (
                <section className="results-section">
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow small">ИЗ ССЫЛКИ · {names[resolved.source]}</span>
                      <h2>{resolved.title}</h2>
                    </div>
                    <span>{resolved.items.length} композиций</span>
                  </div>
                  {resolved.items.length ? (
                    rows(resolved.items)
                  ) : (
                    <p className="muted">В этом релизе нет доступных композиций.</p>
                  )}
                  <p className="table-hint">
                    <MagnifyingGlass size={14} />
                    Нажми на поиск рядом с композицией, чтобы сравнить источники.
                  </p>
                </section>
              )}
              {search && (
                <section className="results-section">
                  <div className="section-heading">
                    <h2>Результаты поиска</h2>
                    <span>«{search.query}»</span>
                  </div>
                  {Object.entries(search.sources).map(
                    ([s, group]) =>
                      group && (
                        <div className="source-results" key={s}>
                          <div className="source-heading">
                            <span className={'source-logo ' + s}>
                              <SourceIcon source={s as Source} />
                            </span>
                            <h3>{names[s as Source]}</h3>
                            <span>
                              {group.state === 'complete'
                                ? group.items.length + ' найдено'
                                : group.state === 'error'
                                  ? 'Требует внимания'
                                  : ''}
                            </span>
                          </div>
                          {group.state === 'loading' ? (
                            <div className="source-loading">
                              <Spinner label="Ищем записи…" />
                            </div>
                          ) : group.state === 'error' ? (
                            <div className="source-error">
                              <WarningCircle size={18} />
                              <p>{group.message}</p>
                              <button
                                className="text-button"
                                onClick={() => setPage('connections')}
                              >
                                Подключения <ArrowRight size={14} />
                              </button>
                            </div>
                          ) : group.items.length ? (
                            rows(group.items)
                          ) : (
                            <p className="muted source-loading">
                              Ничего не найдено. Попробуй другое название.
                            </p>
                          )}
                        </div>
                      ),
                  )}
                </section>
              )}
            </>
          )}
          {page === 'downloads' && (
            <>
              <PageHeading
                eyebrow="ТВОЯ КОЛЛЕКЦИЯ ПОПОЛНЯЕТСЯ"
                title="Загрузки"
                description="Следи за прогрессом. Готовые записи появятся в «Моей музыке»."
              />
              {jobs.length ? (
                <div className="jobs-list">
                  {jobs.map((job) => (
                    <JobRow key={job.id} job={job} action={action} />
                  ))}
                </div>
              ) : (
                <Empty icon="download" title="Очередь пока пуста">
                  Найди музыку и выбери качество, чтобы начать скачивание.
                  <button className="primary empty-action" onClick={() => setPage('search')}>
                    Найти музыку <ArrowRight size={17} />
                  </button>
                </Empty>
              )}
            </>
          )}
          {page === 'library' && (
            <>
              <PageHeading
                eyebrow="ВСЕГДА ПОД РУКОЙ"
                title="Моя музыка"
                description="Скачанные аудиофайлы. Их можно слушать в любом совместимом плеере."
              />
              {jobs.some((j) => j.status === 'complete') ? (
                <div className="library-grid">
                  {jobs
                    .filter((j) => j.status === 'complete')
                    .map((job) => (
                      <article className="library-card" key={job.id}>
                        <Artwork item={job.item} large />
                        <div className="library-title">
                          <h3>{job.item.title}</h3>
                          <a
                            className="icon-button"
                            href={'/api/v1/files/' + job.id}
                            title="Сохранить файл"
                            aria-label={'Сохранить ' + job.item.title}
                          >
                            <DownloadSimple size={20} />
                          </a>
                        </div>
                        <p>{job.item.artist}</p>
                        <div className="library-meta">
                          <span
                            className={'quality-badge ' + (job.actual.lossless ? 'lossless' : '')}
                          >
                            {job.actual.lossless ? 'LOSSLESS' : job.actual.codec?.toUpperCase()}
                          </span>
                          <span>{size(job.actual.size)}</span>
                        </div>
                        <button
                          className="text-button"
                          onClick={() => void action('/files/' + job.id + '/reveal')}
                        >
                          <FolderOpen size={15} />
                          Показать в папке
                        </button>
                      </article>
                    ))}
                </div>
              ) : (
                <Empty title="Здесь будет твоя музыка">
                  Скачивай любимые записи — с обложками, тегами и выбранным качеством.
                </Empty>
              )}
            </>
          )}
          {page === 'connections' && (
            <Connections
              connections={connections}
              refresh={refreshConnections}
              settings={settings}
              saveSettings={saveSettings}
              onError={(e) => setError(e)}
              onNotice={setNotice}
            />
          )}
          {page === 'settings' && settings && (
            <SettingsPage settings={settings} save={saveSettings} onError={setError} />
          )}
        </main>
        <footer className="app-footer">
          <span>Lumos — твоя личная музыкальная библиотека</span>
          <span>Выбирай источник. Сохраняй звучание.</span>
        </footer>
      </div>
      {selectedCount > 0 && (
        <div className="selection-bar">
          <div>
            <CheckCircle size={24} weight="fill" />
            <span>
              <strong>Выбрано: {selectedCount}</strong>
              <small>Источник и качество заданы вручную</small>
            </span>
          </div>
          <button
            className="icon-button"
            title="Очистить выбор"
            aria-label="Очистить выбор"
            onClick={() => setChoices({})}
          >
            <Trash size={20} />
          </button>
          <button className="primary" disabled={busy} onClick={() => void enqueue()}>
            <DownloadSimple size={18} />
            Скачать выбранное
          </button>
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          <CheckCircle size={21} weight="fill" />
          {notice}
        </div>
      )}
      {modal && (
        <FormatDialog
          item={modal}
          existing={choices[modal.id]?.format.id}
          close={() => setModal(null)}
          choose={(format) => {
            setChoices((prev) => ({ ...prev, [modal.id]: { item: modal, format } }));
            setModal(null);
          }}
        />
      )}
    </div>
  );
}

function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="page-heading">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}
function JobRow({ job, action }: { job: Job; action: (path: string) => Promise<void> }) {
  const status: Record<string, string> = {
    complete: 'Готово',
    failed: 'Ошибка',
    cancelled: 'Отменено',
    interrupted: 'Прервано',
    queued: 'В очереди',
    running: 'Скачивание',
  };
  return (
    <article className="job-row">
      <Artwork item={job.item} />
      <div className="job-info">
        <strong>{job.item.title}</strong>
        <span>
          {job.item.artist} · {names[job.item.source]} · {job.format.codec.toUpperCase()}
        </span>
        {job.status === 'running' && (
          <>
            <progress max={100} value={job.progress} />
            <small>
              {job.stage} · {Math.round(job.progress)}%
            </small>
          </>
        )}
        {job.error && <p className="job-error">{job.error}</p>}
      </div>
      <span className={'job-status ' + job.status}>
        {job.status === 'complete' && <CheckCircle size={16} />} {status[job.status]}
      </span>
      {['queued', 'running'].includes(job.status) ? (
        <button
          className="icon-button"
          aria-label={'Отменить ' + job.item.title}
          onClick={() => void action('/jobs/' + job.id + '/cancel')}
        >
          <X size={20} />
        </button>
      ) : ['failed', 'cancelled', 'interrupted'].includes(job.status) ? (
        <button
          className="icon-button"
          title="Повторить"
          aria-label={'Повторить ' + job.item.title}
          onClick={() => void action('/jobs/' + job.id + '/retry')}
        >
          <ArrowClockwise size={20} />
        </button>
      ) : (
        <a
          className="icon-button"
          href={'/api/v1/files/' + job.id}
          aria-label={'Сохранить ' + job.item.title}
        >
          <DownloadSimple size={20} />
        </a>
      )}
    </article>
  );
}

function FormatDialog({
  item,
  existing,
  close,
  choose,
}: {
  item: Item;
  existing?: string;
  close: () => void;
  choose: (format: Format) => void;
}) {
  const [formats, setFormats] = useState<Format[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [selected, setSelected] = useState(existing || '');
  const dialog = useRef<HTMLDialogElement>(null);
  const load = useCallback(() => {
    setBusy(true);
    setError('');
    post<Format[]>('/items/' + item.id + '/formats')
      .then(setFormats)
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  }, [item.id]);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    load();
    return () => el?.close();
  }, [load]);
  return (
    <dialog
      ref={dialog}
      className="format-dialog"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-header">
        <span className="eyebrow">ВЫБОР ЗВУЧАНИЯ</span>
        <button className="icon-button" aria-label="Закрыть выбор качества" onClick={close}>
          <X size={20} />
        </button>
      </div>
      <div className="dialog-track">
        <Artwork item={item} />
        <div>
          <h2>{item.title}</h2>
          <p>{item.artist}</p>
          <span>
            <SourceIcon source={item.source} />
            {names[item.source]}
          </span>
        </div>
      </div>
      <p className="dialog-description">
        Только доступные форматы этой записи. Сохраняем исходное аудио без повышения качества
        конвертацией.
      </p>
      {busy ? (
        <div className="format-loading">
          <Spinner label="Проверяем доступное качество…" />
        </div>
      ) : error ? (
        <div className="dialog-error">
          <WarningCircle size={24} />
          <p role="alert">{error}</p>
          <button className="text-button" onClick={load}>
            <ArrowClockwise size={16} />
            Повторить
          </button>
        </div>
      ) : formats.length ? (
        <fieldset className="format-options">
          <legend>Доступное качество</legend>
          {formats.map((f) => (
            <label className={'format-option ' + (selected === f.id ? 'checked' : '')} key={f.id}>
              <input
                type="radio"
                name="format"
                value={f.id}
                checked={selected === f.id}
                onChange={() => setSelected(f.id)}
              />
              <span>
                <strong>{f.label}</strong>
                <small>
                  {f.lossless ? 'Исходная запись без потерь' : 'Аудио со сжатием с потерями'}
                  {f.sample_rate ? ' · ' + f.sample_rate / 1000 + ' кГц' : ''}
                </small>
              </span>
              {f.lossless && <span className="quality-badge lossless">LOSSLESS</span>}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="muted">Сервис не предоставил доступных аудиоформатов.</p>
      )}
      <div className="dialog-footer">
        <button className="secondary" onClick={close}>
          Отмена
        </button>
        <button
          className="primary"
          disabled={busy || !formats.some((f) => f.id === selected)}
          onClick={() => choose(formats.find((f) => f.id === selected)!)}
        >
          <Check size={17} />
          Выбрать
        </button>
      </div>
    </dialog>
  );
}

function Connections({
  connections,
  refresh,
  settings,
  saveSettings,
  onError,
  onNotice,
}: {
  connections: Connection[];
  refresh: () => Promise<void>;
  settings: Settings | null;
  saveSettings: (s: Settings) => Promise<void>;
  onError: (e: string) => void;
  onNotice: (s: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [appleUser, setAppleUser] = useState(''),
    [applePassword, setApplePassword] = useState(''),
    [challenge, setChallenge] = useState(''),
    [code, setCode] = useState('');
  const [wrapper, setWrapper] = useState(settings?.wrapper_url || 'http://127.0.0.1:8080');
  async function save(name: string) {
    setBusy(name);
    try {
      await api('/connections/' + name, {
        method: 'PUT',
        body: JSON.stringify({ value: values[name] }),
      });
      setValues((prev) => ({ ...prev, [name]: '' }));
      onNotice('Данные сохранены в хранилище Windows');
      await refresh();
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy('');
    }
  }
  async function remove(name: string) {
    try {
      await api('/connections/' + name, { method: 'DELETE' });
      await refresh();
      onNotice('Данные подключения удалены');
    } catch (e) {
      onError(errorText(e));
    }
  }
  async function login() {
    setBusy('apple');
    try {
      const result = await post<{ state: string; challenge_id?: string }>(
        challenge ? '/apple/challenge' : '/apple/login',
        challenge
          ? { challenge_id: challenge, code }
          : { username: appleUser, password: applePassword },
      );
      setApplePassword('');
      setCode('');
      if (result.state === 'challenge') setChallenge(result.challenge_id || '');
      else {
        setChallenge('');
        onNotice('Вход в Apple Music выполнен');
        await refresh();
      }
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy('');
      setApplePassword('');
    }
  }
  function secretField(name: string, label: string, placeholder = 'Вставь значение') {
    return (
      <div className="credential-field">
        <label htmlFor={name}>{label}</label>
        <div className="inline-field">
          <input
            id={name}
            type="password"
            autoComplete="off"
            value={values[name] || ''}
            placeholder={placeholder}
            onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
          />
          <button
            className="secondary"
            disabled={!values[name]?.trim() || Boolean(busy)}
            onClick={() => void save(name)}
          >
            {busy === name ? <CircleNotch className="spin" /> : 'Сохранить'}
          </button>
          <button
            className="icon-button"
            title="Удалить сохранённые данные"
            aria-label={'Удалить ' + label}
            onClick={() => void remove(name)}
          >
            <Trash size={18} />
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      <PageHeading
        eyebrow="ТВОИ СЕРВИСЫ"
        title="Подключения"
        description="Подключи подписки один раз. Источник и качество выбираешь при скачивании."
      />
      <div className="section-heading">
        <p className="muted">
          Токены хранятся в Windows Credential Manager. Пароль Apple передаётся только локальному
          Wrapper.
        </p>
        <button
          className="text-button"
          disabled={Boolean(busy)}
          onClick={() => {
            setBusy('refresh');
            void refresh().finally(() => setBusy(''));
          }}
        >
          <ArrowClockwise size={16} />
          Проверить
        </button>
      </div>
      <div className="connections-list">
        {(['youtube', 'yandex', 'apple', 'spotify'] as Source[]).map((source) => {
          const connection = connections.find((c) => c.source === source);
          return (
            <section className="connection-panel" key={source}>
              <div className="connection-title">
                <span className={'source-logo big ' + source}>
                  <SourceIcon source={source} size={26} />
                </span>
                <div>
                  <h2>{names[source]}</h2>
                  <p>{connection?.message || 'Проверяем подключение…'}</p>
                </div>
                <span className={'connection-state ' + connection?.state}>
                  {connection?.download_verified
                    ? 'Загрузка проверена'
                    : connection?.state === 'connected'
                      ? 'Подключено'
                      : source === 'youtube'
                        ? 'Без аккаунта'
                        : connection?.state === 'disconnected'
                          ? 'Не подключено'
                          : 'Не проверено'}
                </span>
              </div>
              {source === 'youtube' && (
                <p className="connection-note">
                  Доступно исходное AAC/Opus со сжатием с потерями. Для некоторых записей
                  потребуется Deno — его путь можно указать в настройках.
                </p>
              )}
              {source === 'yandex' && (
                <>
                  <p className="connection-note">
                    Аккаунт с Яндекс Плюсом. FLAC предлагается только после проверки конкретного
                    трека.
                  </p>
                  {secretField('yandex_token', 'OAuth-токен Яндекс Музыки')}
                  <details>
                    <summary>Как подключить Яндекс Музыку</summary>
                    <p>
                      Используй способ получения OAuth-токена из документации загрузчика. Войди на
                      странице Яндекса в свой аккаунт и вставь полученный токен в поле выше.
                    </p>
                    <a
                      href="https://github.com/llistochek/yandex-music-downloader#получение-данных-для-авторизации"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Открыть инструкцию разработчика <ArrowSquareOut size={14} />
                    </a>
                  </details>
                </>
              )}
              {source === 'apple' && (
                <>
                  <div className="credential-field">
                    <label htmlFor="wrapper-url">Адрес локального Wrapper v2 1.0.0</label>
                    <div className="inline-field">
                      <input
                        id="wrapper-url"
                        value={wrapper}
                        onChange={(e) => setWrapper(e.target.value)}
                      />
                      <button
                        className="secondary"
                        disabled={!settings || Boolean(busy)}
                        onClick={() =>
                          settings &&
                          void saveSettings({ ...settings, wrapper_url: wrapper })
                            .then(refresh)
                            .catch((e) => onError(errorText(e)))
                        }
                      >
                        Сохранить
                      </button>
                    </div>
                  </div>
                  <details className="apple-setup">
                    <summary>Подготовка Apple Music на Windows</summary>
                    <ol>
                      <li>Установи Docker Desktop с WSL2 и Linux-контейнерами.</li>
                      <li>
                        Подготовь Wrapper v2 1.0.0 по инструкции разработчика. Для сборки нужна
                        собственная копия Apple Music APK 3.6.0-beta, build 1109.
                      </li>
                      <li>Запусти контейнер с привязкой только к 127.0.0.1:8080.</li>
                      <li>
                        Нажми «Проверить» и выполни вход ниже. При необходимости введи код
                        двухфакторной авторизации.
                      </li>
                    </ol>
                    <p>
                      Lumos не устанавливает Docker, не получает APK и не запускает контейнеры
                      автоматически.
                    </p>
                    <a
                      href="https://github.com/glomatico/wrapper-v2#requirements"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Инструкция Wrapper v2 <ArrowSquareOut size={14} />
                    </a>
                  </details>
                  <form
                    className="apple-login"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void login();
                    }}
                  >
                    {challenge ? (
                      <label>
                        Код подтверждения
                        <input
                          aria-label="Код подтверждения Apple"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                        />
                      </label>
                    ) : (
                      <>
                        <label>
                          Apple Account
                          <input
                            type="email"
                            autoComplete="username"
                            value={appleUser}
                            onChange={(e) => setAppleUser(e.target.value)}
                            placeholder="name@example.com"
                          />
                        </label>
                        <label>
                          Пароль
                          <input
                            type="password"
                            autoComplete="current-password"
                            value={applePassword}
                            onChange={(e) => setApplePassword(e.target.value)}
                          />
                        </label>
                      </>
                    )}
                    <button
                      className="secondary"
                      type="submit"
                      disabled={
                        Boolean(busy) ||
                        (challenge ? code.length !== 6 : !appleUser || !applePassword)
                      }
                    >
                      {busy === 'apple' ? (
                        <Spinner label="Вход…" />
                      ) : challenge ? (
                        'Подтвердить код'
                      ) : (
                        'Войти через Wrapper'
                      )}
                    </button>
                  </form>
                </>
              )}
              {source === 'spotify' && (
                <>
                  <p className="connection-note">
                    Используется только для чтения ссылок и поиска соответствий. Создай приложение в
                    Spotify Developer Dashboard и укажи его данные. Доступность альбомов и
                    плейлистов зависит от разрешений API твоего приложения.
                  </p>
                  {secretField('spotify_client_id', 'Spotify Client ID')}
                  {secretField('spotify_client_secret', 'Spotify Client Secret')}
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Spotify Developer Dashboard <ArrowSquareOut size={14} />
                  </a>
                </>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function SettingsPage({
  settings,
  save,
  onError,
}: {
  settings: Settings;
  save: (s: Settings) => Promise<void>;
  onError: (e: string) => void;
}) {
  const [draft, setDraft] = useState(settings),
    [busy, setBusy] = useState(false),
    [diagnostics, setDiagnostics] = useState<{
      packages: Record<string, string | null>;
      ffmpeg: string | null;
      deno: string | null;
      docker: string | null;
      wrapper_required: string;
    } | null>(null);
  useEffect(() => {
    api<typeof diagnostics>('/diagnostics')
      .then(setDiagnostics)
      .catch((e) => onError(errorText(e)));
  }, [onError]);
  const field = (key: keyof Settings, value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));
  return (
    <>
      <PageHeading
        eyebrow="СДЕЛАЙ ПО-СВОЕМУ"
        title="Настройки"
        description="Место для музыки, внешний вид и инструменты загрузки."
      />
      <form
        className="settings-form"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          void save(draft)
            .catch((e) => onError(errorText(e)))
            .finally(() => setBusy(false));
        }}
      >
        <section>
          <h2>Библиотека</h2>
          <label>
            Папка для скачанной музыки
            <input
              value={draft.download_dir}
              onChange={(e) => field('download_dir', e.target.value)}
            />
            <small>
              Абсолютный путь к локальной папке. Внутри — исполнитель, альбом и номер трека.
            </small>
          </label>
          <label>
            Регион каталога Apple Music
            <input
              maxLength={2}
              value={draft.storefront}
              onChange={(e) => field('storefront', e.target.value.toLowerCase())}
            />
          </label>
        </section>
        <section>
          <h2>Внешний вид</h2>
          <label>
            Тема
            <select
              aria-label="Тема"
              value={draft.theme}
              onChange={(e) => field('theme', e.target.value)}
            >
              <option value="system">Как в системе</option>
              <option value="light">Светлая</option>
              <option value="dark">Тёмная</option>
            </select>
          </label>
        </section>
        <section>
          <h2>Инструменты</h2>
          <p className="muted">
            FFmpeg включён в зависимости проекта. При необходимости укажи свой исполняемый файл.
          </p>
          <label>
            FFmpeg
            <input
              value={draft.ffmpeg_path}
              placeholder="Автоматически"
              onChange={(e) => field('ffmpeg_path', e.target.value)}
            />
          </label>
          <label>
            Deno
            <input
              value={draft.deno_path}
              placeholder="Путь к deno.exe (при необходимости)"
              onChange={(e) => field('deno_path', e.target.value)}
            />
          </label>
        </section>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? (
            <Spinner label="Сохраняем…" />
          ) : (
            <>
              <Check size={18} />
              Сохранить настройки
            </>
          )}
        </button>
      </form>
      <section className="diagnostics">
        <h2>Диагностика</h2>
        {diagnostics ? (
          <>
            <dl>
              {Object.entries(diagnostics.packages).map(([name, version]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{version || 'Не установлен'}</dd>
                </div>
              ))}
              <div>
                <dt>FFmpeg</dt>
                <dd>{diagnostics.ffmpeg ? 'Доступен' : 'Не найден'}</dd>
              </div>
              <div>
                <dt>Deno</dt>
                <dd>{diagnostics.deno ? 'Найден' : 'Не найден — нужен для части видео'}</dd>
              </div>
              <div>
                <dt>Docker</dt>
                <dd>{diagnostics.docker ? 'Найден' : 'Не найден в PATH'}</dd>
              </div>
              <div>
                <dt>Apple Wrapper</dt>
                <dd>Требуется v{diagnostics.wrapper_required}</dd>
              </div>
            </dl>
            <p className="muted">
              Наличие инструмента не подтверждает доступность конкретной записи. Проверка
              подключений находится в соседнем разделе.
            </p>
          </>
        ) : (
          <Spinner />
        )}
      </section>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
