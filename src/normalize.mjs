import { createHash } from 'node:crypto';
import { kstDateKey, nowIso } from './config.mjs';

const ORIGIN_PATTERNS = [
  [/국내산|대한민국|통영|제주|완도|거제|여수/, '국내산'],
  [/일본산/, '일본산'],
  [/중국산/, '중국산'],
  [/러시아|마가단/, '러시아산'],
  [/노르웨이/, '노르웨이산'],
  [/미국산/, '미국산']
];
const EXCLUDED_LINE = /포장|아이스박스|배송|택배|퀵|손질|포뜨기|회뜨기|부대비|결제|주문.?방법|영업시간|주소|전화|문자|카드|계좌|방문|예약/;
const SOLD_OUT = /마감|품절|완판|예약.?완료|sold\s*out/i;
const KILOGRAM = /(?:kg|키로|킬로)\s*(?:당)?\s*/i;
const ITEM_ALIASES = new Map([
  ['백생합', '백합'], ['백합', '백합'],
  ['벤자리', '벤자리'], ['벤자리돔', '벤자리'],
  ['참돔', '도미'], ['도미', '도미'],
  ['대왕자바리', '대왕자바리'],
  ['민농어', '농어'], ['농어1', '농어'], ['농어2', '농어'], ['양식우럭', '우럭'],
  ['쭈꾸미', '주꾸미'], ['산낙지', '낙지'], ['대낙지', '낙지'], ['암꽃게', '꽃게'],
  ['참소라', '소라'], ['삼배체굴', '굴'], ['생굴', '굴'], ['홍가리비', '가리비'], ['대왕가리비', '가리비'],
  ['타이거새우', '새우'], ['블랙타이거새우', '새우'], ['킹타이거새우', '새우'], ['개숭어', '숭어'],
  ['무점메가리', '무점매가리'], ['무점매가리', '무점매가리'],
  ['랍스타', '랍스터'], ['랍스터', '랍스터']
]);
const GRADE_PATTERNS = [
  { pattern: /^(S{1,4})(?=[가-힣])/i, normalize: (match) => match[1].toUpperCase() },
  { pattern: /(?:^|[\s(])(S{1,4})(?=$|[\s(])/i, normalize: (match) => match[1].toUpperCase() },
  { pattern: /(?:^|[\s(])([abc])\s*급(?=$|[\s)])/i, normalize: (match) => `${match[1].toUpperCase()}급` },
  { pattern: /(?:^|[\s(])🅰\uFE0F?(?=$|[\s)])/u, normalize: () => 'A급' },
  { pattern: /(?:^|[\s(])🅱\uFE0F?(?=$|[\s)])/u, normalize: () => 'B급' },
  { pattern: /(?:^|[\s(])🅲\uFE0F?(?=$|[\s)])/u, normalize: () => 'C급' },
  { pattern: /(?:^|[\s(])(꼬물\s*급|꼬물)(?=$|[\s)])/i, normalize: () => '꼬물급' },
  { pattern: /(?:^|[\s(])(특대\s*급|특대)(?=$|[\s)])/i, normalize: () => '특대' },
  { pattern: /(?:^|[\s(])(상품|중품|하품)(?=$|[\s)])/i, normalize: (match) => match[1] }
];

export function redactAndClean(text) {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/(?:01[0-9][\s-]?[0-9]{3,4}[\s-]?[0-9]{4})/g, ' ')
    .replace(/\b(?:\d{2,3}[\s-]?\d{3,4}[\s-]?\d{4})\b/g, ' ')
    .replace(/@[^\s]+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function contentHash(...parts) {
  return createHash('sha256').update(parts.join('\u0000')).digest('hex');
}

function numericPrice(token, unit = '') {
  const compact = token.replace(/\s/g, '');
  const normalized = /^[0-9]{1,3}[.,][0-9]{3}$/.test(compact)
    ? compact.replace(/[.,]/g, '')
    : compact.replace(',', '.');
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  const cleanUnit = unit.replace(/\s/g, '');
  const price = cleanUnit.includes('만') ? Math.round(value * 10_000) : Math.round(value);
  if (price < 2_000 || price > 1_000_000) return null;
  return price;
}

function hasKiloMarker(line) {
  return KILOGRAM.test(line) || /\d+(?:\.\d+)?\s*k(?:업다운|업|다운|이상|사이)?/i.test(line);
}

function findPriceMatch(line) {
  const kiloMatch = line.match(/(?:kg|키로|킬로)\s*(?:당)?\s*(?:[-–—:]\s*)?([0-9][0-9.,]*)\s*(만원|만\s*원|원)?/i);
  if (kiloMatch) {
    const price = numericPrice(kiloMatch[1], kiloMatch[2] ?? '');
    if (price) return { price, index: kiloMatch.index + kiloMatch[0].lastIndexOf(kiloMatch[1]), itemEndIndex: kiloMatch.index };
  }

  const kiloMarked = hasKiloMarker(line);
  const explicit = kiloMarked
    ? [...line.matchAll(/([0-9][0-9.,]*)\s*(만원|만\s*원|원)(?=$|[^0-9])/gi)]
      .map((match) => ({ price: numericPrice(match[1], match[2]), index: match.index + match[0].lastIndexOf(match[1]) }))
      .filter((match) => match.price)
      .at(-1)
    : null;
  if (explicit) return { ...explicit, itemEndIndex: explicit.index };

  // Some price boards use a long dash instead of kg/원, e.g. 민어3~5kㅡ55000.
  // Only use this fallback when the line visibly carries a kilo marker and a
  // separator; this prevents dates and counts in headers from becoming prices.
  const separatorIndex = line.search(/[ㅡ—–]/);
  const numbers = [...line.matchAll(/[0-9][0-9.,]*/g)]
    .map((match) => ({ value: match[0], index: match.index }))
    .map((match) => ({ ...match, price: numericPrice(match.value) }))
    .filter((match) => match.price);
  if (kiloMarked && separatorIndex >= 0) {
    const afterSeparator = numbers.filter((match) => match.index > separatorIndex).at(-1);
    if (afterSeparator) return { price: afterSeparator.price, index: afterSeparator.index, itemEndIndex: afterSeparator.index };
  }
  if (/절지/.test(line)) {
    const implied = numbers.at(-1);
    if (implied) return { price: implied.price, index: implied.index, itemEndIndex: implied.index };
  }
  if (kiloMarked && !/단가|중량|무게/.test(line)) {
    const last = numbers.at(-1);
    if (last) return { price: last.price, index: last.index, itemEndIndex: last.index };
  }
  return null;
}

export function parseKrwPerKg(line) {
  return findPriceMatch(line)?.price ?? null;
}

function findOrigin(line, currentOrigin) {
  for (const [pattern, origin] of ORIGIN_PATTERNS) {
    if (pattern.test(line)) return origin;
  }
  return currentOrigin;
}

function findCultivation(line) {
  if (/자연산/.test(line)) return '자연산';
  if (/양식/.test(line)) return '양식';
  return null;
}

function findSize(line) {
  const range = line.match(/\(\s*(\d+(?:\.\d+)?)\s*(?:~|[-–])\s*(\d+(?:\.\d+)?)\s*(?:kg|k)?\s*[^)]*\)/i)
    ?? line.match(/(\d+(?:\.\d+)?)\s*(?:~|[-–])\s*(\d+(?:\.\d+)?)\s*(kg|k)\b/i);
  if (range && Number(range[1]) <= 100 && Number(range[2]) <= 100) {
    return { sizeMinKg: Number(range[1]), sizeMaxKg: Number(range[2]) };
  }
  const single = line.match(/(\d+(?:\.\d+)?)\s*(kg|k)\b/i);
  if (single && Number(single[1]) <= 100) return { sizeMinKg: Number(single[1]), sizeMaxKg: Number(single[1]) };
  return {};
}

function itemBeforePrice(line, priceMatch) {
  if (!priceMatch || priceMatch.itemEndIndex < 1) return null;
  const raw = line.slice(0, priceMatch.itemEndIndex)
    .replace(/[🇰🇷🇯🇵🇨🇳🇷🇺🇳🇴⭐✅💰⚖️🐟🐠•·|]/gu, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\s*\d+[.)]\s*/, '')
    .replace(/^\s*\((?:러|캐|국|일|일본)\)\s*/i, '')
    .replace(/[ㅡ—–-]\s*$/, ' ')
    .replace(/\d+(?:\.\d+)?\s*(?:~|[-–])\s*\d+(?:\.\d+)?\s*k(?:업다운|업|다운|이상|사이)?\s*$/i, ' ')
    .replace(/\d+(?:\.\d+)?\s*k(?:업다운|업|다운|이상|사이)?\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw || raw.length > 45) return null;
  return raw.replace(/\s+/g, ' ');
}

function inferItemHeading(line) {
  if (EXCLUDED_LINE.test(line) || /^(?:[\[\]#*_✅📌💥].*|[-—]{3,})$/.test(line)) return null;
  const cleaned = line
    .replace(/[🇰🇷🇯🇵🇨🇳🇷🇺🇳🇴⭐✅💰⚖️🐟🐠🦀🦞🦐🐙🦪🐚⛱️✨️💥•·|]/gu, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 35 || /\d{2,}|원산지|시세|판매|영업|문의|배송|주소|상품권|주문|연락/.test(cleaned)) return null;
  return cleaned;
}

export function canonicalizeItemName(item) {
  const value = String(item ?? '').trim();
  // Sale form is not part of the species name. Some model outputs repeat the
  // source's "(반/반)" marker in itemName even when productForm is correct.
  const withoutProductForm = value
    .replace(/반\s*(?:\/\s*)?반|반마리/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Keep numeric variants in the label so the UI can expose them as 조건,
  // while resolving the species part to one canonical name.
  const conditions = [...withoutProductForm.matchAll(/(?:^|\s)(\d+)\s*번(?=$|\s|[)\],])/gi)]
    .map((match) => `${match[1]}번`)
    .filter((condition, index, all) => all.indexOf(condition) === index);
  const base = withoutProductForm.replace(/(?:^|\s)\d+\s*번(?=$|\s|[)\],])/gi, ' ').replace(/\s+/g, ' ').trim();
  const compact = base.replace(/\s+/g, '').replace(/[①②③123]/g, '');
  const canonical = ITEM_ALIASES.get(compact) ?? base;
  return [canonical, ...conditions].filter(Boolean).join(' ').trim();
}

export function extractGrade(item) {
  const cleanPrefixes = (value) => value
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/^\s*\((?:러|캐|국|일|일본)\)\s*/i, '')
    .replace(/\s+[123]$/, '')
    .trim();
  for (const { pattern, normalize } of GRADE_PATTERNS) {
    const match = item.match(pattern);
    if (!match) continue;
    const cleaned = cleanPrefixes(item.replace(match[0], ' '))
      .replace(/[()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { item: cleanPrefixes(cleaned), grade: normalize(match) };
  }
  return { item: cleanPrefixes(item), grade: null };
}

export function parseDeterministicNotice({ text, merchantId, merchantName, postedAt, observedAt = nowIso() }) {
  const lines = redactAndClean(text).split('\n').map((line) => line.trim()).filter(Boolean);
  const offers = [];
  const review = [];
  let currentOrigin = null;
  let currentItem = null;

  for (const line of lines) {
    currentOrigin = findOrigin(line, currentOrigin);
    const priceMatch = findPriceMatch(line);
    if ((!hasKiloMarker(line) && !priceMatch) || EXCLUDED_LINE.test(line)) {
      if (!priceMatch) currentItem = inferItemHeading(line) ?? currentItem;
      continue;
    }
    const priceKrwPerKg = priceMatch?.price ?? null;
    const directItem = itemBeforePrice(line, priceMatch);
    const rawItem = directItem ?? currentItem;
    if (!priceKrwPerKg || !rawItem) {
      review.push({ reason: 'kg 가격 또는 품목을 확정할 수 없음', evidenceLine: line });
      continue;
    }
    if (directItem) currentItem = directItem;
    const { item: itemRaw, grade } = extractGrade(rawItem);
    const itemName = canonicalizeItemName(itemRaw);
    const size = findSize(line);
    const availability = SOLD_OUT.test(line) ? 'sold_out' : 'available';
    const origin = findOrigin(line, currentOrigin);
    const cultivation = findCultivation(line);
    const form = /필렛|fillet/i.test(line) ? '필렛' : /반마리|반\s*(?:\/\s*)?반/.test(line) ? '반마리/반반' : '원물';
    const date = kstDateKey(postedAt ? new Date(postedAt) : new Date(observedAt));
    const dedupeKey = [merchantId, date, itemName, grade ?? '', origin ?? '', cultivation ?? '', form, size.sizeMinKg ?? '', size.sizeMaxKg ?? '', priceKrwPerKg, availability]
      .join('|');
    offers.push({
      merchantId,
      merchantName,
      itemName,
      itemRaw,
      grade,
      origin,
      cultivation,
      productForm: form,
      ...size,
      priceKrwPerKg,
      availability,
      confidence: 'verified',
      evidenceLine: line,
      postedAt: postedAt ?? null,
      observedAt,
      dedupeKey
    });
  }
  return { offers, review, cleanedText: lines.join('\n') };
}

export function mergeOffers(primary, secondary) {
  const all = [...primary];
  const known = new Set(primary.map((offer) => offer.dedupeKey));
  for (const offer of secondary) {
    if (!known.has(offer.dedupeKey)) {
      all.push(offer);
      known.add(offer.dedupeKey);
    }
  }
  return all;
}
