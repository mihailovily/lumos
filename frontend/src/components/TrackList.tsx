import {
  Check,
  DownloadSimple,
  MagnifyingGlass,
  Minus,
  SlidersHorizontal,
} from '@phosphor-icons/react';
import type { Format, Item } from '../api';
import { duration, names } from '../api';
import { ActionMenu, Artwork } from './shared';

export type Choice = { item: Item; format: Format };
export type TrackActions = {
  choices: Record<string, Choice>;
  onQuality: (item: Item) => void;
  onCompare: (item: Item) => void;
  onRemove: (id: string) => void;
  onDownload: (item: Item) => void;
  busy: boolean;
};
type Props = TrackActions & {
  items: Item[];
  variant?: 'album' | 'playlist' | 'search';
  selecting?: boolean;
};

export function TrackList({ items, variant = 'search', selecting = false, ...actions }: Props) {
  const playlist = variant === 'playlist';
  return (
    <div
      className={'track-list ' + variant}
      role="table"
      aria-label={
        playlist
          ? 'Композиции плейлиста'
          : variant === 'album'
            ? 'Композиции альбома'
            : 'Найденные композиции'
      }
    >
      {playlist && (
        <div className="track-columns" role="row">
          <span role="columnheader">Название</span>
          <span role="columnheader">Исполнитель</span>
          <span role="columnheader">Альбом</span>
          <span role="columnheader">Время</span>
          <span />
        </div>
      )}
      {items.map((item, index) => {
        const choice = actions.choices[item.id];
        const menu = [
          {
            label: 'Найти в других источниках',
            icon: <MagnifyingGlass size={17} />,
            onClick: () => actions.onCompare(item),
            disabled: actions.busy,
          },
        ];
        if (item.source !== 'spotify')
          menu.push({
            label: choice ? 'Изменить качество' : 'Выбрать качество',
            icon: <SlidersHorizontal size={17} />,
            onClick: () => actions.onQuality(item),
            disabled: actions.busy,
          });
        if (choice) {
          menu.push({
            label: 'Скачать выбранный формат',
            icon: <DownloadSimple size={17} />,
            onClick: () => actions.onDownload(item),
            disabled: actions.busy,
          });
          menu.push({
            label: 'Убрать из выбора',
            icon: <Minus size={17} />,
            onClick: () => actions.onRemove(item.id),
            disabled: false,
          });
        }
        return (
          <div className={'track-row' + (choice ? ' selected' : '')} role="row" key={item.id}>
            <div className="track-title-cell" role="cell">
              {selecting && item.source !== 'spotify' ? (
                <button
                  className={'select-track' + (choice ? ' checked' : '')}
                  role="checkbox"
                  aria-checked={Boolean(choice)}
                  aria-label={'Выбрать ' + item.title}
                  onClick={() => (choice ? actions.onRemove(item.id) : actions.onQuality(item))}
                >
                  {choice ? <Check size={15} weight="bold" /> : null}
                </button>
              ) : variant === 'album' ? (
                <span className="track-number">{item.track_number || index + 1}</span>
              ) : null}
              <button
                type="button"
                className="track-open"
                disabled={actions.busy}
                aria-label={
                  (item.source === 'spotify' ? 'Найти соответствия: ' : 'Выбрать качество: ') +
                  item.title
                }
                onClick={() =>
                  item.source === 'spotify' ? actions.onCompare(item) : actions.onQuality(item)
                }
              >
                {variant !== 'album' && <Artwork item={item} />}
                <span className="track-info">
                  <span className="track-title">
                    {item.title}
                    {item.version && <span className="edition"> ({item.version})</span>}
                  </span>
                  {playlist && (
                    <span className="track-mobile-artist">{item.artist || names[item.source]}</span>
                  )}
                  {!playlist && (
                    <span className="track-artist">{item.artist || names[item.source]}</span>
                  )}
                  {item.match_note && (
                    <span
                      className={
                        'match-note' + (item.match_note.includes('Отличается') ? ' mismatch' : '')
                      }
                    >
                      {item.match_note}
                      {item.match_score !== null
                        ? ' · ' + Math.round(item.match_score * 100) + '%'
                        : ''}
                    </span>
                  )}
                </span>
              </button>
              {choice && (
                <span className={'quality-badge' + (choice.format.lossless ? ' lossless' : '')}>
                  {choice.format.lossless
                    ? 'Lossless'
                    : choice.format.codec.startsWith('mp4a')
                      ? 'AAC'
                      : choice.format.codec.toUpperCase()}
                </span>
              )}
            </div>
            {playlist && (
              <>
                <span className="track-column artist" role="cell">
                  {item.artist || '—'}
                </span>
                <span className="track-column album-name" role="cell">
                  {item.album || '—'}
                </span>
              </>
            )}
            <span className="track-duration" role="cell">
              {duration(item.duration)}
            </span>
            <div className="track-menu" role="cell">
              <ActionMenu label={'Действия: ' + item.title} actions={menu} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
