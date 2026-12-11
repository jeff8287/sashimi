import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { DB_PATH, EXPOSE_RAW_NOTICES, PUBLIC_READ_ONLY, RETENTION_DAYS, kstDateKey, nowIso, publicSourceIds } from './config.mjs';
import { canonicalizeItemName, redactAndClean } from './normalize.mjs';

let database;

export function db() {
  if (database) return database;
  mkdirSync(dirname(DB_PATH), { recursive: true, mode: 0o700 });
  database = new DatabaseSync(DB_PATH);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS collection_runs (
      id INTEGER PRIMARY KEY,
      reason TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      status TEXT NOT NULL DEFAULT 'running',
      summary_json TEXT,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS source_checks (
      id INTEGER PRIMARY KEY,
      run_id INTEGER NOT NULL REFERENCES collection_runs(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL,
      status TEXT NOT NULL,
      notices_found INTEGER NOT NULL DEFAULT 0,
      newest_posted_at TEXT,
      error TEXT,
      checked_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_notices (
      id INTEGER PRIMARY KEY,
      source_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      merchant_id TEXT NOT NULL,
      merchant_name TEXT NOT NULL,
      source_post_id TEXT NOT NULL,
      source_post_url TEXT,
      author TEXT,
      posted_at TEXT,
      observed_at TEXT NOT NULL,
      cleaned_text TEXT NOT NULL,
      content_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY,
      raw_notice_id INTEGER NOT NULL REFERENCES raw_notices(id) ON DELETE CASCADE,
      merchant_id TEXT NOT NULL,
      merchant_name TEXT NOT NULL,
      item_name TEXT NOT NULL,
      item_raw TEXT NOT NULL,
      grade TEXT,
      origin TEXT,
      cultivation TEXT,
      product_form TEXT,
      size_min_kg REAL,
      size_max_kg REAL,
      price_krw_per_kg INTEGER NOT NULL,
      availability TEXT NOT NULL DEFAULT 'available',
      confidence TEXT NOT NULL,
      evidence_line TEXT NOT NULL,
      posted_at TEXT,
      observed_at TEXT NOT NULL,
      dedupe_key TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS offer_evidence (
      offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      raw_notice_id INTEGER NOT NULL REFERENCES raw_notices(id) ON DELETE CASCADE,
      PRIMARY KEY (offer_id, raw_notice_id)
    );

    CREATE TABLE IF NOT EXISTS review_items (
      id INTEGER PRIMARY KEY,
      raw_notice_id INTEGER NOT NULL REFERENCES raw_notices(id) ON DELETE CASCADE,
      run_id INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      evidence_line TEXT NOT NULL,
      meta_json TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
  `);
  // Keep the local database compatible with installations created before the
  // grade column existed.
  try {
    database.exec('ALTER TABLE offers ADD COLUMN grade TEXT');
  } catch (error) {
    if (!/duplicate column name/i.test(String(error.message ?? error))) throw error;
  }
  try {
    database.exec('ALTER TABLE raw_notices ADD COLUMN source_post_url TEXT');
  } catch (error) {
    if (!/duplicate column name/i.test(String(error.message ?? error))) throw error;
  }
  try {
    database.exec('ALTER TABLE review_items ADD COLUMN run_id INTEGER REFERENCES collection_runs(id) ON DELETE SET NULL');
  } catch (error) {
    if (!/duplicate column name/i.test(String(error.message ?? error))) throw error;
  }
  try {
    database.exec('ALTER TABLE review_items ADD COLUMN meta_json TEXT');
  } catch (error) {
    if (!/duplicate column name/i.test(String(error.message ?? error))) throw error;
  }
  return database;
}

export function beginRun(reason, { closeStaleRuns = true } = {}) {
  // A multi-date collection opens one run per date; only the first one may
  // close runs left behind by an interrupted process.
  if (closeStaleRuns) db().prepare(`
    UPDATE collection_runs
    SET status = 'failed', finished_at = ?, error = '수집 프로세스가 완료 전에 중단되었습니다.'
    WHERE status = 'running'
  `).run(nowIso());
  const startedAt = nowIso();
  const result = db().prepare(
    'INSERT INTO collection_runs (reason, started_at) VALUES (?, ?)'
  ).run(reason, startedAt);
  return { id: Number(result.lastInsertRowid), startedAt };
}

export function completeRun(runId, status, summary, error = null) {
  db().prepare(`
    UPDATE collection_runs
    SET finished_at = ?, status = ?, summary_json = ?, error = ?
    WHERE id = ?
  `).run(nowIso(), status, JSON.stringify(summary), error, runId);
}

export function recordSourceCheck(runId, check) {
  db().prepare(`
    INSERT INTO source_checks
      (run_id, source_id, status, notices_found, newest_posted_at, error, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    check.sourceId,
    check.status,
    check.noticesFound ?? 0,
    check.newestPostedAt ?? null,
    check.error ?? null,
    nowIso()
  );
}

export function saveNotice(source, notice) {
  const observedAt = notice.observedAt ?? nowIso();
  const expiresAt = new Date(Date.now() + RETENTION_DAYS * 86_400_000).toISOString();
  const result = db().prepare(`
    INSERT INTO raw_notices (
      source_id, platform, merchant_id, merchant_name, source_post_id, source_post_url, author,
      posted_at, observed_at, cleaned_text, content_hash, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(content_hash) DO NOTHING
  `).run(
    source.id,
    source.platform,
    notice.merchantId ?? source.merchantId,
    notice.merchantName ?? source.merchantName,
    notice.sourcePostId,
    notice.sourcePostUrl ?? null,
    notice.author ?? null,
    notice.postedAt ?? null,
    observedAt,
    notice.cleanedText,
    notice.contentHash,
    expiresAt,
    observedAt
  );

  if (result.changes === 0) {
    const existing = db().prepare('SELECT id, source_post_url FROM raw_notices WHERE content_hash = ?').get(notice.contentHash);
    // A shared BAND can surface another merchant's already-seen post. Keep
    // the latest author-based routing on the raw record as well as its offers.
    db().prepare(`
      UPDATE raw_notices
      SET source_post_url = COALESCE(source_post_url, ?),
          merchant_id = ?, merchant_name = ?, author = COALESCE(?, author)
      WHERE id = ?
    `).run(notice.sourcePostUrl ?? null, notice.merchantId ?? source.merchantId, notice.merchantName ?? source.merchantName, notice.author ?? null, existing.id);
    return { id: Number(existing.id), inserted: false };
  }
  return { id: Number(result.lastInsertRowid), inserted: true };
}

export function saveOffer(noticeId, offer) {
  const result = db().prepare(`
    INSERT INTO offers (
      raw_notice_id, merchant_id, merchant_name, item_name, item_raw, grade, origin,
      cultivation, product_form, size_min_kg, size_max_kg, price_krw_per_kg,
      availability, confidence, evidence_line, posted_at, observed_at, dedupe_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(dedupe_key) DO UPDATE SET
      raw_notice_id = excluded.raw_notice_id,
      merchant_name = excluded.merchant_name,
      item_name = excluded.item_name,
      item_raw = excluded.item_raw,
      observed_at = excluded.observed_at,
      grade = excluded.grade,
      origin = excluded.origin,
      cultivation = excluded.cultivation,
      product_form = excluded.product_form,
      size_min_kg = excluded.size_min_kg,
      size_max_kg = excluded.size_max_kg,
      price_krw_per_kg = excluded.price_krw_per_kg,
      availability = excluded.availability,
      confidence = excluded.confidence,
      evidence_line = excluded.evidence_line,
      posted_at = excluded.posted_at,
      active = 1
  `).run(
    noticeId,
    offer.merchantId,
    offer.merchantName,
    offer.itemName,
    offer.itemRaw,
    offer.grade ?? null,
    offer.origin ?? null,
    offer.cultivation ?? null,
    offer.productForm ?? null,
    offer.sizeMinKg ?? null,
    offer.sizeMaxKg ?? null,
    offer.priceKrwPerKg,
    offer.availability,
    offer.confidence,
    offer.evidenceLine,
    offer.postedAt ?? null,
    offer.observedAt,
    offer.dedupeKey
  );
  const offerRow = db().prepare('SELECT id FROM offers WHERE dedupe_key = ?').get(offer.dedupeKey);
  db().prepare('INSERT OR IGNORE INTO offer_evidence (offer_id, raw_notice_id) VALUES (?, ?)')
    .run(offerRow.id, noticeId);
  return Number(offerRow.id ?? result.lastInsertRowid);
}

export function deactivateOffersForSourcePost(sourceId, sourcePostId) {
  return db().prepare(`
    UPDATE offers
    SET active = 0
    WHERE raw_notice_id IN (
      SELECT id FROM raw_notices WHERE source_id = ? AND source_post_id = ?
    )
  `).run(sourceId, sourcePostId).changes;
}

// Extraction rules changed from the legacy deterministic parser to GPT-first.
// Keep old rows and their evidence for auditability, but hide them from the
// dashboard when the user explicitly starts a rebuild.
export function archiveAllOffers() {
  return db().prepare('UPDATE offers SET active = 0 WHERE active = 1').run().changes;
}

export function archiveLegacyOffers() {
  return db().prepare("UPDATE offers SET active = 0 WHERE active = 1 AND dedupe_key NOT LIKE 'gpt-%'").run().changes;
}

export function archiveOpenReviewsBefore(cutoff) {
  return db().prepare('UPDATE review_items SET resolved_at = ? WHERE resolved_at IS NULL AND created_at < ?').run(nowIso(), cutoff).changes;
}

export function saveReview(noticeId, reason, evidenceLine, runId = null, metadata = null) {
  db().prepare(`
    INSERT INTO review_items (raw_notice_id, run_id, reason, evidence_line, meta_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    noticeId,
    runId,
    reason,
    evidenceLine,
    metadata && typeof metadata === 'object' ? JSON.stringify(metadata) : null,
    nowIso()
  );
}

export function purgeExpired() {
  return db().prepare('DELETE FROM raw_notices WHERE expires_at < ?').run(nowIso()).changes;
}

const REVIEW_SPECIES = [
  '브라운킹크랩', '킹크랩', '랍스터', '랍스타', '대왕자바리', '붉바리', '벤자리돔', '벤자리', '참돔', '도미',
  '민어', '연어', '광어', '우럭', '농어', '돌도다리', '도다리', '가자미', '방어', '잿방어', '부시리', '숭어',
  '전복', '가리비', '백생합', '백합', '굴', '홍합', '키조개', '소라', '멍게', '해삼',
  '문어', '오징어', '낙지', '개불', '새우', '대게', '꽃게', '참숭어', '고등어', '갈치'
].sort((a, b) => b.length - a.length);

function reviewMeta(review) {
  if (!review.meta_json) return {};
  try {
    const value = JSON.parse(review.meta_json);
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function reviewWeight(review, meta) {
  const explicit = Number(meta.weightKg);
  if (Number.isFinite(explicit) && explicit > 0 && explicit <= 100) return explicit;
  const match = String(review.evidence_line ?? '').match(/(\d+(?:\.\d+)?)\s*(?:kg|k|키로|킬로)/i);
  return match ? Number(match[1]) : null;
}

function reviewTotal(review, meta) {
  const explicit = Number(meta.totalPriceKrw);
  if (Number.isInteger(explicit) && explicit > 0) return explicit;
  const match = String(review.evidence_line ?? '').match(/(\d[\d,.]*)\s*(만원|만\s*원|원)/i);
  if (!match) return null;
  const compact = match[1].replace(/,/g, '');
  const numeric = /\.\d{3}$/.test(compact) ? Number(compact.replace('.', '')) : Number(compact);
  const value = match[2].replace(/\s/g, '').includes('만') ? numeric * 10_000 : numeric;
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

function reviewItemName(review, meta) {
  if (typeof meta.itemName === 'string' && meta.itemName.trim()) return canonicalizeItemName(meta.itemName.trim());
  const evidence = String(review.evidence_line ?? '').replace(/\s/g, '');
  const species = REVIEW_SPECIES.find((item) => evidence.includes(item));
  return species ? canonicalizeItemName(species) : null;
}

function reviewNote(review, meta, weight, total) {
  if (typeof meta.note === 'string' && meta.note.trim()) return redactAndClean(meta.note).slice(0, 240);
  const evidence = String(review.evidence_line ?? '');
  const service = evidence.match(/반\s*오로시\s*포함|오로시\s*포함|반\s*\/\s*반|반마리/i)?.[0]
    ?.replace(/\s+/g, ' ')
    .replace(/반오로시포함/i, '반오로시 포함')
    .trim();
  const parts = [];
  if (weight) parts.push(`${weight}kg`);
  if (service) parts.push(service);
  if (total) parts.push(`${total.toLocaleString('ko-KR')}원`);
  return parts.length ? parts.join(' ') : redactAndClean(evidence).slice(0, 240);
}

function reviewOffer(review, exposeRawNotices) {
  const meta = reviewMeta(review);
  const weight = reviewWeight(review, meta);
  const total = reviewTotal(review, meta);
  const itemName = reviewItemName(review, meta);
  const displayOffer = meta.displayOffer === true || (itemName && weight && total);
  if (!displayOffer || !itemName) return null;
  const evidence = exposeRawNotices ? review.evidence_line : null;
  return {
    id: -review.id,
    raw_notice_id: review.raw_notice_id,
    notice_id: review.raw_notice_id,
    merchant_id: review.merchant_id,
    merchant_name: review.merchant_name,
    item_name: itemName,
    item_raw: exposeRawNotices ? review.evidence_line : itemName,
    grade: meta.grade ?? null,
    origin: meta.origin ?? null,
    cultivation: meta.cultivation ?? null,
    product_form: meta.productForm ?? null,
    size_min_kg: null,
    size_max_kg: null,
    price_krw_per_kg: null,
    availability: 'needs_review',
    confidence: 'review',
    evidence_line: evidence,
    posted_at: review.posted_at ?? null,
    observed_at: review.observed_at ?? review.created_at,
    dedupe_key: `review-${review.id}`,
    active: 1,
    source_id: review.source_id,
    source_post_id: review.source_post_id,
    source_post_url: review.source_post_url,
    platform: review.platform,
    sources: `${review.platform}:${review.source_id}`,
    review_id: review.id,
    review_reason: review.reason,
    review_note: reviewNote(review, meta, weight, total)
  };
}

function collectionRunForDate(date) {
  const runs = db().prepare('SELECT * FROM collection_runs ORDER BY id DESC LIMIT 100').all();
  return runs.find((run) => {
    try {
      const targetDate = JSON.parse(run.summary_json ?? '{}')?.targetDate;
      if (targetDate) return targetDate === date;
    } catch {
      // Older runs may not contain structured summaries. Fall back to the run date.
    }
    return run.started_at ? kstDateKey(new Date(run.started_at)) === date : false;
  }) ?? null;
}

export function dashboardData(date, { publicOnly = PUBLIC_READ_ONLY } = {}) {
  const exposeRawNotices = !publicOnly && EXPOSE_RAW_NOTICES;
  const published = publicOnly ? publicSourceIds() : null;
  const isShown = (row) => !published || published.has(row.source_id);
  const run = collectionRunForDate(date);
  const noticeProjection = exposeRawNotices ? 'rn.cleaned_text AS notice_text' : 'NULL AS notice_text';
  const allRows = db().prepare(`
    SELECT
      o.*,
      rn.id AS notice_id,
      ${noticeProjection},
      rn.source_id,
      rn.source_post_id,
      rn.source_post_url,
      rn.platform,
      GROUP_CONCAT(DISTINCT rn.platform || ':' || rn.source_id) AS sources
    FROM offers o
    JOIN raw_notices rn ON rn.id = o.raw_notice_id
    WHERE o.active = 1
      AND strftime('%Y-%m-%d', COALESCE(o.posted_at, o.observed_at), '+9 hours') = ?
    GROUP BY o.id
    ORDER BY o.item_name COLLATE NOCASE, o.availability = 'available' DESC, o.price_krw_per_kg ASC
  `).all(date);
  const rows = allRows.filter(isShown);
  const allSourceChecks = run ? db().prepare(`
    SELECT * FROM source_checks
    WHERE run_id = ?
    ORDER BY source_id
  `).all(run.id) : [];
  const sourceChecks = allSourceChecks.filter(isShown);
  const visibleSourceChecks = exposeRawNotices ? sourceChecks : sourceChecks.map(({ id, run_id, source_id, status, notices_found, newest_posted_at, checked_at }) => ({
    id, run_id, source_id, status, notices_found, newest_posted_at, checked_at
  }));
  const visibleRows = exposeRawNotices ? rows : rows.map(({ evidence_line, item_raw, notice_text, ...row }) => ({
    ...row,
    item_raw: row.item_name,
    evidence_line: null,
    notice_text: null
  }));
  const allReviewRecords = run ? db().prepare(`
    SELECT
      r.*,
      rn.merchant_id,
      rn.merchant_name,
      rn.source_id,
      rn.source_post_id,
      rn.source_post_url,
      rn.platform,
      rn.posted_at,
      rn.observed_at
    FROM review_items r
    JOIN raw_notices rn ON rn.id = r.raw_notice_id
    WHERE r.resolved_at IS NULL
      AND (
        r.run_id = ?
        OR (
          r.run_id IS NULL
          AND r.created_at >= ?
          AND r.created_at <= ?
        )
      )
    ORDER BY r.created_at DESC
    LIMIT 100
  `).all(run.id, run.started_at, run.finished_at ?? nowIso()) : [];
  const reviewRecords = allReviewRecords.filter(isShown);
  const reviews = exposeRawNotices ? reviewRecords : [];
  const reviewRows = reviewRecords.map((review) => reviewOffer(review, exposeRawNotices)).filter(Boolean);
  const latestRun = run && publicOnly ? {
    id: run.id,
    reason: run.reason,
    started_at: run.started_at,
    finished_at: run.finished_at,
    status: run.status,
    summary_json: null,
    error: run.error ? '수집 상태 확인 필요' : null
  } : run;
  return { date, offers: [...visibleRows, ...reviewRows], sourceChecks: visibleSourceChecks, reviews, latestRun };
}

export function dashboardDateSummaries(endDate = kstDateKey(), days = 7, { publicOnly = PUBLIC_READ_ONLY } = {}) {
  const base = new Date(`${endDate}T12:00:00+09:00`);
  if (Number.isNaN(base.getTime())) return [];
  const count = Number.isInteger(days) && days > 0 && days <= 31 ? days : 7;
  return Array.from({ length: count }, (_, offset) => {
    const value = new Date(base);
    value.setUTCDate(value.getUTCDate() - offset);
    const date = kstDateKey(value);
    const dashboard = dashboardData(date, { publicOnly });
    const references = dashboard.offers.filter((offer) => offer.availability === 'needs_review').length;
    return {
      date,
      confirmed: dashboard.offers.length - references,
      references,
      total: dashboard.offers.length,
      runStatus: dashboard.latestRun?.status ?? null
    };
  });
}

export function healthData() {
  const run = db().prepare('SELECT id, reason, started_at, finished_at, status, error FROM collection_runs ORDER BY id DESC LIMIT 1').get() ?? null;
  const latestRun = run && PUBLIC_READ_ONLY ? {
    id: run.id,
    reason: run.reason,
    started_at: run.started_at,
    finished_at: run.finished_at,
    status: run.status,
    error: run.error ? '수집 상태 확인 필요' : null
  } : run;
  return {
    status: 'ok',
    readOnly: PUBLIC_READ_ONLY,
    checkedAt: nowIso(),
    latestRun
  };
}

export function lastFinishedRun() {
  return db().prepare(`
    SELECT * FROM collection_runs
    WHERE status != 'running'
    ORDER BY id DESC LIMIT 1
  `).get() ?? null;
}

export function lastSourceObservation(sourceId) {
  return db().prepare(`
    SELECT MAX(COALESCE(posted_at, observed_at)) AS observed_at
    FROM raw_notices WHERE source_id = ?
  `).get(sourceId)?.observed_at ?? null;
}
