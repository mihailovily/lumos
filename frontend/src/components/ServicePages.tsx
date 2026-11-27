import { useEffect, useState } from 'react';
import { ArrowClockwise, ArrowSquareOut, Check, CircleNotch, Trash } from '@phosphor-icons/react';
import type { Connection, Settings, Source } from '../api';
import { api, names, post, defaultSearchSources } from '../api';
import { PageHeading, SourceIcon, Spinner, errorText } from './shared';

export function Connections({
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

export function SettingsPage({
  settings,
  save,
  onError,
}: {
  settings: Settings;
  save: (s: Settings) => Promise<void>;
  onError: (e: string) => void;
}) {
  const [sourceError, setSourceError] = useState(false);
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
          if (!draft.search_sources.length) {
            setSourceError(true);
            return;
          }
          setSourceError(false);
          setBusy(true);
          void save(draft)
            .catch((e) => onError(errorText(e)))
            .finally(() => setBusy(false));
        }}
      >
        <section aria-labelledby="search-sources-heading">
          <h2 id="search-sources-heading">Источники поиска</h2>
          {defaultSearchSources.map((source) => (
            <label className="settings-source-toggle" key={source}>
              <span>
                <SourceIcon source={source} />
                {names[source]}
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label={names[source]}
                checked={draft.search_sources.includes(source)}
                aria-invalid={sourceError || undefined}
                aria-describedby={sourceError ? 'search-sources-error' : undefined}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setDraft((previous) => ({
                    ...previous,
                    search_sources: enabled
                      ? [...previous.search_sources, source]
                      : previous.search_sources.filter((value) => value !== source),
                  }));
                  setSourceError(false);
                }}
              />
            </label>
          ))}
          {sourceError && (
            <p className="source-selection-error" id="search-sources-error" role="alert">
              Выбери хотя бы один источник поиска.
            </p>
          )}
        </section>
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
