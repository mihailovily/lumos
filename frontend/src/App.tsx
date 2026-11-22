import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle, DownloadSimple, WarningCircle, X } from '@phosphor-icons/react';
import type { Connection, Format, Item, Job, Resolved, Search, Settings, Source } from './api';
import { api, post } from './api';
import { Shell } from './components/Shell';
import type { Page } from './components/Shell';
import { SearchPage } from './components/SearchPage';
import { CollectionView } from './components/CollectionView';
import { DownloadsPage, LibraryPage } from './components/LibraryPages';
import { Connections, SettingsPage } from './components/ServicePages';
import { FormatDialog } from './components/FormatDialog';
import { errorText } from './components/shared';
import type { Choice, TrackActions } from './components/TrackList';

export function App() {
  const [page, setPage] = useState<Page>('search');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Item['kind']>('track');
  const [sources, setSources] = useState<Source[]>(['youtube', 'yandex', 'apple']);
  const [search, setSearch] = useState<Search | null>(null);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]),
    [settings, setSettings] = useState<Settings | null>(null),
    [connections, setConnections] = useState<Connection[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [modal, setModal] = useState<Item | null>(null);
  const searchId = useRef('');
  const operation = useRef(0);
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
    let mounted = true;
    api<Settings>('/settings')
      .then((value) => {
        if (mounted) setSettings(value);
      })
      .catch((e) => {
        if (mounted) setError(errorText(e));
      });
    void refreshJobs();
    void refreshConnections();
    const events = new EventSource('/api/v1/events');
    const updateSearch = () => {
      const id = searchId.current;
      if (id)
        void api<Search>('/search/' + id)
          .then((value) => {
            if (mounted && searchId.current === id) setSearch(value);
          })
          .catch(() => {});
    };
    events.addEventListener('jobs', refreshJobs);
    events.addEventListener('search', updateSearch);
    events.addEventListener('ready', () => {
      void refreshJobs();
      updateSearch();
    });
    return () => {
      mounted = false;
      events.close();
    };
  }, [refreshJobs, refreshConnections]);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      document.documentElement.dataset.theme =
        settings?.theme === 'system'
          ? media.matches
            ? 'dark'
            : 'light'
          : settings?.theme || 'dark';
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [settings?.theme]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 4000);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  function navigate(next: Page) {
    setPage(next);
    setError('');
    window.scrollTo(0, 0);
  }
  async function runSearch(text: string, reference?: Item) {
    if (!text.trim() || busy) return;
    const current = ++operation.current;
    setBusy(true);
    setError('');
    setPage('search');
    try {
      if (/^https?:\/\//i.test(text.trim())) {
        searchId.current = '';
        setSearch(null);
        const data = await post<Resolved>('/resolve', { url: text.trim() });
        if (current === operation.current) setResolved(data);
      } else {
        if (!reference) setResolved(null);
        const data = await post<Search>('/search', {
          query: text.trim(),
          kind: reference ? 'track' : kind,
          sources,
          reference_id: reference?.id,
        });
        if (current === operation.current) {
          searchId.current = data.id;
          setSearch(data);
          const latest = await api<Search>('/search/' + data.id);
          if (searchId.current === data.id) setSearch(latest);
        }
      }
      window.scrollTo(0, 0);
    } catch (e) {
      setError(errorText(e));
    } finally {
      if (current === operation.current) setBusy(false);
    }
  }
  function openItem(item: Item) {
    setQuery(item.url);
    void runSearch(item.url);
  }
  function compare(item: Item) {
    const value = [item.artist, item.title, item.version].filter(Boolean).join(' ');
    setQuery(value);
    void runSearch(value, item);
  }
  function remove(id: string) {
    setChoices((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }
  async function enqueue(selection = Object.values(choices)) {
    if (!selection.length || busy) return;
    setBusy(true);
    setError('');
    try {
      await post('/jobs', {
        items: selection.map((choice) => ({
          item_id: choice.item.id,
          format_id: choice.format.id,
        })),
      });
      setChoices((previous) => {
        const next = { ...previous };
        for (const choice of selection) delete next[choice.item.id];
        return next;
      });
      setNotice(`Добавлено в очередь: ${selection.length}`);
      await refreshJobs();
      navigate('downloads');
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
    setSettings(await api<Settings>('/settings', { method: 'PUT', body: JSON.stringify(next) }));
    setNotice('Настройки сохранены');
  }
  const trackActions: TrackActions = {
    choices,
    busy,
    onQuality: setModal,
    onCompare: compare,
    onRemove: remove,
    onDownload: (item) => {
      const choice = choices[item.id];
      if (choice) void enqueue([choice]);
    },
  };
  const count = Object.keys(choices).length;
  return (
    <Shell
      page={page}
      navigate={navigate}
      activeCount={jobs.filter((job) => ['running', 'queued'].includes(job.status)).length}
    >
      {error && (
        <div className="alert" role="alert">
          <WarningCircle size={19} />
          <span>{error}</span>
          <button className="icon-button" aria-label="Закрыть ошибку" onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {page === 'search' &&
        (resolved && !search ? (
          <CollectionView
            key={resolved.items[0]?.id || resolved.title}
            resolved={resolved}
            actions={trackActions}
            onBack={() => {
              setResolved(null);
              setQuery('');
            }}
            onDownload={() => void enqueue()}
          />
        ) : (
          <SearchPage
            query={query}
            setQuery={setQuery}
            kind={kind}
            setKind={setKind}
            sources={sources}
            setSources={setSources}
            search={search}
            busy={busy}
            jobs={jobs}
            run={(value) => void runSearch(value)}
            open={openItem}
            onConnections={() => navigate('connections')}
            onLibrary={() => navigate('library')}
            actions={trackActions}
          />
        ))}
      {page === 'downloads' && (
        <DownloadsPage
          jobs={jobs}
          action={(path) => void action(path)}
          onSearch={() => navigate('search')}
        />
      )}
      {page === 'library' && <LibraryPage jobs={jobs} action={(path) => void action(path)} />}
      {page === 'connections' && (
        <div className="standard-page">
          <Connections
            connections={connections}
            refresh={refreshConnections}
            settings={settings}
            saveSettings={saveSettings}
            onError={setError}
            onNotice={setNotice}
          />
        </div>
      )}
      {page === 'settings' && settings && (
        <div className="standard-page">
          <SettingsPage settings={settings} save={saveSettings} onError={setError} />
        </div>
      )}
      {count > 0 && (
        <aside className="selection-bar" aria-label="Выбранные композиции">
          <span>
            <CheckCircle size={19} />
            <strong>Выбрано: {count}</strong>
          </span>
          <button className="text-button" onClick={() => setChoices({})}>
            Очистить
          </button>
          <button className="primary" disabled={busy} onClick={() => void enqueue()}>
            <DownloadSimple size={17} />
            Скачать выбранное
          </button>
        </aside>
      )}
      {notice && (
        <div className="toast" role="status">
          <CheckCircle size={18} />
          {notice}
        </div>
      )}
      {modal && (
        <FormatDialog
          item={modal}
          existing={choices[modal.id]?.format.id}
          close={() => setModal(null)}
          choose={(format: Format) => {
            setChoices((previous) => ({ ...previous, [modal.id]: { item: modal, format } }));
            setModal(null);
          }}
        />
      )}
    </Shell>
  );
}
