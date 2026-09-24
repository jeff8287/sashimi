import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const ROOT = resolve(new URL('..', import.meta.url).pathname);
export const APP_NAME = 'SashimiPrices';
export const DATA_DIR = process.env.SASHIMI_DATA_DIR
  ?? join(homedir(), 'Library', 'Application Support', APP_NAME);
export const DB_PATH = join(DATA_DIR, 'prices.sqlite');
export const LOG_DIR = join(DATA_DIR, 'logs');
export const CHROME_PROFILE_DIR = join(DATA_DIR, 'band-chrome-profile');
export const CDP_PORT = Number(process.env.SASHIMI_CDP_PORT ?? 9223);
export const CDP_ENDPOINT = `http://127.0.0.1:${CDP_PORT}`;
export const TEMP_DIR = join(tmpdir(), 'sashimi-prices');
export const REPORT_PORT = Number(process.env.SASHIMI_PORT ?? 4317);
export const RETENTION_DAYS = 7;
export const TIME_ZONE = 'Asia/Seoul';
export const PUBLIC_READ_ONLY = process.env.SASHIMI_PUBLIC_READ_ONLY === '1';
// Raw BAND notices are useful in the local operator view, but should not be
// returned by a public deployment unless it is explicitly opted in.
export const EXPOSE_RAW_NOTICES = process.env.SASHIMI_EXPOSE_RAW_NOTICES === '1'
  || !PUBLIC_READ_ONLY;

export function parseCollectionHours(value = '6') {
  const parts = String(value).split(',').map((part) => part.trim());
  if (parts.some((part) => !/^\d{1,2}$/.test(part))) {
    throw new Error(`수집 시간을 확인하세요: ${value} (예: 6 또는 6,7)`);
  }
  const hours = parts.map(Number).filter((hour) => hour >= 0 && hour <= 23);
  const unique = [...new Set(hours)].sort((a, b) => a - b);
  if (!unique.length) throw new Error(`수집 시간을 확인하세요: ${value} (예: 6 또는 6,7)`);
  return unique;
}

// Production runs one morning collection by default. Operators can opt into
// a recovery slot, for example SASHIMI_COLLECTION_HOURS=6,7.
export const COLLECTION_HOURS = parseCollectionHours(process.env.SASHIMI_COLLECTION_HOURS ?? '6');

export async function loadSources() {
  const raw = await readFile(join(ROOT, 'config', 'sources.json'), 'utf8');
  return JSON.parse(raw).filter((source) => source.enabled !== false);
}

// A source with "public": false (for example a closed BAND that asks members
// not to repost its price table) is shown locally but never exported.
export function privateSourceIds() {
  const sources = JSON.parse(readFileSync(join(ROOT, 'config', 'sources.json'), 'utf8'));
  return new Set(sources.filter((source) => source.public === false).map((source) => source.id));
}

export function kstDateKey(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(value);
}

export function kstHour(value = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23'
  }).format(value));
}

export function nowIso() {
  return new Date().toISOString();
}
