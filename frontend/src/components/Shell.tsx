import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  DownloadSimple,
  Gear,
  List,
  MagnifyingGlass,
  MusicNotes,
  Plugs,
  X,
} from '@phosphor-icons/react';

export type Page = 'search' | 'downloads' | 'library' | 'connections' | 'settings';
const navigation = [
  { id: 'search', title: 'Поиск', icon: MagnifyingGlass },
  { id: 'downloads', title: 'Загрузки', icon: DownloadSimple },
  { id: 'library', title: 'Моя музыка', icon: MusicNotes },
  { id: 'connections', title: 'Подключения', icon: Plugs },
  { id: 'settings', title: 'Настройки', icon: Gear },
] as const;

export function Shell({
  page,
  navigate,
  onHome,
  activeCount,
  children,
}: {
  page: Page;
  navigate: (page: Page) => void;
  onHome: () => void;
  activeCount: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
      if (event.key === 'Tab') {
        const elements = [
          toggle.current,
          ...Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button') || []),
        ].filter(Boolean) as HTMLButtonElement[];
        const index = elements.indexOf(document.activeElement as HTMLButtonElement);
        if (event.shiftKey && index <= 0) {
          event.preventDefault();
          elements.at(-1)?.focus();
        } else if (!event.shiftKey && index === elements.length - 1) {
          event.preventDefault();
          elements[0]?.focus();
        }
      }
    };
    const resize = () => {
      if (innerWidth >= 768) setOpen(false);
    };
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', resize);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', resize);
    };
  }, [open]);
  function go(next: Page) {
    setOpen(false);
    navigate(next);
  }
  function links(bottom = false) {
    return navigation
      .filter((_, i) => (bottom ? i > 2 : i <= 2))
      .map((item) => (
        <button
          key={item.id}
          className={'nav-item' + (page === item.id ? ' active' : '')}
          aria-current={page === item.id ? 'page' : undefined}
          onClick={() => go(item.id)}
        >
          <item.icon size={20} />
          <span>{item.title}</span>
          {item.id === 'downloads' && activeCount > 0 ? (
            <span className="nav-count">{activeCount}</span>
          ) : null}
        </button>
      ));
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#content">
        К содержимому
      </a>
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => {
            setOpen(false);
            onHome();
          }}
        >
          lumos
        </button>
        <nav aria-label="Главная навигация">{links()}</nav>
        <nav className="sidebar-bottom" aria-label="Настройки приложения">
          {links(true)}
        </nav>
      </aside>
      <header className="mobile-header">
        <button
          ref={toggle}
          className="icon-button"
          aria-label={open ? 'Закрыть меню' : 'Открыть меню'}
          aria-expanded={open}
          aria-controls="mobile-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={25} /> : <List size={27} />}
        </button>
        <button
          className="mobile-brand"
          onClick={() => {
            setOpen(false);
            onHome();
          }}
        >
          lumos
        </button>
        <button
          className="icon-button mobile-settings"
          aria-label="Открыть настройки"
          onClick={() => go('settings')}
        >
          <Gear size={21} />
        </button>
      </header>
      {open && (
        <nav
          id="mobile-navigation"
          className="mobile-navigation"
          aria-label="Мобильная навигация"
          ref={panel}
        >
          {links()}
          <div className="nav-divider" />
          {links(true)}
        </nav>
      )}
      <div className="workspace">
        <main id="content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
