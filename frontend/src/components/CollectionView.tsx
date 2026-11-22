import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowLeft, Check, DownloadSimple } from '@phosphor-icons/react';
import type { Resolved } from '../api';
import { names } from '../api';
import { Artwork } from './shared';
import { TrackList } from './TrackList';
import type { TrackActions } from './TrackList';

export function CollectionView({
  resolved,
  actions,
  onBack,
  onDownload,
}: {
  resolved: Resolved;
  actions: TrackActions;
  onBack: () => void;
  onDownload: () => void;
}) {
  const [selecting, setSelecting] = useState(false);
  const summary = resolved.collection || {
    kind: 'playlist',
    title: resolved.title,
    artist: '',
    artwork: '',
    description: '',
    year: null,
  };
  const album = summary.kind === 'album';
  const selected = resolved.items.filter((item) => actions.choices[item.id]).length;
  const minutes = Math.ceil(resolved.items.reduce((total, item) => total + item.duration, 0) / 60);
  const art = summary.artwork?.startsWith('https://') ? summary.artwork : '';
  return (
    <section
      className={'collection-view ' + (album ? 'is-album' : 'is-playlist')}
      style={
        {
          '--collection-art': art ? `url("${art.replaceAll('"', '%22')}")` : 'none',
        } as CSSProperties
      }
    >
      <button className="back-button" onClick={onBack}>
        <ArrowLeft size={18} />
        Поиск
      </button>
      <div className="collection-hero">
        <Artwork item={summary} large />
        <div className="collection-info">
          <div>
            <h1>{summary.title}</h1>
            {summary.artist && <p className="collection-artist">{summary.artist}</p>}
            <p className="collection-kind">
              {summary.kind === 'album'
                ? 'Альбом'
                : summary.kind === 'playlist'
                  ? 'Плейлист'
                  : 'Трек'}
              {summary.year ? ' · ' + summary.year : ''} · {names[resolved.source]}
            </p>
          </div>
          {summary.description && <p className="collection-description">{summary.description}</p>}
          <div className="collection-buttons">
            <button
              className="collection-primary"
              aria-label={selecting ? 'Завершить выбор' : 'Выбрать треки'}
              onClick={() => setSelecting(!selecting)}
            >
              <Check size={18} />
              {selecting ? 'Готово' : 'Выбрать'}
            </button>
            {selected > 0 && (
              <button
                className="collection-download"
                aria-label="Скачать выбранные композиции"
                disabled={actions.busy}
                onClick={onDownload}
              >
                <DownloadSimple size={20} />
                <span>Скачать ({selected})</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <TrackList
        items={resolved.items}
        variant={album ? 'album' : 'playlist'}
        selecting={selecting}
        {...actions}
      />
      <p className="collection-total">
        {resolved.items.length} композиций{minutes ? ' · ' + minutes + ' мин.' : ''}
      </p>
    </section>
  );
}
