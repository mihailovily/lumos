import {
  ArrowRight,
  ClockCounterClockwise,
  MagnifyingGlass,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type { Item, Job, Search, Source } from '../api';
import { names } from '../api';
import { ActionMenu, Artwork, Spinner, SourceIcon } from './shared';
import { TrackList } from './TrackList';
import type { TrackActions } from './TrackList';

type Props = {
  query: string;
  setQuery: (value: string) => void;
  kind: Item['kind'];
  setKind: (value: Item['kind']) => void;
  search: Search | null;
  busy: boolean;
  jobs: Job[];
  run: (query: string) => void;
  open: (item: Item) => void;
  onConnections: () => void;
  onLibrary: () => void;
  actions: TrackActions;
};

function MediaGrid({ items, open }: { items: Item[]; open: (item: Item) => void }) {
  return (
    <div className="media-grid">
      {items.map((item) => (
        <article className="media-card" key={item.id}>
          <button
            className="artwork-button"
            aria-label={'Открыть ' + item.title}
            onClick={() => open(item)}
          >
            <Artwork item={item} large />
          </button>
          <button className="media-title" onClick={() => open(item)}>
            {item.title}
          </button>
          <p>{item.artist || names[item.source]}</p>
        </article>
      ))}
    </div>
  );
}

export function SearchPage({
  query,
  setQuery,
  kind,
  setKind,
  search,
  busy,
  jobs,
  run,
  open,
  onConnections,
  onLibrary,
  actions,
}: Props) {
  const history = jobs.filter((job) => job.status === 'complete').slice(0, 8);
  return (
    <section className="search-page">
      <form
        className="search-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          run(query);
        }}
      >
        <div className="search-field">
          <MagnifyingGlass size={18} />
          <input
            aria-label="Ссылка или название музыки"
            placeholder="Поиск"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              className="clear-search icon-button"
              type="button"
              aria-label="Очистить поиск"
              onClick={() => setQuery('')}
            >
              <X size={15} />
            </button>
          )}
          <button
            className="search-submit"
            type="submit"
            disabled={!query.trim() || busy}
            aria-label="Найти"
          >
            {busy ? <Spinner label="" /> : <ArrowRight size={18} />}
          </button>
        </div>
        <div className="segmented" aria-label="Тип поиска">
          {(['track', 'album', 'playlist'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {value === 'track' ? 'Треки' : value === 'album' ? 'Альбомы' : 'Плейлисты'}
            </button>
          ))}
        </div>
      </form>
      <div className="search-heading">
        <h1>{search ? 'Результаты поиска' : 'Поиск'}</h1>
      </div>
      {search ? (
        <div className="search-results">
          {Object.entries(search.sources).map(
            ([source, group]) =>
              group && (
                <section className="source-results" key={source}>
                  <header className="section-heading">
                    <h2>
                      <SourceIcon source={source as Source} />
                      {names[source as Source]}
                    </h2>
                    {group.state === 'complete' && <span>{group.items.length} найдено</span>}
                  </header>
                  {group.state === 'loading' ? (
                    <div className="loading-line">
                      <Spinner label="Поиск…" />
                    </div>
                  ) : group.state === 'error' ? (
                    <div className="source-error">
                      <WarningCircle size={18} />
                      <p>{group.message}</p>
                      <button className="text-button" onClick={onConnections}>
                        Подключения
                      </button>
                    </div>
                  ) : group.items.length ? (
                    group.items[0].kind === 'track' ? (
                      <TrackList items={group.items} {...actions} />
                    ) : (
                      <MediaGrid items={group.items} open={open} />
                    )
                  ) : (
                    <p className="empty-inline">Ничего не найдено</p>
                  )}
                </section>
              ),
          )}
        </div>
      ) : busy ? (
        <div className="search-busy">
          <Spinner label="Получаем информацию о музыке…" />
        </div>
      ) : history.length ? (
        <section className="history-section">
          <header className="section-heading">
            <h2>Недавно загружено</h2>
            <button className="text-button" onClick={onLibrary}>
              Моя музыка <ArrowRight size={14} />
            </button>
          </header>
          <div className="media-grid history-grid">
            {history.map((job) => (
              <article className="media-card" key={job.id}>
                <button
                  className="artwork-button"
                  aria-label={'Открыть ' + job.item.title + ' в библиотеке'}
                  onClick={onLibrary}
                >
                  <Artwork item={job.item} large />
                </button>
                <div className="media-card-title">
                  <button className="media-title" onClick={onLibrary}>
                    {job.item.title}
                  </button>
                  <ActionMenu
                    label={'Действия: ' + job.item.title}
                    actions={[{ label: 'Сохранить файл', href: '/api/v1/files/' + job.id }]}
                  />
                </div>
                <p>{job.item.artist}</p>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <div className="search-empty">
          <MagnifyingGlass size={44} weight="light" />
          <h2>Найдите музыку</h2>
          <p>
            Название композиции, исполнитель
            <br />
            или ссылка на трек, альбом, плейлист.
          </p>
          <span>
            <ClockCounterClockwise size={16} />
            Здесь появятся ваши недавние загрузки
          </span>
        </div>
      )}
    </section>
  );
}
