import { DATA_DIR, kstDateKey, loadSources, nowIso } from './config.mjs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { collectBand, connectBand, disconnectBand, openLoggedOutBand } from './band-collector.mjs';
import { collectKakao } from './kakao-collector.mjs';
import { parseDeterministicNotice, redactAndClean } from './normalize.mjs';
import { parseWithCodex, parseWithCodexBatch } from './codex-parser.mjs';
import { transcribeImages } from './image-ocr.mjs';
import {
  beginRun, completeRun, recordSourceCheck,
  saveNotice, saveOffer, saveReview, deactivateOffersForSourcePost, purgeExpired
} from './db.mjs';

const LOCK_PATH = join(DATA_DIR, 'collection.lock');
const STALE_LOCK_MS = 45 * 60 * 1000;
const PRICE_SIGNAL = /(?:시세|판매가|가격\s*표|kg|키로|킬로|만원|\d[\d.,]*\s*원)/i;

async function acquireCollectionLock(reason) {
  try {
    await mkdir(LOCK_PATH, { recursive: false, mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const age = Date.now() - (await stat(LOCK_PATH)).mtimeMs;
    const metadata = await readFile(join(LOCK_PATH, 'run.json'), 'utf8').then(JSON.parse).catch(() => null);
    let ownerAlive = false;
    if (Number.isInteger(metadata?.pid) && metadata.pid > 0) {
      try {
        process.kill(metadata.pid, 0);
        ownerAlive = true;
      } catch (checkError) {
        if (checkError.code !== 'ESRCH') throw checkError;
      }
    }
    if (ownerAlive && age < STALE_LOCK_MS) throw new Error('다른 수집 작업이 이미 실행 중입니다. 완료될 때까지 기다리세요.');
    await rm(LOCK_PATH, { recursive: true, force: true });
    await mkdir(LOCK_PATH, { mode: 0o700 });
  }
  await writeFile(join(LOCK_PATH, 'run.json'), JSON.stringify({ reason, startedAt: nowIso(), pid: process.pid }), { mode: 0o600 });
}

export function resolveMerchant(source, notice) {
  // 믿음수산 BAND is shared. Route only from the author field, never from
  // product text that may happen to mention another merchant.
  if (source.id !== 'band-mideum') return source;
  const author = String(notice?.author ?? '').replace(/\s+/g, ' ').trim();
  if (/^(?:OK\s*)?삼양물산(?:\s|$)/.test(author)) return { ...source, merchantId: 'samyang', merchantName: 'OK삼양물산' };
  if (/^믿음수산(?:\s|$)/.test(author)) return { ...source, merchantId: 'mideum', merchantName: '믿음수산' };
  return source;
}

async function parseNotice(source, notice) {
  const mappedSource = notice.mappedSource ?? resolveMerchant(source, notice);
  const cleanedText = redactAndClean(notice.text);
  // Ordinary feed posts are saved as source context but do not need an AI call.
  // Price posts can use implicit kg headings, so the signal is intentionally broad.
  if (!PRICE_SIGNAL.test(cleanedText)) {
    return { offers: [], review: [], cleanedText };
  }

  if (process.env.SASHIMI_CODEX_ENABLED === '0' || process.env.SASHIMI_DETERMINISTIC_FALLBACK === '1') {
    return parseDeterministicNotice({
      text: cleanedText,
      merchantId: mappedSource.merchantId,
      merchantName: mappedSource.merchantName,
      postedAt: notice.postedAt,
      observedAt: notice.observedAt
    });
  }

  const ai = await parseWithCodex({
    text: cleanedText,
    merchantId: mappedSource.merchantId,
    merchantName: mappedSource.merchantName,
    postedAt: notice.postedAt,
    observedAt: notice.observedAt
  });
  if (ai.used) return ai;
  return {
    offers: [],
    review: ai.review.length ? ai.review : [{ reason: 'GPT가 게시글을 판독하지 못함', evidenceLine: cleanedText.slice(0, 240) }],
    cleanedText,
    parserFailed: true,
    error: ai.error ?? 'GPT가 게시글을 판독하지 못함'
  };
}

// Image-only price tables are transcribed to text once, so the rest of the
// pipeline (price filter, global GPT batch, evidence-line checks) is shared.
export async function withImageText(notice, transcribe = transcribeImages) {
  if (!notice.imageUrls?.length) return notice;
  const transcript = await transcribe(notice.imageUrls);
  if (!transcript.trim()) return notice;
  return { ...notice, text: `${notice.text}\n\n[이미지 단가표 판독]\n${transcript}` };
}

function validTargetDate(date) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00+09:00`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || kstDateKey(parsed) !== date) {
    throw new Error(`수집 날짜가 올바르지 않습니다: ${date} (YYYY-MM-DD 형식 필요)`);
  }
  return date;
}

// Dates ending at endDate, oldest first, e.g. the last 7 days for --days 7.
export function recentDates(endDate = kstDateKey(), days = 1) {
  const end = new Date(`${validTargetDate(endDate)}T00:00:00+09:00`).getTime();
  return Array.from({ length: days }, (_, index) => kstDateKey(new Date(end - (days - 1 - index) * 86_400_000)));
}

// Runs async work over items with at most `limit` in flight. Codex calls are
// capped separately in run(); this only keeps the queue order predictable.
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(lanes);
  return results;
}

const RETRY_CONCURRENCY = Math.max(1, Number(process.env.SASHIMI_CODEX_CONCURRENCY ?? 4));

// Parses one date's posts and completes its run. Called once per date; the
// dates of a multi-day collection run concurrently.
async function parseDate({ targetDate, run, summary, collectedSources, parsedCache }) {
  const persistParsed = (source, notice, parsed) => {
    const reportReview = (item) => console.warn(`[${targetDate} ${source.merchantName}] 참고·제외: ${item.reason} — ${String(item.evidenceLine ?? '').replace(/\s+/g, ' ').slice(0, 180)}`);
    // A transport, timeout, or CLI failure is not a valid empty extraction.
    // Keep the most recent good offers active so a transient parser outage
    // cannot erase an entire date from the board.
    if (parsed.parserFailed) {
      for (const item of parsed.review) {
        saveReview(notice.savedNotice.id, item.reason, item.evidenceLine, run.id, item);
        summary.review += 1;
        reportReview(item);
      }
      throw new Error(parsed.error ?? 'GPT 판독 실패');
    }
    // A post can have been stored multiple times while BAND's expansion
    // layer was loading. Hide all previous extraction versions for this
    // exact post before activating the new GPT result.
    deactivateOffersForSourcePost(source.id, notice.sourcePostId);
    for (const offer of parsed.offers) {
      // A KakaoTalk board post repeats the merchant's BAND post. Its offers are
      // stored under their own key, so they never take over the BAND rows,
      // which are the ones that get published.
      const storedOffer = source.platform === 'kakao' ? { ...offer, dedupeKey: `${offer.dedupeKey}|${source.id}` } : offer;
      saveOffer(notice.savedNotice.id, storedOffer);
      summary.offers += 1;
    }
    if (notice.savedNotice.inserted) {
      for (const item of parsed.review) {
        saveReview(notice.savedNotice.id, item.reason, item.evidenceLine, run.id, item);
        summary.review += 1;
        reportReview(item);
      }
    }
  };
  const parseOneNotice = async (source, notice) => {
    const cacheKey = [source.id, notice.sourcePostId, notice.text].join('\u0000');
    let parsed = parsedCache.get(cacheKey);
    if (!parsed) {
      parsed = await parseNotice(source, notice);
      parsedCache.set(cacheKey, parsed);
    }
    persistParsed(source, notice, parsed);
  };

  const batchEnabled = process.env.SASHIMI_CODEX_ENABLED !== '0'
    && process.env.SASHIMI_DETERMINISTIC_FALLBACK !== '1';
  const parseErrors = new Map();
  const markParseError = (source, error) => {
    const message = String(error.message ?? error);
    if (!parseErrors.has(source.id)) parseErrors.set(source.id, message);
    console.error(`[${targetDate} ${source.merchantName}] GPT 판독 실패: ${message}`);
  };
  const batchCandidates = [];

  // Non-price posts do not need GPT. Price-like posts from every source are
  // collected into one global batch, with a globally unique batchId so that
  // identical BAND post IDs cannot collide across merchants.
  for (const { source, notices } of collectedSources) {
    for (const notice of notices) {
      const cleanedText = redactAndClean(notice.text);
      if (!batchEnabled || !PRICE_SIGNAL.test(cleanedText)) {
        try {
          await parseOneNotice(source, notice);
        } catch (error) {
          markParseError(source, error);
        }
        continue;
      }
      const mappedSource = notice.mappedSource ?? resolveMerchant(source, notice);
      const duplicateFromSharedBand = mappedSource.merchantId === 'samyang'
        && source.id === 'band-mideum'
        && collectedSources.some(({ source: primarySource, notices: primaryNotices }) =>
          primarySource.id === 'band-samyang' && primaryNotices.some((primaryNotice) => PRICE_SIGNAL.test(primaryNotice.cleanedText)));
      if (duplicateFromSharedBand) {
        console.log('[믿음수산] 삼양물산 작성 가격글은 전용 BAND 수집분과 중복되어 제외');
        deactivateOffersForSourcePost(source.id, notice.sourcePostId);
        continue;
      }
      batchCandidates.push({
        batchId: `${source.id}:${notice.sourcePostId}`,
        source,
        notice,
        mappedSource
      });
    }
  }

  if (batchCandidates.length) {
    console.log(`[${targetDate}] GPT 전체 배치 판독 중 (${batchCandidates.length}개 게시글)…`);
    const batch = await parseWithCodexBatch({
      posts: batchCandidates.map(({ batchId, source, notice, mappedSource }) => ({
        batchId,
        sourceId: source.id,
        sourcePostId: notice.sourcePostId,
        merchantId: mappedSource.merchantId,
        merchantName: mappedSource.merchantName,
        postedAt: notice.postedAt,
        text: notice.text
      }))
    });
    if (batch.used) {
      for (const candidate of batchCandidates) {
        try {
          const parsed = batch.results.get(candidate.batchId);
          if (!parsed) throw new Error(`GPT 배치 결과에서 게시글 ${candidate.notice.sourcePostId}를 찾지 못함`);
          const cacheKey = [candidate.source.id, candidate.notice.sourcePostId, candidate.notice.text].join('\u0000');
          parsedCache.set(cacheKey, parsed);
          persistParsed(candidate.source, candidate.notice, parsed);
        } catch (error) {
          markParseError(candidate.source, error);
        }
      }
      console.log(`[${targetDate}] GPT 전체 배치 판독 완료 (${batchCandidates.length}개 게시글)`);
    } else {
      // A malformed global batch should not discard the collection. Retry
      // its price posts through the single-post path, several at a time. A
      // timeout is not retried; retain the last good offers and mark the run.
      console.error(`[${targetDate}] GPT 전체 배치 실패, 게시글별 재시도: ${batch.error ?? '알 수 없는 오류'}`);
      if (batch.timedOut) {
        const error = new Error(batch.error ?? 'GPT 전체 배치 제한 시간 초과');
        for (const candidate of batchCandidates) markParseError(candidate.source, error);
      } else {
        await mapLimit(batchCandidates, RETRY_CONCURRENCY, async (candidate) => {
          try {
            await parseOneNotice(candidate.source, candidate.notice);
          } catch (error) {
            markParseError(candidate.source, error);
          }
        });
      }
    }
  } else {
    console.log(`[${targetDate}] GPT에 보낼 가격 게시글이 없습니다.`);
  }

  for (const { source, notices } of collectedSources) {
    const parseError = parseErrors.get(source.id);
    if (parseError) {
      recordSourceCheck(run.id, { sourceId: source.id, status: 'failed', noticesFound: notices.length, error: `GPT 판독 실패: ${parseError}` });
      summary.failed += 1;
      summary.succeeded -= 1;
    } else {
      console.log(`[${targetDate} ${source.merchantName}] GPT 판독 완료`);
    }
  }
  summary.finishedAt = nowIso();
  const status = summary.failed === 0 ? 'ok' : summary.succeeded === 0 ? 'failed' : 'partial';
  completeRun(run.id, status, summary);
  return { status, ...summary };
}

// Collects one date (a string) or several dates (an array). Several dates share
// one BAND scroll per source and parse concurrently; each date still gets its
// own collection run, so the dashboard reads every date as before.
export async function collectAll(reason = 'manual', requestedTargetDates = null) {
  const targetDates = [...new Set([requestedTargetDates ?? kstDateKey()].flat().map(validTargetDate))].sort();
  await acquireCollectionLock(reason);
  let released = false;
  const releaseLock = async () => {
    if (released) return;
    released = true;
    await rm(LOCK_PATH, { recursive: true, force: true });
  };
  const stop = () => {
    releaseLock().finally(() => process.exit(130));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const dateRuns = [];
  let loggedOutBrowser;
  let dedicatedBrowser;
  const closeBandBrowsers = async () => {
    // The logged-out Chrome was launched for this run and ends with it. The
    // dedicated Chrome is the operator's own window, so it is only detached.
    await loggedOutBrowser?.close().catch(() => {});
    loggedOutBrowser = null;
    await disconnectBand(dedicatedBrowser);
    dedicatedBrowser = null;
  };
  const parsedCache = new Map();

  try {
    const sources = await loadSources();
    for (const [index, targetDate] of targetDates.entries()) {
      const run = beginRun(reason, { closeStaleRuns: index === 0 });
      const summary = { startedAt: run.startedAt, reason, targetDate, totalSources: sources.length, succeeded: 0, failed: 0, notices: 0, offers: 0, review: 0 };
      dateRuns.push({ targetDate, run, summary, collectedSources: [] });
    }
    const dateLabel = targetDates.length === 1 ? targetDates[0] : `${targetDates[0]}~${targetDates.at(-1)}`;
    const recordFailure = (source, message) => {
      for (const { run, summary } of dateRuns) {
        recordSourceCheck(run.id, { sourceId: source.id, status: 'failed', error: message });
        summary.failed += 1;
      }
      console.error(`[${source.merchantName}] 실패: ${message}`);
    };

    // Phase 1: collect the raw text from every source before starting any GPT
    // work. This keeps one slow model call from making the next merchant look
    // stuck in the BAND phase, and ensures all source pages are checked first.
    // Image transcription starts right away and runs while the next band loads.
    const fetched = [];
    for (const source of sources) {
      try {
        let notices;
        if (source.platform === 'kakao') {
          console.log(`[${source.merchantName}] 카카오톡 게시글 확인 중 (${dateLabel})…`);
          notices = await collectKakao(source, targetDates);
        } else if (source.platform === 'band') {
          console.log(`[${source.merchantName}] BAND 게시글 확인 중 (${dateLabel})…`);
          let bandBrowser;
          if (source.public === true) {
            loggedOutBrowser ??= await openLoggedOutBand();
            bandBrowser = loggedOutBrowser;
          } else {
            dedicatedBrowser ??= await connectBand();
            bandBrowser = dedicatedBrowser;
          }
          notices = await collectBand(source, bandBrowser, targetDates);
        } else {
          throw new Error(`지원하지 않는 수집 플랫폼입니다: ${source.platform}`);
        }
        const imagePosts = notices.filter((notice) => notice.imageUrls?.length);
        if (imagePosts.length) console.log(`[${source.merchantName}] 이미지 게시글 ${imagePosts.length}개 판독 시작…`);
        const transcribed = Promise.all(notices.map((notice) => withImageText(notice)));
        // Attach a handler now; the rejection is read when phase 1 ends.
        transcribed.catch(() => {});
        fetched.push({ source, transcribed });
        console.log(`[${source.merchantName}] ${notices.length}개 게시글 확보`);
      } catch (error) {
        recordFailure(source, String(error.message ?? error));
      }
    }

    for (const { source, transcribed } of fetched) {
      try {
        const notices = await transcribed;
        for (const dateRun of dateRuns) {
          let newestPostedAt = null;
          const savedNotices = notices.filter((notice) => notice.targetDate === dateRun.targetDate).map((notice) => {
            newestPostedAt = newestPostedAt && newestPostedAt > (notice.postedAt ?? '') ? newestPostedAt : notice.postedAt;
            const cleanedText = redactAndClean(notice.text);
            const mappedSource = resolveMerchant(source, notice);
            const savedNotice = saveNotice(mappedSource, { ...notice, cleanedText });
            if (savedNotice.inserted) dateRun.summary.notices += 1;
            return { ...notice, cleanedText, mappedSource, savedNotice };
          });
          dateRun.collectedSources.push({ source, notices: savedNotices });
          recordSourceCheck(dateRun.run.id, { sourceId: source.id, status: 'ok', noticesFound: savedNotices.length, newestPostedAt });
          dateRun.summary.succeeded += 1;
        }
      } catch (error) {
        recordFailure(source, String(error.message ?? error));
      }
    }
    await closeBandBrowsers();

    const totalCollected = dateRuns.reduce((total, dateRun) =>
      total + dateRun.collectedSources.reduce((sum, item) => sum + item.notices.length, 0), 0);
    console.log(`원문 수집 완료 (${totalCollected}개 게시글). 이제 GPT 판독을 시작합니다…`);

    // Phase 2: parse the already-collected posts. Raw notices are persisted in
    // phase 1, so a model timeout cannot make a successful BAND collection
    // disappear from the local audit trail.
    const results = await Promise.all(dateRuns.map((dateRun) => parseDate({ ...dateRun, parsedCache }).catch((error) => {
      completeRun(dateRun.run.id, 'failed', dateRun.summary, String(error.stack ?? error));
      return { status: 'failed', ...dateRun.summary, error: String(error.message ?? error) };
    })));
    const purgedRawNotices = purgeExpired();
    if (results.length === 1) return { ...results[0], purgedRawNotices };
    const status = results.every((result) => result.status === 'ok') ? 'ok'
      : results.every((result) => result.status === 'failed') ? 'failed' : 'partial';
    // targetDate is the newest date, which publishing treats as the latest board.
    return { status, targetDate: targetDates.at(-1), dates: results, purgedRawNotices };
  } catch (error) {
    for (const { run, summary } of dateRuns) completeRun(run.id, 'failed', summary, String(error.stack ?? error));
    throw error;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await closeBandBrowsers();
    await releaseLock();
  }
}
