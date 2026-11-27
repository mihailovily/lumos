import { test, expect, type Page } from '@playwright/test';

const item = (source = 'youtube', id = 'one', title = 'Тестовая композиция') => ({
  id,
  source,
  source_id: id,
  url:
    source === 'youtube'
      ? 'https://www.youtube.com/watch?v=jNQXAC9IVRw'
      : source === 'spotify'
        ? 'https://open.spotify.com/track/abc'
        : 'https://music.apple.com/us/song/123',
  kind: 'track',
  title,
  artist: 'Тестовый исполнитель',
  album: 'Тестовый альбом',
  artwork: '',
  duration: 180,
  version: '',
  track_number: 1,
  disc_number: 1,
  match_score: null,
  match_note: '',
});
const opus = {
  id: '251',
  codec: 'opus',
  label: 'OPUS · 128 кбит/с · с потерями',
  lossless: false,
  bitrate: 128,
  sample_rate: 48000,
};
const alac = {
  id: 'alac-lossless',
  codec: 'alac-lossless',
  label: 'ALAC · без потерь',
  lossless: true,
  bitrate: 0,
  sample_rate: 44100,
};

async function mockApi(page: Page, { formatError = false } = {}) {
  let settings = {
    search_sources: ['youtube', 'yandex', 'apple'],
    download_dir: 'C:\Music',
    theme: 'dark',
    storefront: 'us',
    wrapper_url: 'http://127.0.0.1:8080',
    ffmpeg_path: '',
    deno_path: '',
  };
  let search: any = null;
  let searchKind = 'track';
  let jobs: any[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname.replace('/api/v1', '');
    const body = request.method() === 'GET' ? {} : request.postDataJSON() || {};
    let data: any = {};
    let status = 200;
    if (p === '/events')
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'event: ready\ndata: {}\n\n',
      });
    if (p === '/settings') {
      if (request.method() === 'PUT') settings = body;
      data = settings;
    } else if (p === '/jobs' && request.method() === 'POST') {
      jobs = body.items.map((selection: any, index: number) => ({
        id: 'job-' + index,
        item: item(selection.item_id === 'apple-one' ? 'apple' : 'youtube', selection.item_id),
        format: selection.format_id === '251' ? opus : alac,
        status: 'complete',
        progress: 100,
        stage: 'Готово',
        error: '',
        path: 'C:\Music\track.m4a',
        actual: {
          codec: 'alac',
          lossless: selection.format_id !== '251',
          duration: 180,
          sample_rate: 44100,
          bit_depth: 16,
          size: 12000000,
        },
      }));
      data = jobs;
    } else if (p === '/jobs/clear-history') {
      jobs = jobs.map((job) => ({ ...job, history_hidden: true }));
    } else if (p === '/files/delete-all') {
      data = { results: jobs.map((job) => ({ id: job.id, ok: true })) };
      jobs = [];
    } else if (p.startsWith('/files/') && request.method() === 'DELETE') {
      jobs = jobs.filter((job) => job.id !== p.split('/')[2]);
      data = { results: [{ ok: true }] };
    } else if (p.endsWith('/history') && request.method() === 'DELETE') {
      jobs = jobs.map((job) =>
        job.id === p.split('/')[2] ? { ...job, history_hidden: true } : job,
      );
    } else if (p === '/jobs' || p === '/files') data = jobs;
    else if (p === '/connections')
      data = ['youtube', 'yandex', 'apple', 'spotify'].map((source) => ({
        source,
        state: source === 'apple' ? 'connected' : 'disconnected',
        message: source === 'yandex' ? 'Нужна авторизация' : 'Загрузка ещё не проверена',
        download_verified: false,
      }));
    else if (p.startsWith('/connections/')) data = { saved: true };
    else if (p === '/diagnostics')
      data = {
        packages: { gamdl: '4.1.1', 'yt-dlp': '2026.10.26' },
        ffmpeg: 'ffmpeg.exe',
        deno: 'deno.exe',
        docker: null,
        wrapper_required: '1.0.0',
      };
    else if (p === '/resolve') {
      const spotify = body.url.includes('spotify');
      data = {
        title: spotify ? 'Альбом из Spotify' : 'Открытый релиз',
        source: spotify ? 'spotify' : 'apple',
        collection: {
          kind: body.url.includes('playlist') || searchKind === 'playlist' ? 'playlist' : 'album',
          title: spotify ? 'Альбом из Spotify' : 'Открытый релиз',
          artist: body.url.includes('playlist') ? 'Автор плейлиста' : 'Тестовый исполнитель',
          artwork: '',
          description: body.url.includes('playlist') ? 'Описание плейлиста' : '',
          year: '2026',
        },
        items: [
          item(spotify ? 'spotify' : 'apple', 'resolved-one', 'Первая запись'),
          item(spotify ? 'spotify' : 'apple', 'resolved-two', 'Вторая запись'),
        ],
      };
    } else if (p === '/search' && request.method() === 'POST') {
      searchKind = body.kind;
      search = {
        id: 'search-one',
        query: body.query,
        sources: {
          youtube: { state: 'complete', items: [item()] },
          yandex: { state: 'error', items: [], message: 'Нужна авторизация' },
          apple: {
            state: 'complete',
            items: [
              body.kind === 'track'
                ? item('apple', 'apple-one')
                : { ...item('apple', 'apple-album', 'Найденный релиз'), kind: body.kind },
            ],
          },
        },
      };
      search.sources = Object.fromEntries(
        Object.entries(search.sources).filter(([source]) => body.sources.includes(source)),
      );
      data = search;
      status = 202;
    } else if (p.startsWith('/search/')) data = search;
    else if (p.endsWith('/formats')) {
      if (formatError) {
        status = 400;
        data = { message: 'Выбранный формат недоступен' };
      } else data = p.includes('apple') || p.includes('resolved') ? [alac] : [opus];
    }
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return errors;
}

