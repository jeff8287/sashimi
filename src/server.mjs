import { timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { COLLECTION_HOURS, EXPOSE_RAW_NOTICES, PUBLIC_READ_ONLY, REPORT_PORT, RETENTION_DAYS, ROOT, kstDateKey, sourceDirectory } from './config.mjs';
import { dashboardData, dashboardDateSummaries, healthData } from './db.mjs';
import { collectAll } from './collector.mjs';
import { publishCollectionResult } from './exporter.mjs';

const WEB_ROOT = join(ROOT, 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };

function json(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}

function isLocalDashboardOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) {
    const host = request.headers.host;
    if (!host) return false;
    try {
      return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(`http://${host}`).hostname);
    } catch {
      return false;
    }
  }
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

function suppliedAdminToken(request) {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith('Bearer ')) return authorization.slice('Bearer '.length).trim();
  return request.headers['x-sashimi-admin-token'];
}

function hasValidAdminToken(request) {
  const expected = process.env.SASHIMI_ADMIN_TOKEN?.trim();
  const supplied = suppliedAdminToken(request);
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(String(supplied));
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

function canCollect(request) {
  if (PUBLIC_READ_ONLY) return false;
  if (isLocalDashboardOrigin(request)) return true;
  return hasValidAdminToken(request);
}

function staticFile(request, response, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = normalize(join(WEB_ROOT, relative));
  const insideWebRoot = target === WEB_ROOT || target.startsWith(`${WEB_ROOT}/`);
  if (!insideWebRoot || !existsSync(target)) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' });
  createReadStream(target).pipe(response);
}

export function serve({ port = REPORT_PORT } = {}) {
  let collecting = false;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host ?? '127.0.0.1'}`);
    if (url.pathname === '/api/dashboard' && request.method === 'GET') {
      return json(response, 200, dashboardData(url.searchParams.get('date') ?? kstDateKey()));
    }
    if (url.pathname === '/api/runtime' && request.method === 'GET') {
      const dateSummaries = dashboardDateSummaries(kstDateKey(), RETENTION_DAYS);
      return json(response, 200, {
        static: false,
        readOnly: PUBLIC_READ_ONLY,
        exposeRawNotices: EXPOSE_RAW_NOTICES,
        collectionHours: COLLECTION_HOURS,
        sources: sourceDirectory(),
        latestDate: dateSummaries.find((item) => item.total > 0)?.date ?? kstDateKey(),
        dates: dateSummaries.map((item) => item.date),
        availableDates: dateSummaries.filter((item) => item.total > 0).map((item) => item.date),
        dateSummaries
      });
    }
    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json(response, 200, healthData());
    }
    if (url.pathname === '/api/collect' && request.method === 'POST') {
      if (!canCollect(request)) return json(response, 403, { error: '운영 서버에서는 자동 수집만 허용됩니다.' });
      if (collecting) return json(response, 409, { error: '이미 수집 중입니다.' });
      collecting = true;
      try {
        const targetDate = url.searchParams.get('date') || kstDateKey();
        const result = await collectAll('dashboard', targetDate);
        const publication = await publishCollectionResult(result);
        if (publication.status === 'published') console.log(`GitHub Pages 발행 완료 (${publication.latestDate})`);
        if (publication.status === 'failed') console.error(`GitHub Pages 발행 실패: ${publication.error}`);
        return json(response, 200, { ...result, publication });
      } catch (error) {
        return json(response, 500, { error: String(error.message ?? error) });
      } finally {
        collecting = false;
      }
    }
    return staticFile(request, response, url.pathname);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`시세판: http://127.0.0.1:${port}`);
  });
  return server;
}
