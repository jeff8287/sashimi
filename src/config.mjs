import { existsSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const ROOT = resolve(new URL('..', import.meta.url).pathname);
export const APP_NAME = 'SashimiPrices';
export const DATA_DIR = process.env.SASHIMI_DATA_DIR
  ?? join(homedir(), 'Library', 'Application Support', APP_NAME);
export const DB_PATH = join(DATA_DIR, 'prices.sqlite');
export const LOG_DIR = join(DATA_DIR, 'logs');
export const CHROME_PROFILE_DIR = join(DATA_DIR, 'band-chrome-profile');
export const CHROME_BIN = process.env.SASHIMI_CHROME_BIN
  ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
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

const SOURCES_PATH = join(ROOT, 'config', 'sources.json');
// Sources that must stay on this Mac, such as member-only BANDs and KakaoTalk
// rooms, are listed in this untracked file, so their addresses and room names
// stay out of the repository. config/sources.local.example.json shows the format.
const LOCAL_SOURCES_PATH = join(ROOT, 'config', 'sources.local.json');

// A local source is never published, whatever its "public" field says.
export function withLocalSources(trackedSources, localSources) {
  return [...trackedSources, ...localSources.map((source) => ({ ...source, public: false }))];
}

function readSources() {
  const trackedSources = JSON.parse(readFileSync(SOURCES_PATH, 'utf8'));
  if (!existsSync(LOCAL_SOURCES_PATH)) return trackedSources;
  return withLocalSources(trackedSources, JSON.parse(readFileSync(LOCAL_SOURCES_PATH, 'utf8')));
}

export async function loadSources() {
  return readSources().filter((source) => source.enabled !== false);
}

// Merchant name and BAND address the dashboard shows for each source.
// Only a source marked "public": true leaves this Mac: its BAND shows posts
// to visitors who are not logged in. Every other source, including one added
// later without the mark, is shown on the local dashboard only.
export function sourceDirectory({ publicOnly = PUBLIC_READ_ONLY } = {}) {
  return Object.fromEntries(readSources()
    .filter((source) => !publicOnly || source.public === true)
    .map((source) => [source.id, { name: source.merchantName, url: source.url }]));
}

export function publicSourceIds() {
  return new Set(Object.keys(sourceDirectory({ publicOnly: true })));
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
