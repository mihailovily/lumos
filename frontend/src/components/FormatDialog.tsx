import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowClockwise, Check, WarningCircle, X } from '@phosphor-icons/react';
import type { Format, Item } from '../api';
import { names, post } from '../api';
import { Artwork, SourceIcon, Spinner, errorText } from './shared';

export function FormatDialog({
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
        <span className="eyebrow">Качество аудио</span>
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
