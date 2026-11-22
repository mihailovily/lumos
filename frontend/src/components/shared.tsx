import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AppleLogo,
  CircleNotch,
  DotsThree,
  MusicNotes,
  Waveform,
  YoutubeLogo,
} from '@phosphor-icons/react';
import type { Item, Source } from '../api';

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Не удалось выполнить действие';

export function SourceIcon({ source, size = 18 }: { source: Source; size?: number }) {
  return source === 'youtube' ? (
    <YoutubeLogo size={size} />
  ) : source === 'apple' ? (
    <AppleLogo size={size} weight="fill" />
  ) : source === 'yandex' ? (
    <span className="ya-icon">Я</span>
  ) : (
    <Waveform size={size} />
  );
}

export function Artwork({
  item,
  large = false,
}: {
  item: Pick<Item, 'title' | 'artwork'>;
  large?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.artwork]);
  return (
    <div className={'artwork' + (large ? ' large' : '')}>
      {item.artwork && !failed ? (
        <img
          src={item.artwork}
          alt={'Обложка: ' + item.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <MusicNotes size={large ? 64 : 22} weight="fill" aria-hidden="true" />
      )}
    </div>
  );
}

export function Spinner({ label = 'Загрузка…' }: { label?: string }) {
  return (
    <span className="spinner" role="status">
      <CircleNotch size={18} className="spin" />
      {label}
    </span>
  );
}
export function PageHeading({
  title,
  description,
}: {
  title: string;
  description: string;
  eyebrow?: string;
}) {
  return (
    <header className="page-heading">
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  );
}
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

export type MenuAction = {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
};
export function ActionMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const root = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const [above, setAbove] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opened) return;
    const outside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) root.current.open = false;
    };
    const scroll = () => {
      if (root.current) root.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', scroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [opened]);
  function close() {
    if (root.current) root.current.open = false;
    trigger.current?.focus();
  }
  return (
    <details
      className={'action-menu' + (above ? ' above' : '')}
      ref={root}
      onToggle={() => {
        const el = root.current;
        setOpened(Boolean(el?.open));
        if (!el?.open) return;
        const menu = el.querySelector<HTMLElement>('[role="menu"]');
        if (menu) {
          const rect = el.getBoundingClientRect();
          const box = menu.getBoundingClientRect();
          menu.style.setProperty(
            '--menu-left',
            Math.max(8, Math.min(innerWidth - box.width - 8, rect.right - box.width)) + 'px',
          );
          menu.style.setProperty(
            '--menu-top',
            Math.max(
              8,
              rect.bottom + box.height + 10 > innerHeight
                ? rect.top - box.height - 5
                : rect.bottom + 5,
            ) + 'px',
          );
        }
        setAbove(el.getBoundingClientRect().bottom + actions.length * 40 + 16 > innerHeight);
        el.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        if (['ArrowDown', 'ArrowUp'].includes(event.key) && root.current?.open) {
          event.preventDefault();
          const items = Array.from(
            root.current.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'),
          );
          const index = items.indexOf(document.activeElement as HTMLElement);
          items[
            (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          ]?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node) && root.current)
          root.current.open = false;
      }}
    >
      <summary
        ref={trigger}
        role="button"
        aria-haspopup="menu"
        aria-expanded={opened}
        className="icon-button menu-trigger"
        aria-label={label}
        title={label}
      >
        <DotsThree size={22} weight="bold" />
      </summary>
      <div role="menu" aria-label={label}>
        {actions.map((action) =>
          action.href ? (
            <a key={action.label} role="menuitem" href={action.href} onClick={close}>
              {action.icon}
              <span>{action.label}</span>
            </a>
          ) : (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              className={action.danger ? 'danger' : ''}
              disabled={action.disabled}
              onClick={() => {
                close();
                action.onClick?.();
              }}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ),
        )}
      </div>
    </details>
  );
}