async function go(page: Page, name: string) {
  if ((page.viewportSize()?.width || 1440) < 768)
    await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}
async function quality(page: Page, index = 0) {
  await page
    .locator('.track-row')
    .nth(index)
    .getByRole('button', { name: /^Действия:/ })
    .click();
  await page.getByRole('menuitem', { name: 'Выбрать качество', exact: true }).click();
}
async function searchFor(page: Page, text = 'Тестовая композиция') {
  await page.getByRole('textbox', { name: 'Ссылка или название музыки' }).fill(text);
  await page.getByRole('textbox', { name: 'Ссылка или название музыки' }).press('Enter');
}

test('manual source and lossy quality selection → queue → library', async ({ page }) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await searchFor(page);
  await expect(page.getByText('Нужна авторизация', { exact: true })).toBeVisible();
  expect(await page.locator('.job-row').count()).toBe(0);
  await quality(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать', exact: true })).toBeDisabled();
  await page.getByRole('radio').check();
  await expect(page.getByText('Аудио со сжатием с потерями', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(page.getByText('Выбрано: 1')).toBeVisible();
  await page.getByRole('button', { name: 'Скачать выбранное', exact: true }).click();
  await expect(page.locator('.job-status.complete')).toHaveText('Готово');
  await go(page, 'Моя музыка');
  await expect(page.locator('.library-card')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Spotify link expands metadata and cross-source matching remains manual', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await searchFor(page, 'https://open.spotify.com/album/abc');
  await expect(page.getByRole('heading', { name: 'Альбом из Spotify' })).toBeVisible();
  await page
    .locator('.track-row')
    .first()
    .getByRole('button', { name: /^Действия:/ })
    .click();
  await expect(page.getByRole('menuitem', { name: 'Выбрать качество', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('menuitem', { name: 'Найти в других источниках', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Результаты поиска' })).toBeVisible();
  await expect(page.locator('.source-results .track-row')).toHaveCount(2);
});

for (const kind of ['Альбомы', 'Плейлисты'])
  test(kind + ' opens collection layout and permits explicit batch selection', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: kind, exact: true }).click();
    await searchFor(page, 'Найденный релиз');
    await page.getByRole('button', { name: 'Открыть Найденный релиз', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Открытый релиз' })).toBeVisible();
    if (kind === 'Плейлисты') {
      await expect(
        page.getByRole('columnheader', { name: 'Исполнитель', exact: true }),
      ).toBeVisible();
    } else await expect(page.locator('.collection-view')).toHaveClass(/is-album/);
    await page.getByRole('button', { name: 'Выбрать треки', exact: true }).click();
    for (let index = 0; index < 2; index++) {
      await page.getByRole('checkbox').nth(index).click();
      await page.getByRole('radio').check();
      await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
    }
    await expect(page.getByText('Выбрано: 2')).toBeVisible();
    await page.getByRole('button', { name: 'Скачать выбранное', exact: true }).click();
    await expect(page.locator('.job-row')).toHaveCount(2);
  });

test('unavailable formats stay blocked and Escape closes quality sheet', async ({ page }) => {
  await mockApi(page, { formatError: true });
  await page.goto('/');
  await searchFor(page, 'music');
  await quality(page);
  await expect(page.getByText('Выбранный формат недоступен')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('dark/light themes, mobile navigation and responsive gutters', async ({ page }) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 1536, height: 875 });
  expect(await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(
    260,
  );
  await page.screenshot({ path: '../.local/qa/redesign/desktop-dark.png', fullPage: true });
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (width < 768) {
      await expect(page.getByRole('button', { name: 'Открыть меню', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
      await expect(page.getByRole('navigation', { name: 'Мобильная навигация' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Открыть меню', exact: true })).toBeFocused();
    }
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await page.screenshot({ path: '../.local/qa/redesign/mobile-dark.png', fullPage: true });
  await go(page, 'Настройки');
  await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption('light');
  await page.getByRole('button', { name: 'Сохранить настройки', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('status')).toBeHidden({ timeout: 7000 });
  await go(page, 'Поиск');
  await page.screenshot({ path: '../.local/qa/redesign/mobile-light.png', fullPage: true });
  await go(page, 'Подключения');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('credentials clear after saving', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await go(page, 'Подключения');
  await page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true }).fill('qa-placeholder-token');
  await page
    .locator('.credential-field')
    .filter({ has: page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true }) })
    .getByRole('button', { name: 'Сохранить', exact: true })
    .click();
  await expect(page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true })).toHaveValue('');
  expect(await page.locator('body').innerText()).not.toContain('qa-placeholder-token');
});

test('ellipsis menu supports keyboard, outside click and selection removal', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await searchFor(page);
  const trigger = page
    .locator('.track-row')
    .first()
    .getByRole('button', { name: /^Действия:/ });
  await trigger.click();
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Выбрать качество', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await quality(page);
  await page.getByRole('radio').check();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(page.locator('.track-row.selected')).toHaveCount(1);
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Убрать из выбора', exact: true }).click();
  await expect(page.locator('.selection-bar')).toHaveCount(0);
  await trigger.click();
  await page.getByRole('heading', { name: 'Результаты поиска' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('mobile collection rows keep actions accessible without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await mockApi(page);
  await page.goto('/');
  await searchFor(page, 'https://music.apple.com/us/playlist/name/pl.test');
  await expect(page.locator('.collection-hero>.artwork')).toHaveCSS('width', '270px');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await quality(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(
    await page.getByRole('dialog').evaluate((el) => Math.round(el.getBoundingClientRect().width)),
  ).toBe(360);
  await page.getByRole('radio').check();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Скачать выбранное', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('track body and keyboard open quality, brand resets search but keeps choices', async ({
  page,
}) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await searchFor(page);
  const row = page.locator('.track-row').first();
  const open = row.getByRole('button', { name: /^Выбрать качество:/ });
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await open.focus();
  await page.keyboard.press('Enter');
  await page.locator('input[type=radio]').first().check();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(page.getByLabel('Выбранные композиции')).toBeVisible();
  await page.getByRole('button', { name: 'lumos', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('textbox', { name: 'Ссылка или название музыки' })).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Результаты поиска', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByLabel('Выбранные композиции')).toBeVisible();
  expect(errors).toEqual([]);
});

test('clear history preserves library; deleting files requires confirmation', async ({ page }) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await searchFor(page);
  await page
    .locator('.track-row')
    .first()
    .getByRole('button', { name: /^Выбрать качество:/ })
    .click();
  await page.locator('input[type=radio]').first().check();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await page.getByRole('button', { name: 'Скачать выбранное', exact: true }).click();
  await page.getByRole('button', { name: 'Управление загрузками', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Очистить историю', exact: true }).click();
  await expect(page.locator('.job-row')).toHaveCount(0);
  await go(page, 'Моя музыка');
  await expect(page.locator('.library-card')).toHaveCount(1);
  await page
    .locator('.library-card')
    .getByRole('button', { name: /^Действия:/ })
    .click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('menuitem', { name: 'Удалить файл', exact: true }).click();
  await expect(page.locator('.library-card')).toHaveCount(1);
  await go(page, 'Загрузки');
  await page.getByRole('button', { name: 'Управление загрузками', exact: true }).click();
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('1, 11.4 МБ');
    await dialog.accept();
  });
  await page.getByRole('menuitem', { name: 'Удалить скачанные файлы', exact: true }).click();
  await go(page, 'Моя музыка');
  await expect(page.locator('.library-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('home ignores late collection responses and mobile brand closes navigation', async ({
  page,
}) => {
  await mockApi(page);
  let release!: () => void;
  let requested!: () => void;
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/resolve', async (route) => {
    requested();
    await pending;
    await route.fulfill({
      json: { title: 'Поздний релиз', source: 'apple', items: [item('apple')] },
    });
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto('/');
  await searchFor(page, 'https://music.apple.com/us/album/test/123');
  await started;
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('button', { name: 'lumos', exact: true }).filter({ visible: true }).click();
  await expect(page.getByLabel('Мобильная навигация')).toHaveCount(0);
  const response = page.waitForResponse('**/api/v1/resolve');
  release();
  await response;
  await expect(page.getByRole('heading', { name: 'Поздний релиз' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Ссылка или название музыки' })).toHaveValue('');
});

test('album results finish without SSE events and keep partial results while another source loads', async ({
  page,
}) => {
  const errors = await mockApi(page);
  await page.route('**/api/v1/events', (route) => route.abort());
  let reads = 0;
  const pending = { state: 'loading', items: [] };
  const album = { ...item('apple', 'found-album', 'Найденный альбом'), kind: 'album' };
  const snapshot = (done: boolean) => ({
    id: 'album-poll',
    query: 'plenkaS',
    sources: {
      youtube: done ? { state: 'error', items: [], message: 'Сервис не ответил вовремя' } : pending,
      yandex: { state: 'complete', items: [{ ...album, source: 'yandex', id: 'yandex-album' }] },
      apple: done ? { state: 'complete', items: [album] } : pending,
    },
  });
  await page.route('**/api/v1/search', (route) =>
    route.fulfill({
      status: 202,
      json: {
        id: 'album-poll',
        query: 'plenkaS',
        sources: { youtube: pending, yandex: pending, apple: pending },
      },
    }),
  );
  await page.route('**/api/v1/search/album-poll', (route) => {
    reads++;
    return route.fulfill({ json: snapshot(reads >= 3) });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Альбомы', exact: true }).click();
  await searchFor(page, 'plenkaS');
  await expect(page.locator('.media-card')).toHaveCount(1);
  await expect(page.locator('.media-card')).toHaveCount(2);
  await expect(page.locator('.loading-line')).toHaveCount(0);
  const finalReads = reads;
  await page.waitForTimeout(1300);
  expect(reads).toBe(finalReads);
  await page.getByRole('button', { name: 'Открыть Найденный альбом', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Открытый релиз', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('returning home cancels album polling and a late response cannot reopen results', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/events', (route) => route.abort());
  let reads = 0;
  let release!: () => void;
  let requested!: () => void;
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  const pendingResponse = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = {
    id: 'slow-album',
    query: 'plenkaS',
    sources: { apple: { state: 'loading', items: [] } },
  };
  await page.route('**/api/v1/search', (route) => route.fulfill({ status: 202, json: pending }));
  await page.route('**/api/v1/search/slow-album', async (route) => {
    reads++;
    if (reads > 1) {
      requested();
      await pendingResponse;
    }
    try {
      await route.fulfill({ json: pending });
    } catch {
      /* aborted on home */
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Альбомы', exact: true }).click();
  await searchFor(page, 'plenkaS');
  await started;
  await page.getByRole('button', { name: 'lumos', exact: true }).filter({ visible: true }).click();
  release();
  await expect(page.getByRole('textbox', { name: 'Ссылка или название музыки' })).toHaveValue('');
  await expect(page.locator('.loading-line')).toHaveCount(0);
  const count = reads;
  await page.waitForTimeout(1300);
  expect(reads).toBe(count);
});

test('an older album snapshot cannot replace finished SSE results with spinners', async ({
  page,
}) => {
  await mockApi(page);
  await page.addInitScript(() => {
    class FakeEvents extends EventTarget {
      constructor() {
        super();
        (window as any).__searchEvents = this;
      }
      close() {}
    }
    (window as any).EventSource = FakeEvents;
  });
  let release!: () => void;
  let requested!: () => void;
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  const firstResponse = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = {
    id: 'ordered-album',
    query: 'plenkaS',
    sources: { apple: { state: 'loading', items: [] } },
  };
  let reads = 0;
  await page.route('**/api/v1/search', (route) => route.fulfill({ status: 202, json: pending }));
  await page.route('**/api/v1/search/ordered-album', async (route) => {
    reads++;
    if (reads === 1) {
      requested();
      await firstResponse;
      return route.fulfill({ json: pending });
    }
    return route.fulfill({
      json: {
        ...pending,
        sources: {
          apple: {
            state: 'complete',
            items: [{ ...item('apple', 'album-finished', 'Готовый альбом'), kind: 'album' }],
          },
        },
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Альбомы', exact: true }).click();
  await searchFor(page, 'plenkaS');
  await started;
  await page.evaluate(() => (window as any).__searchEvents.dispatchEvent(new Event('search')));
  await expect(
    page.getByRole('button', { name: 'Открыть Готовый альбом', exact: true }),
  ).toBeVisible();
  const response = page.waitForResponse('**/api/v1/search/ordered-album');
  release();
  await response;
  await expect(page.getByRole('textbox', { name: 'Ссылка или название музыки' })).toBeEnabled();
  await expect(page.locator('.loading-line')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Открыть Готовый альбом', exact: true }),
  ).toBeVisible();
});

for (const width of [1440, 360]) {
  test(`source selection lives in settings and persists at ${width}px`, async ({ page }) => {
    const errors = await mockApi(page);
    await page.setViewportSize({ width, height: 780 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'YouTube', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Источники поиска', { exact: true })).toHaveCount(0);
    await go(page, 'Настройки');
    await expect(
      page.getByRole('heading', { name: 'Источники поиска', exact: true }),
    ).toBeVisible();
    for (const name of ['YouTube', 'Яндекс Музыка', 'Apple Music']) {
      await expect(page.getByRole('switch', { name, exact: true })).toBeChecked();
      await page.getByRole('switch', { name, exact: true }).uncheck();
    }
    await page.getByRole('button', { name: 'Сохранить настройки', exact: true }).click();
    await expect(
      page.getByText('Выбери хотя бы один источник поиска.', { exact: true }),
    ).toBeVisible();
    await page.getByRole('switch', { name: 'YouTube', exact: true }).check();
    const saved = page.waitForResponse(
      (response) => response.url().endsWith('/settings') && response.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Сохранить настройки', exact: true }).click();
    await saved;
    await page.reload();
    await go(page, 'Настройки');
    await expect(page.getByRole('switch', { name: 'YouTube', exact: true })).toBeChecked();
    await expect(
      page.getByRole('switch', { name: 'Яндекс Музыка', exact: true }),
    ).not.toBeChecked();
    await expect(page.getByRole('switch', { name: 'Apple Music', exact: true })).not.toBeChecked();
    await page
      .getByRole('button', { name: 'lumos', exact: true })
      .filter({ visible: true })
      .click();
    const requested = page.waitForRequest(
      (request) => request.url().endsWith('/search') && request.method() === 'POST',
    );
    await searchFor(page);
    expect((await requested).postDataJSON().sources).toEqual(['youtube']);
    await expect(page.locator('.source-results')).toHaveCount(1);
    await page
      .locator('.track-row')
      .first()
      .getByRole('button', { name: /^Действия:/ })
      .click();
    const compare = page.waitForRequest(
      (request) => request.url().endsWith('/search') && request.method() === 'POST',
    );
    await page.getByRole('menuitem', { name: 'Найти в других источниках', exact: true }).click();
    expect((await compare).postDataJSON().sources).toEqual(['youtube']);
    await searchFor(page, 'https://music.apple.com/us/album/test/123');
    await expect(page.getByRole('heading', { name: 'Открытый релиз', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    expect(errors).toEqual([]);
  });
}
