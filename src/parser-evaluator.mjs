import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { db } from './db.mjs';
import { DATA_DIR, kstDateKey, nowIso } from './config.mjs';
import { parseWithCodexBatch } from './codex-parser.mjs';

const PRICE_SIGNAL = /(?:시세|판매가|가격\s*표|kg|키로|킬로|만원|\d[\d.,]*\s*원)/i;
const MODEL_A = 'gpt-5.6-terra';
const MODEL_B = 'gpt-5.6-luna';
const REASONING_EFFORT = 'low';

function dateForNotice(notice) {
  const value = notice.posted_at ?? notice.observed_at;
  return value ? kstDateKey(new Date(value)) : null;
}

function offerKey(batchId, offer) {
  return [
    batchId,
    offer.itemName,
    offer.grade ?? '',
    offer.origin ?? '',
    offer.cultivation ?? '',
    offer.productForm ?? '',
    offer.sizeMinKg ?? '',
    offer.sizeMaxKg ?? '',
    offer.priceKrwPerKg,
    offer.availability
  ].join('|');
}

function coreOfferKey(batchId, offer) {
  return [batchId, offer.itemName, offer.priceKrwPerKg, offer.availability].join('|');
}

function flattenResults(results) {
  const offers = [];
  const reviewCount = [...results.values()].reduce((total, result) => total + result.review.length, 0);
  for (const [batchId, result] of results) {
    for (const offer of result.offers) offers.push({ batchId, offer, key: offerKey(batchId, offer) });
  }
  return { offers, reviewCount };
}

export function compareExtractionResults(terraResults, lunaResults) {
  const terra = flattenResults(terraResults);
  const luna = flattenResults(lunaResults);
  const terraByKey = new Map(terra.offers.map((item) => [item.key, item]));
  const lunaByKey = new Map(luna.offers.map((item) => [item.key, item]));
  const terraByCoreKey = new Map(terra.offers.map((item) => [coreOfferKey(item.batchId, item.offer), item]));
  const lunaByCoreKey = new Map(luna.offers.map((item) => [coreOfferKey(item.batchId, item.offer), item]));
  const summary = (item) => ({
    post: item.batchId.replace(/^notice:/, ''),
    item: item.offer.itemName,
    priceKrwPerKg: item.offer.priceKrwPerKg,
    grade: item.offer.grade,
    origin: item.offer.origin,
    size: [item.offer.sizeMinKg, item.offer.sizeMaxKg].filter((value) => value !== null).join('–') || null
  });
  return {
    terra: { offers: terra.offers.length, review: terra.reviewCount },
    luna: { offers: luna.offers.length, review: luna.reviewCount },
    strictMatches: [...terraByKey.keys()].filter((key) => lunaByKey.has(key)).length,
    coreMatches: [...terraByCoreKey.keys()].filter((key) => lunaByCoreKey.has(key)).length,
    terraOnly: [...terraByCoreKey].filter(([key]) => !lunaByCoreKey.has(key)).map(([, item]) => summary(item)),
    lunaOnly: [...lunaByCoreKey].filter(([key]) => !terraByCoreKey.has(key)).map(([, item]) => summary(item))
  };
}

function noticesForDate(targetDate) {
  const all = db().prepare(`
    SELECT id, source_id, source_post_id, merchant_id, merchant_name, posted_at, observed_at, cleaned_text
    FROM raw_notices
    ORDER BY observed_at DESC, id DESC
  `).all();
  const latestByPost = new Map();
  for (const notice of all) {
    if (dateForNotice(notice) !== targetDate || !PRICE_SIGNAL.test(notice.cleaned_text)) continue;
    const key = `${notice.source_id}:${notice.source_post_id}`;
    if (!latestByPost.has(key)) latestByPost.set(key, notice);
  }
  return [...latestByPost.values()].sort((a, b) => a.id - b.id);
}

export async function evaluateParserModels(targetDate) {
  const notices = noticesForDate(targetDate);
  if (!notices.length) throw new Error(`${targetDate}의 가격 게시글 원문이 없습니다. 먼저 해당 날짜를 수집하세요.`);
  const posts = notices.map((notice) => ({
    batchId: `notice:${notice.id}`,
    sourceId: notice.source_id,
    sourcePostId: notice.source_post_id,
    merchantId: notice.merchant_id,
    merchantName: notice.merchant_name,
    postedAt: notice.posted_at,
    text: notice.cleaned_text
  }));
  const settings = { posts, reasoningEffort: REASONING_EFFORT };
  const terra = await parseWithCodexBatch({ ...settings, model: MODEL_A });
  if (!terra.used) throw new Error(`Terra 평가 실패: ${terra.error ?? '결과 없음'}`);
  const luna = await parseWithCodexBatch({ ...settings, model: MODEL_B });
  if (!luna.used) throw new Error(`Luna 평가 실패: ${luna.error ?? '결과 없음'}`);
  const result = {
    date: targetDate,
    evaluatedAt: nowIso(),
    posts: posts.length,
    models: {
      terra: { model: MODEL_A, reasoningEffort: REASONING_EFFORT },
      luna: { model: MODEL_B, reasoningEffort: REASONING_EFFORT }
    },
    comparison: compareExtractionResults(terra.results, luna.results)
  };
  const directory = join(DATA_DIR, 'parser-evaluations');
  const reportPath = join(directory, `${targetDate}.json`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(reportPath, JSON.stringify(result, null, 2), { mode: 0o600 });
  return { ...result, reportPath };
}
