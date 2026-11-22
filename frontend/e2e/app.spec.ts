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
    download_dir: 'C:\Music',
    theme: 'light',
    storefront: 'us',
    wrapper_url: 'http://127.0.0.1:8080',
    ffmpeg_path: '',
    deno_path: '',
  };
  let search: any = null;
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
        items: [
          item(spotify ? 'spotify' : 'apple', 'resolved-one', 'Первая запись'),
          item(spotify ? 'spotify' : 'apple', 'resolved-two', 'Вторая запись'),
        ],
      };
    } else if (p === '/search' && request.method() === 'POST') {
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

test('manual source and lossy quality selection → queue → library', async ({ page }) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await page
    .getByRole('textbox', { name: 'Ссылка или название музыки' })
    .fill('Тестовая композиция');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page.getByText('Нужна авторизация', { exact: true })).toBeVisible();
  expect(await page.locator('.job-row').count()).toBe(0);
  await page.getByRole('button', { name: 'Качество', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать', exact: true })).toBeDisabled();
  await page.getByRole('radio').check();
  await expect(page.getByText('Аудио со сжатием с потерями', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(page.getByText('Выбрано: 1')).toBeVisible();
  await page.getByRole('button', { name: 'Скачать выбранное' }).click();
  await expect(page.locator('.job-status.complete')).toHaveText('Готово');
  await page.getByRole('button', { name: 'Моя музыка', exact: true }).click();
  await expect(page.locator('.library-card')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Spotify link expands tracks and starts cross-source matching manually', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await page
    .getByRole('textbox', { name: 'Ссылка или название музыки' })
    .fill('https://open.spotify.com/album/abc');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Альбом из Spotify' })).toBeVisible();
  await expect(page.getByText('Первая запись', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Качество', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Найти Первая запись в других источниках' }).click();
  await expect(page.getByRole('heading', { name: 'Результаты поиска' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Качество', exact: true })).toHaveCount(2);
});

for (const kind of ['Альбомы', 'Плейлисты'])
  test(kind + ' can be expanded and selected as a batch', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: kind, exact: true }).click();
    await page.getByRole('textbox', { name: 'Ссылка или название музыки' }).fill('Найденный релиз');
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    await page.getByRole('button', { name: 'Открыть', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Открытый релиз' })).toBeVisible();
    for (let index = 0; index < 2; index++) {
      await page.getByRole('button', { name: 'Качество', exact: true }).first().click();
      await page.getByRole('radio').check();
      await page.getByRole('button', { name: 'Выбрать', exact: true }).click();
    }
    await expect(page.getByText('Выбрано: 2')).toBeVisible();
    await page.getByRole('button', { name: 'Скачать выбранное' }).click();
    await expect(page.locator('.job-row')).toHaveCount(2);
  });

test('unavailable formats stay blocked and dialog closes with Escape', async ({ page }) => {
  await mockApi(page, { formatError: true });
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Ссылка или название музыки' }).fill('music');
  await page.getByRole('button', { name: 'Найти', exact: true }).click();
  await page.getByRole('button', { name: 'Качество', exact: true }).first().click();
  await expect(page.getByText('Выбранный формат недоступен')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выбрать', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('desktop dark and mobile light/dark layouts have no horizontal overflow', async ({ page }) => {
  const errors = await mockApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Тёмная тема', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('status')).toBeHidden({ timeout: 7000 });
  await page.screenshot({ path: '../.local/qa/desktop-dark.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '../.local/qa/mobile-dark.png', fullPage: true });
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByLabel('Тема', { exact: true }).selectOption('light');
  await page.getByRole('button', { name: 'Сохранить настройки' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Поиск', exact: true }).click();
  await expect(page.getByRole('status')).toBeHidden({ timeout: 7000 });
  await page.screenshot({ path: '../.local/qa/mobile-light.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Подключения', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('credential form clears sensitive value after saving', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Подключения', exact: true }).click();
  await page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true }).fill('qa-placeholder-token');
  const field = page
    .locator('.credential-field')
    .filter({ has: page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true }) });
  await field.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByLabel('OAuth-токен Яндекс Музыки', { exact: true })).toHaveValue('');
  expect(await page.locator('body').innerText()).not.toContain('qa-placeholder-token');
});
