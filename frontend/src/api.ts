export type SearchSource = 'youtube' | 'yandex' | 'apple';
export const defaultSearchSources: SearchSource[] = ['youtube', 'yandex', 'apple'];
export type Source = 'youtube' | 'yandex' | 'apple' | 'spotify';
export type Item = {
  id: string;
  source: Source;
  source_id: string;
  url: string;
  kind: 'track' | 'album' | 'playlist';
  title: string;
  artist: string;
  album: string;
  artwork: string;
  duration: number;
  version: string;
  track_number: number;
  disc_number: number;
  match_score: number | null;
  match_note: string;
};
export type Format = {
  id: string;
  codec: string;
  label: string;
  lossless: boolean;
  bitrate: number;
  sample_rate: number;
};
export type Job = {
  id: string;
  item: Item;
  format: Format;
  status: string;
  history_hidden?: boolean | number;
  progress: number;
  stage: string;
  error: string;
  error_code?: string;
  path: string;
  filename?: string;
  actual: {
    codec?: string;
    lossless?: boolean;
    sample_rate?: number;
    bit_depth?: number;
    size?: number;
    duration?: number;
  };
};
export type Settings = {
  search_sources: SearchSource[];
  download_dir: string;
  theme: 'light' | 'dark' | 'system';
  storefront: string;
  wrapper_url: string;
  ffmpeg_path: string;
  deno_path: string;
};
export type Connection = {
  source: Source;
  state: string;
  message: string;
  download_verified: boolean;
  subscription?: boolean;
};
export type Search = {
  id: string;
  query: string;
  sources: Partial<Record<Source, { state: string; items: Item[]; message?: string }>>;
};
export const names: Record<Source, string> = {
  youtube: 'YouTube',
  yandex: 'Яндекс Музыка',
  apple: 'Apple Music',
  spotify: 'Spotify',
};

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'X-Lumos-Client': 'web', ...options.headers },
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.message || 'Не удалось выполнить запрос. Попробуй ещё раз.');
  return data as T;
}
export const post = <T>(path: string, data: unknown = {}) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(data) });
export function duration(seconds: number) {
  return seconds
    ? Math.floor(seconds / 60) + ':' + String(Math.round(seconds) % 60).padStart(2, '0')
    : '—';
}
export function size(bytes = 0) {
  return (bytes / 1024 / 1024).toFixed(1) + ' МБ';
}

export type CollectionSummary = {
  kind: Item['kind'];
  title: string;
  artist: string;
  artwork: string;
  description: string;
  year: string | null;
  track_count?: number;
  duration?: number;
};
export type Resolved = {
  title: string;
  source: Source;
  items: Item[];
  collection?: CollectionSummary;
};
