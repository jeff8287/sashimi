const state = {
  data: null,
  runtime: { static: false, readOnly: false, exposeRawNotices: true },
  view: 'items',
  aquariumPinned: false,
  calendarMonth: null,
  selectedItem: null,
  selectedMerchant: null
};
const sourceNames = {
  'band-chamjoeun': '참조은수산',
  'band-yeosu': '여수상회',
  'band-cityfisher': '도시어부',
  'band-mideum': '믿음수산',
  'band-seongjeon': '성전물산',
  'band-samyang': 'OK삼양물산',
  'band-yunho': '윤호수산',
  'band-seoul': '서울수산',
  'band-julpo': '줄포상회'
};
const sourceUrls = {
  'band-chamjoeun': 'https://www.band.us/page/96034341/post',
  'band-yeosu': 'https://www.band.us/band/00000003/post',
  'band-cityfisher': 'https://www.band.us/band/00000004/post',
  'band-mideum': 'https://www.band.us/band/00000005/post',
  'band-seongjeon': 'https://www.band.us/band/90317615/post',
  'band-samyang': 'https://www.band.us/band/00000002/post',
  'band-yunho': 'https://www.band.us/band/96356833/post',
  'band-seoul': 'https://www.band.us/band/00000001/post',
  'band-julpo': 'https://www.band.us/band/89710000/post'
};
const STALL_SPRITE_URL = 'assets/sprites/stall-sprites.png';
const SPECIES_SPRITES = {
  '감성돔': ['a', 0], '광어': ['a', 1], '농어': ['illustration', 0], '능성어': ['a', 3],
  '대왕자바리': ['asset', 'giant-grouper.png'], '도다리': ['a', 5], '도미': ['a', 6], '돌도다리': ['a', 7],
  '돌돔': ['a', 8], '줄돔': ['a', 8], '무점매가리': ['asset', 'snubnose-pompano.png'], '민어': ['a', 10], '방어': ['a', 11],
  '뱅에돔': ['b', 0], '벤자리': ['b', 1], '병어': ['b', 2], '붉바리': ['b', 3],
  '숭어': ['asset', 'flathead-grey-mullet.png'], '시마아지': ['b', 5], '연어': ['b', 6], '우럭': ['b', 7],
  '자바리': ['b', 8], '전갱이': ['b', 9], '점성어': ['asset', 'spotted-sea-bass.png'], '참돔': ['b', 11],
  '놀래미': ['asset', 'fat-greenling.png'],
  '새조개': ['asset', 'pen-shell.png'], '주꾸미': ['asset', 'webfoot-octopus.png'],
  '낙지': ['asset', 'long-arm-octopus.png'], '개불': ['asset', 'gaebul.png'], '참복': ['asset', 'tiger-puffer.png'],
  '대게': ['sea', 1], '랍스터': ['sea', 2], '랍스타': ['sea', 2], '브라운킹크랩': ['sea', 3], '새우': ['sea', 4],
  '킹크랩': ['sea', 5], '가리비': ['sea', 6], '멍게': ['sea', 7], '문어': ['sea', 8],
  '전복': ['sea', 9], '참가리비': ['sea', 10], '해삼': ['sea', 11],
  // Close biological matches where a separate wholesale name does not need a new drawing.
  '가자미': ['a', 5], '부시리': ['a', 11], '잿방어': ['a', 11], '레드킹크랩': ['sea', 5], '브라운킹': ['sea', 3], '블루킹크랩': ['sea', 3],
  '굴': ['asset', 'pacific-oyster.png'], '백합': ['asset', 'hard-clam.png'], '소라': ['asset', 'horned-turban.png'],
  '동갈돗돔': ['asset', 'javelin-grunter.png'], '꽃게': ['sea', 1]
};
// The sheet sprites face right; these hand-checked independent assets face left.
const LEFT_FACING_SPECIES = new Set(['숭어', '무점매가리', '대왕자바리', '놀래미', '점성어', '동갈돗돔', '참복']);
const MERCHANT_STALL_IMAGES = {
  'band-chamjoeun': 'assets/stalls/band-chamjoeun-sign-20260730-v4.png', 'band-yeosu': 'assets/stalls/band-yeosu-sign-20260730-v4.png',
  'band-cityfisher': 'assets/stalls/band-cityfisher-sign-20260730-v4.png', 'band-mideum': 'assets/stalls/band-mideum-sign-20260730-v4.png',
  'band-seongjeon': 'assets/stalls/band-seongjeon-sign-20260730-v4.png', 'band-samyang': 'assets/stalls/band-samyang-sign-20260730-v4.png',
  'band-yunho': 'assets/stalls/band-yunho-sign-20260730-v4.png',
  'band-seoul': 'assets/stalls/band-seoul-sign-20260730-v4.png', 'band-julpo': 'assets/stalls/band-julpo-sign-20260730-v4.png'
};
const CATEGORY_ORDER = { '활어': 0, '갑각류': 1, '어패류': 2 };
const BOTTOM_DWELLERS = new Set(['광어', '도다리', '돌도다리', '전복', '가리비', '참가리비', '백합', '굴', '소라', '꽃게', '해삼']);
let stopAquariumMotion = () => {};
let activeAquariumScene = null;
const CRUSTACEAN_WORDS = ['킹크랩', '브라운킹', '레드킹', '랍스터', '랍스타', '대게', '꽃게', '새우', '가재', '크랩'];
const SHELLFISH_WORDS = ['새조개', '주꾸미', '쭈꾸미', '참가리비', '가리비', '백합', '백생합', '전복', '굴', '홍합', '키조개', '소라', '멍게', '해삼', '문어', '오징어', '낙지', '산낙지', '대낙지', '개불', '조개'];
const SPECIES_WORDS = [
  '흰다리 새우', '블랙타이거새우', '킹타이거새우', '타이거새우', '대왕가리비', '홍가리비', '삼배체굴', '참가리비', '새조개', '쭈꾸미', '주꾸미', '산낙지', '대낙지', '참소라', '암꽃게', '브라운킹크랩', '브라운 킹', '레드 킹크랩', '레드 킹', '블루 킹', '대왕자바리', '돌도다리', '대농어', '무점매가리', '무점메가리',
  '뱅에돔', '벵에돔', '줄전갱이', '줄돔', '돌문어', '피문어', '산새우', '개숭어', '잿방어', '킹크랩', '킹', '랍스터', '돌돔', '땅크도르돔', '감성돔', '다금바리', '능성어', '점 성 어',
  '붉바리', '벤자리돔', '벤자리', '참돔', '도미', '민어', '농어', '광어', '우럭', '도다리', '가자미', '연어', '방어', '부시리', '동갈돗돔',
  '숭어', '시마아지', '병어', '전갱이', '자바리', '놀래미', '쥐노래미', '고등어', '갈치', '참복', '복어', '아귀', '장어', '꼼장어', '참치',
  '홍어', '문어', '오징어', '낙지', '전복', '백생합', '백합', '가리비', '굴', '홍합', '키조개', '소라',
  '멍게', '해삼', '성게', '대게', '꽃게', '새우', '가재', '개불', '조개', '크랩'
].sort((a, b) => b.length - a.length);
const SPECIES_ALIASES = new Map([
  ['백생합', '백합'], ['백합', '백합'],
  ['벤자리돔', '벤자리'], ['벤자리', '벤자리'],
  ['참돔', '도미'], ['도미', '도미'],
  ['대왕자바리', '대왕자바리'],
  ['돌도다리', '돌도다리'], ['도다리', '도다리'],
  ['무점매가리', '무점매가리'], ['무점메가리', '무점매가리'],
  ['벵에돔', '뱅에돔'], ['뱅에돔', '뱅에돔'], ['점 성 어', '점성어'],
  ['대농어', '농어'], ['개숭어', '숭어'], ['잿방어', '잿방어'],
  ['돌문어', '문어'], ['피문어', '문어'], ['산새우', '새우'], ['흰다리 새우', '새우'],
  ['쭈꾸미', '주꾸미'], ['주꾸미', '주꾸미'], ['산낙지', '낙지'], ['대낙지', '낙지'], ['낙지', '낙지'],
  ['참소라', '소라'], ['삼배체굴', '굴'], ['생굴', '굴'], ['홍가리비', '가리비'], ['대왕가리비', '가리비'],
  ['암꽃게', '꽃게'], ['타이거새우', '새우'], ['블랙타이거새우', '새우'], ['킹타이거새우', '새우'], ['참복', '참복'],
  ['랍스터', '랍스터'], ['랍스타', '랍스터'],
  ['레드 킹크랩', '레드킹크랩'], ['레드 킹', '레드킹크랩'], ['브라운 킹', '브라운킹'], ['블루 킹', '블루킹크랩'], ['킹', '킹크랩'], ['땅크도르돔', '돌돔'], ['쥐노래미', '놀래미'], ['줄전갱이', '전갱이']
]);
const GRADE_PATTERNS = [
  { pattern: /(?:^|[\s(])([abc])\s*급(?=$|[\s)])/i, normalize: (match) => `${match[1].toUpperCase()}급` },
  { pattern: /(?:^|[\s(])🅰\uFE0F?(?=$|[\s)])/u, normalize: () => 'A급' },
  { pattern: /(?:^|[\s(])🅱\uFE0F?(?=$|[\s)])/u, normalize: () => 'B급' },
  { pattern: /(?:^|[\s(])🅲\uFE0F?(?=$|[\s)])/u, normalize: () => 'C급' },
  { pattern: /(?:^|[\s(])(꼬물\s*급|꼬물)(?=$|[\s)])/i, normalize: () => '꼬물급' },
  { pattern: /(?:^|[\s(])(특대\s*급|특대)(?=$|[\s)])/i, normalize: () => '특대' },
  { pattern: /(?:^|[\s(])(상품|중품|하품)(?=$|[\s)])/i, normalize: (match) => match[1] }
];
const CONDITION_PATTERNS = [
  /취소분/gi, /절지/gi, /활어/gi, /선어/gi, /생물/gi, /냉동/gi, /손질/gi,
  /회용/gi, /구이용/gi, /금빛/gi, /암수?/gi
];
const $ = (selector) => document.querySelector(selector);
const won = new Intl.NumberFormat('ko-KR');
const formatter = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const weekdayFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });
const siteUrl = (path) => new URL(path, document.baseURI).toString();

function today() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function cleanPrefixes(value) {
  return String(value ?? '')
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/^\s*\((?:러|캐|국|일|일본)\)\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractGrade(value) {
  for (const { pattern, normalize } of GRADE_PATTERNS) {
    const match = String(value).match(pattern);
    if (match) return normalize(match);
  }
  return null;
}

function stripGrades(value) {
  return GRADE_PATTERNS.reduce((text, { pattern }) => text.replace(pattern, ' '), value);
}

function addCondition(conditions, value) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (clean && !conditions.some((item) => item.toLowerCase() === clean.toLowerCase())) conditions.push(clean);
}

function flexibleSpeciesPattern(value) {
  const compact = String(value).replace(/\s+/g, '');
  const escaped = [...compact].map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escaped.join('\\s*'), 'i');
}

function splitOffer(offer) {
  let itemName = cleanPrefixes(offer.item_name);
  const rawCandidate = cleanPrefixes(offer.item_raw);
  let grade = String(offer.grade ?? '').trim() || extractGrade(itemName) || extractGrade(rawCandidate);
  const conditions = [];
  itemName = stripGrades(itemName);
  const halfForm = /반마리|반\s*(?:\/\s*)?반/gi;
  if (halfForm.test(itemName)) addCondition(conditions, '반마리');
  itemName = itemName.replace(halfForm, ' ');
  const variantMatches = itemName.match(/(?:^|\s)(\d+)\s*번(?=$|\s|[)\],])/gi) ?? [];
  variantMatches.forEach((value) => addCondition(conditions, value.replace(/\s+/g, '').trim()));
  itemName = itemName.replace(/(?:^|\s)\d+\s*번(?=$|\s|[)\],])/gi, ' ');
  const trailingNumber = itemName.match(/\s+([123])$/);
  if (trailingNumber) {
    addCondition(conditions, `${trailingNumber[1]}번`);
    itemName = itemName.slice(0, trailingNumber.index);
  }
  for (const pattern of CONDITION_PATTERNS) {
    const matches = itemName.match(pattern) ?? [];
    matches.forEach((value) => addCondition(conditions, value));
    itemName = itemName.replace(pattern, ' ');
  }

  const compact = itemName.replace(/\s+/g, '').toLowerCase();
  const speciesToken = SPECIES_WORDS.find((candidate) => compact.includes(candidate.replace(/\s+/g, '').toLowerCase()));
  if (speciesToken) {
    const species = SPECIES_ALIASES.get(speciesToken) ?? speciesToken;
    const speciesPattern = flexibleSpeciesPattern(speciesToken);
    const leftover = itemName.replace(speciesPattern, ' ').replace(/[()\[\],/]/g, ' ').replace(/\s+/g, ' ').trim();
    if (leftover) addCondition(conditions, leftover);
    itemName = species;
  } else {
    itemName = itemName.replace(/[()\[\],/]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (grade) {
    for (const { pattern } of GRADE_PATTERNS) itemName = itemName.replace(pattern, ' ');
  }
  addCondition(conditions, offer.cultivation);
  addCondition(conditions, offer.product_form === '반마리/반반' ? '반마리' : offer.product_form);
  const size = offer.size_min_kg && offer.size_max_kg
    ? `${offer.size_min_kg}–${offer.size_max_kg}kg`
    : offer.size_min_kg ? `${offer.size_min_kg}kg 이상` : offer.size_max_kg ? `${offer.size_max_kg}kg 이하` : '—';
  const groupName = itemName || '품목 미표기';
  const groupKey = groupName.replace(/\s+/g, '').toLowerCase();
  const conditionText = conditions.join(' · ') || '조건 미표기';
  const originText = offer.origin || '—';
  return { ...offer, grade, groupName, groupKey, conditionText, originText, sizeText: size, reviewNote: String(offer.review_note ?? '').trim() };
}

function itemCategory(name) {
  const compact = String(name ?? '').replace(/\s+/g, '').toLowerCase();
  if (CRUSTACEAN_WORDS.some((word) => compact.includes(word.replace(/\s+/g, '').toLowerCase()))) return '갑각류';
  if (SHELLFISH_WORDS.some((word) => compact.includes(word.replace(/\s+/g, '').toLowerCase()))) return '어패류';
  return '활어';
}

function sourceInfo(sources) {
  const ids = String(sources ?? '').split(',').filter(Boolean).map((source) => source.split(':').slice(1).join(':')).filter(Boolean);
  const id = ids[0];
  return { id, label: id ? (sourceNames[id] ?? id) : '확인 중', url: sourceUrls[id] ?? null };
}

function sourcePostUrl(offer) {
  if (offer.source_post_url) return offer.source_post_url;
  const source = sourceInfo(offer.sources);
  if (!source.url || !offer.source_post_id || String(offer.source_post_id).startsWith('article-')) return source.url;
  return `${source.url.replace(/\/$/, '')}/${offer.source_post_id}`;
}

function dedupeOffers(offers) {
  const unique = new Map();
  for (const offer of offers) {
    const key = [offer.merchant_id, offer.groupKey, offer.grade ?? '', offer.conditionText, offer.originText, offer.sizeText, offer.price_krw_per_kg, offer.availability, offer.review_id ?? offer.reviewNote].join('|');
    const previous = unique.get(key);
    if (!previous || String(offer.posted_at ?? offer.observed_at) > String(previous.posted_at ?? previous.observed_at)) unique.set(key, offer);
  }
  return [...unique.values()];
}

function filteredOffers({ includeReferences = true } = {}) {
  const data = state.data ?? { offers: [] };
  const keyword = $('#searchInput').value.trim().toLowerCase();
  const includeSoldOut = $('#soldOutInput').checked;
  return dedupeOffers(data.offers.map(splitOffer).filter((offer) => {
    const searchable = [offer.groupName, offer.item_name, offer.item_raw, offer.grade, offer.conditionText, offer.originText, offer.sizeText, offer.review_note, offer.merchant_name].join(' ').toLowerCase();
    return !new Set(['모둠회', '회', '회작업', '오로시', '마스카와시', '1k미만사이즈마리당']).has(offer.groupKey)
      && (includeSoldOut || offer.availability !== 'sold_out')
      && (includeReferences || offer.availability !== 'needs_review')
      && (!keyword || searchable.includes(keyword));
  }));
}

function merchantLink(offer) {
  const source = sourceInfo(offer.sources);
  if (!source.url) return null;
  const link = document.createElement('a');
  link.className = 'merchant-name'; link.href = source.url; link.target = '_blank'; link.rel = 'noreferrer'; link.textContent = offer.merchant_name;
  link.title = `${offer.merchant_name} 밴드 열기`;
  return link;
}

function renderOfferRow(offer, { merchantView = false } = {}) {
  const row = $('#offerRowTemplate').content.firstElementChild.cloneNode(true);
  row.classList.toggle('sold-out', offer.availability === 'sold_out');
  row.classList.toggle('merchant-view-row', merchantView);
  if (merchantView) {
    row.setAttribute('role', 'listitem');
    row.setAttribute('aria-label', `${offer.groupName}, ${offer.sizeText === '—' ? '크기 미표기' : offer.sizeText}, kg당 ${won.format(offer.price_krw_per_kg)}원`);
  }
  const gradeTag = row.querySelector('.grade-tag');
  gradeTag.textContent = offer.grade || '등급 미표기';
  gradeTag.classList.toggle('grade-muted', !offer.grade);
  row.querySelector('.condition').textContent = offer.conditionText;
  row.querySelector('.origin').textContent = offer.originText;
  const sizeCell = row.querySelector('.size-cell');
  sizeCell.classList.toggle('size-missing', offer.sizeText === '—');
  row.querySelector('.size').textContent = offer.sizeText === '—' ? '미표기' : offer.sizeText;
  const merchantCell = row.querySelector('.merchant-cell');
  if (merchantView) {
    merchantCell.dataset.label = '품목';
    const stallLabel = Object.assign(document.createElement('span'), { className: 'stall-item-label', textContent: '오늘 품목' });
    const itemName = Object.assign(document.createElement('strong'), { className: 'offer-item-name', textContent: offer.groupName });
    merchantCell.replaceChildren(stallLabel, itemName);
  } else {
    const link = merchantLink(offer);
    merchantCell.replaceChildren(link ?? Object.assign(document.createElement('strong'), { className: 'merchant-name', textContent: offer.merchant_name }));
  }
  const source = sourceInfo(offer.sources);
  const sourceBadge = row.querySelector('.source-badge');
  sourceBadge.textContent = source.id?.startsWith('band-') ? '밴드' : source.label;
  const postUrl = sourcePostUrl(offer);
  if (postUrl) sourceBadge.href = postUrl;
  else sourceBadge.removeAttribute('href');
  row.querySelector('.price').textContent = `${won.format(offer.price_krw_per_kg)}원`;
  row.querySelector('.posted-time').textContent = offer.posted_at ? formatter.format(new Date(offer.posted_at)) : '시각 미표기';
  const cells = {
    size: row.querySelector('.size-cell'),
    price: row.querySelector('.price-cell'),
    grade: row.querySelector('.grade-cell'),
    condition: row.querySelector('.condition-cell'),
    origin: row.querySelector('.origin-cell'),
    merchant: row.querySelector('.merchant-cell'),
    source: row.querySelector('.source-cell'),
    posted: row.querySelector('.posted-time')
  };
  const order = merchantView
    ? ['merchant', 'size', 'price', 'grade', 'condition', 'origin', 'source', 'posted']
    : ['size', 'price', 'grade', 'condition', 'origin', 'merchant', 'source', 'posted'];
  row.append(...order.map((key) => cells[key]));
  return row;
}

function sortConfirmedOffers(offers, { byItem = false } = {}) {
  return [...offers].sort((a, b) => {
    if (byItem) {
      const itemOrder = a.groupName.localeCompare(b.groupName, 'ko');
      if (itemOrder) return itemOrder;
    }
    const availabilityOrder = (a.availability === 'available' ? 0 : 1) - (b.availability === 'available' ? 0 : 1);
    return availabilityOrder || a.price_krw_per_kg - b.price_krw_per_kg;
  });
}

function renderReferenceRow(offer, { showItem = false } = {}) {
  const row = document.createElement('article');
  row.className = 'reference-row';
  row.setAttribute('role', 'row');

  const conditionCell = document.createElement('div');
  conditionCell.className = 'reference-condition-cell';
  conditionCell.dataset.label = showItem ? '품목·조건' : '조건';
  const badge = document.createElement('span');
  badge.className = 'reference-badge';
  badge.textContent = 'kg 단가 미확정';
  const condition = document.createElement('span');
  condition.className = 'reference-condition';
  condition.textContent = [showItem ? offer.groupName : null, offer.conditionText].filter(Boolean).join(' · ');
  conditionCell.append(badge, condition);

  const noteCell = document.createElement('div');
  noteCell.className = 'reference-note-cell';
  noteCell.dataset.label = '비고';
  const note = document.createElement('strong');
  note.textContent = offer.reviewNote || '총액 기준 참고 거래';
  const explanation = document.createElement('small');
  explanation.textContent = 'kg 단가 비교에서는 제외';
  noteCell.append(note, explanation);

  const merchantCell = document.createElement('div');
  merchantCell.className = 'merchant-cell';
  merchantCell.dataset.label = '상회';
  const merchant = merchantLink(offer);
  merchantCell.append(merchant ?? Object.assign(document.createElement('strong'), { className: 'merchant-name', textContent: offer.merchant_name }));

  const priceCell = document.createElement('div');
  priceCell.className = 'price-cell';
  priceCell.dataset.label = '원/kg';
  const price = document.createElement('strong');
  price.className = 'reference-price';
  price.textContent = '—';
  priceCell.append(price);

  const sourceCell = document.createElement('div');
  sourceCell.className = 'source-cell';
  sourceCell.dataset.label = '출처';
  const source = sourceInfo(offer.sources);
  const sourceBadge = document.createElement('a');
  sourceBadge.className = 'source-badge';
  sourceBadge.target = '_blank';
  sourceBadge.rel = 'noreferrer';
  sourceBadge.textContent = source.id?.startsWith('band-') ? '밴드' : source.label;
  const postUrl = sourcePostUrl(offer);
  if (postUrl) sourceBadge.href = postUrl;
  sourceCell.append(sourceBadge);

  const posted = document.createElement('time');
  posted.className = 'posted-time';
  posted.dataset.label = '게시글';
  posted.textContent = offer.posted_at ? formatter.format(new Date(offer.posted_at)) : '시각 미표기';

  row.append(conditionCell, noteCell, merchantCell, priceCell, sourceCell, posted);
  return row;
}

function populateReferenceSection(container, offers, { showItem = false } = {}) {
  container.replaceChildren();
  container.hidden = offers.length === 0;
  if (!offers.length) return;

  const head = document.createElement('div');
  head.className = 'reference-section-head';
  const title = document.createElement('strong');
  title.textContent = '참고 거래';
  const description = document.createElement('span');
  description.textContent = `${won.format(offers.length)}건 · 비교 가격에서 제외`;
  head.append(title, description);

  const header = document.createElement('div');
  header.className = 'reference-header';
  header.setAttribute('role', 'row');
  [showItem ? '품목·조건' : '조건', '비고', '상회', '원/kg', '출처', '게시글'].forEach((label) => {
    const cell = document.createElement('span');
    cell.setAttribute('role', 'columnheader');
    cell.textContent = label;
    header.append(cell);
  });

  const list = document.createElement('div');
  list.className = 'reference-list';
  [...offers]
    .sort((a, b) => (showItem ? a.groupName.localeCompare(b.groupName, 'ko') : 0) || String(b.posted_at).localeCompare(String(a.posted_at)))
    .forEach((offer) => list.append(renderReferenceRow(offer, { showItem })));
  container.append(head, header, list);
}

function stableHash(value) {
  return [...String(value ?? '')].reduce((hash, character) => ((hash * 31) + character.codePointAt(0)) >>> 0, 7);
}

function speciesSprite(name) {
  const [set, index] = SPECIES_SPRITES[name] ?? [];
  if (!set) return null;
  if (set === 'illustration') return { individual: true, url: 'assets/species/nong-eo-v3.png', label: name };
  if (set === 'asset') return { individual: true, url: `assets/species/${index}`, label: name };
  return { individual: true, url: `assets/species/${set}-${index}.png`, label: name };
}

function speciesHeadSide(name) {
  return LEFT_FACING_SPECIES.has(name) ? 'left' : 'right';
}

function itemSprite(name, className = 'seafood-sprite') {
  const sprite = speciesSprite(name);
  if (sprite) return createSprite(className, sprite);
  const fallback = document.createElement('span');
  fallback.className = `${className} species-pending`;
  fallback.setAttribute('role', 'img');
  fallback.setAttribute('aria-label', `${name} 이미지 준비 중`);
  fallback.textContent = '◌';
  return fallback;
}

function detailItemSprite(name) {
  const sprite = speciesSprite(name);
  if (sprite) return createSprite('detail-fish-sprite', sprite);
  const fallback = document.createElement('span');
  fallback.className = 'detail-fish-sprite species-pending';
  fallback.setAttribute('aria-label', `${name} 이미지 준비 중`);
  fallback.textContent = '◌';
  return fallback;
}

function merchantStallSprite(className, merchant) {
  const sourceId = sourceInfo(merchant.first.sources).id;
  const url = MERCHANT_STALL_IMAGES[sourceId] ?? MERCHANT_STALL_IMAGES['band-mideum'];
  return createSprite(className, { individual: true, url, label: `${merchant.name} 좌판` });
}

function visualSize(group) {
  const maxKg = Math.max(0, ...group.offers.map((offer) => Number(offer.size_max_kg ?? offer.size_min_kg ?? 0)).filter(Number.isFinite));
  const normalized = maxKg ? Math.min(1, Math.log1p(maxKg) / Math.log(9)) : .38;
  const size = 3.45 + normalized * 3.2;
  return group.name === '줄돔' ? size * .76 : size;
}

function isBottomDweller(group) {
  return group.category !== '활어' || BOTTOM_DWELLERS.has(group.name);
}

function aquariumPlacement(group, index, floorIndex = 0, floorCount = 1) {
  const salt = stableHash(group.key);
  const bottom = isBottomDweller(group);
  // Flatfish share the floor with shellfish: they stay there rather than
  // joining the open-water swim loop.
  const stationary = bottom;
  const lane = index % 4;
  const openWaterX = 4 + ((index * 29 + salt % 17) % 86);
  // Every floor resident gets its own horizontal bay. Its visual position is
  // varied within that safe bay so the bed reads as natural, not as a grid.
  // Width is capped by the same bay in CSS, preventing any overlap.
  const floorXJitter = (Math.floor(salt / 7) % 7) * .05;
  const x = bottom ? (floorIndex / Math.max(1, floorCount)) * 100 + floorXJitter : openWaterX;
  const floorJitter = ((Math.floor(salt / 13) % 11) - 5) * .72;
  const y = bottom ? 76 + floorJitter : 15 + lane * 15 + (salt % 7);
  const width = visualSize(group);
  return {
    bottom, stationary, x, y, width, floorIndex, floorCount, floorBayWidth: 100 / Math.max(1, floorCount)
  };
}

function displayFishName(name) {
  return String(name ?? '')
    .replace(/\s*\d+\s*(?:번|호)(?=$|\s|[)\]）])/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function currentTranslate(element) {
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === 'none') return { x: 0, y: 0 };
  try {
    const matrix = new DOMMatrixReadOnly(transform);
    return { x: matrix.m41, y: matrix.m42 };
  } catch {
    const values = transform.match(/^matrix\(([^)]+)\)$/)?.[1]?.split(',').map(Number);
    return values?.length === 6 ? { x: values[4], y: values[5] } : { x: 0, y: 0 };
  }
}

function snapshotFishPositions(scene) {
  for (const button of scene.querySelectorAll('.fish-choice')) {
    // A fish is moved by a Web Animation, whose live transform does not
    // reliably become an inline style through getComputedStyle alone. Commit
    // its current frame before cancellation so pinning preserves the exact
    // point visible at the moment the button was pressed.
    for (const animation of button.getAnimations({ subtree: false })) {
      try { animation.commitStyles(); } catch { /* older engines: use the computed fallback below */ }
    }
    const { x, y } = currentTranslate(button);
    button.style.transform = `translate(${x}px, ${y}px)`;
  }
}

function startAquariumMotion(scene) {
  stopAquariumMotion();
  activeAquariumScene = scene;
  scene.classList.toggle('aquarium-pinned', state.aquariumPinned);
  if (state.aquariumPinned) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  let alive = true;
  let inView = true;
  const timers = new Set();
  const animations = new Set();
  const canMove = () => alive && inView && document.visibilityState === 'visible';
  const pauseOrPlay = () => {
    for (const animation of animations) {
      if (canMove()) animation.play();
      else animation.pause();
    }
  };
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    pauseOrPlay();
  }, { threshold: .08 });
  observer.observe(scene);
  document.addEventListener('visibilitychange', pauseOrPlay);

  for (const button of scene.querySelectorAll('.fish-choice:not(.stationary)')) {
    const sprite = button.querySelector('.seafood-sprite');
    if (!sprite) continue;
    let { x, y } = currentTranslate(button);
    const salt = stableHash(button.getAttribute('aria-label'));
    const queue = (delay = 1100 + ((salt + Math.floor(Math.random() * 2500)) % 2900)) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        if (!canMove()) return queue(2500);
        const baseX = button.offsetLeft;
        const baseY = button.offsetTop;
        const minX = -baseX + 8;
        const maxX = Math.max(minX, scene.clientWidth - baseX - button.offsetWidth - 8);
        const minY = Math.max(-baseY + 92, -82);
        const maxY = Math.min(scene.clientHeight - baseY - button.offsetHeight - 116, 82);
        let nextX = minX + Math.random() * (maxX - minX);
        if (Math.abs(nextX - x) < 80) nextX = nextX < x ? Math.min(maxX, x + 105) : Math.max(minX, x - 105);
        const nextY = minY + Math.random() * Math.max(0, maxY - minY);
        // Individual assets do not all share the same source orientation.
        // Flip against each asset's checked head side so it always leads.
        const headPointsRight = button.dataset.headSide === 'right';
        const direction = (nextX > x) === headPointsRight ? 1 : -1;
        const distance = Math.hypot(nextX - x, nextY - y);
        sprite.style.setProperty('--swim-facing', direction);
        button.classList.add('is-swimming');
        const animation = button.animate([
          { transform: `translate(${x}px, ${y}px)` },
          { transform: `translate(${nextX}px, ${nextY}px)` }
        ], {
          duration: Math.min(8200, Math.max(2600, 1800 + distance * 7)),
          easing: 'cubic-bezier(.25, 1, .5, 1)',
          fill: 'forwards'
        });
        animations.add(animation);
        animation.finished.catch(() => {}).then(() => {
          animations.delete(animation);
          button.classList.remove('is-swimming');
          if (!alive) return;
          x = nextX; y = nextY;
          button.style.transform = `translate(${x}px, ${y}px)`;
          queue();
        });
      }, delay);
      timers.add(timer);
    };
    queue(650 + (salt % 2100));
  }

  // Bottom residents crawl only inside their own collision-free bays. This is
  // intentionally far slower and shorter than open-water swimming.
  for (const button of scene.querySelectorAll('.fish-choice.stationary.bottom-dweller')) {
    let { x, y } = currentTranslate(button);
    const salt = stableHash(button.getAttribute('aria-label'));
    const queue = (delay = 850 + ((salt + Math.floor(Math.random() * 1800)) % 2600)) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        if (!canMove()) return queue(2600);
        const floorCount = Number(button.dataset.floorCount ?? 1);
        const floorIndex = Number(button.dataset.floorIndex ?? 0);
        const bayWidth = scene.clientWidth / Math.max(1, floorCount);
        const bayLeft = floorIndex * bayWidth;
        const minX = bayLeft - button.offsetLeft + 3;
        const maxX = bayLeft + bayWidth - button.offsetLeft - button.offsetWidth - 3;
        let nextX = minX + Math.random() * Math.max(0, maxX - minX);
        // Do not settle back on the same point: even the narrowest tray bay
        // gets a visibly different crawl position on the next move.
        if (Math.abs(nextX - x) < 3 && maxX - minX >= 5) nextX = nextX < x ? maxX : minX;
        const nextY = Math.max(-7, Math.min(7, y + (Math.random() - .5) * 10));
        const distance = Math.hypot(nextX - x, nextY - y);
        if (distance < 1.2) return queue(1800);
        button.classList.add('is-crawling');
        const animation = button.animate([
          { transform: `translate(${x}px, ${y}px)` },
          { transform: `translate(${nextX}px, ${nextY}px)` }
        ], {
          duration: Math.min(6200, Math.max(2400, 2100 + distance * 260)),
          easing: 'cubic-bezier(.25, 1, .5, 1)',
          fill: 'forwards'
        });
        animations.add(animation);
        animation.finished.catch(() => {}).then(() => {
          animations.delete(animation);
          button.classList.remove('is-crawling');
          if (!alive) return;
          x = nextX; y = nextY;
          button.style.transform = `translate(${x}px, ${y}px)`;
          queue();
        });
      }, delay);
      timers.add(timer);
    };
    queue(650 + (salt % 1900));
  }

  stopAquariumMotion = () => {
    alive = false;
    for (const timer of timers) window.clearTimeout(timer);
    for (const animation of animations) animation.cancel();
    timers.clear(); animations.clear(); observer.disconnect();
    document.removeEventListener('visibilitychange', pauseOrPlay);
    if (activeAquariumScene === scene) activeAquariumScene = null;
    stopAquariumMotion = () => {};
  };
}

function updateAquariumPinButton() {
  const button = $('#aquariumPinButton');
  const itemView = state.view === 'items';
  button.hidden = !itemView;
  button.classList.toggle('is-pinned', state.aquariumPinned);
  button.setAttribute('aria-pressed', String(state.aquariumPinned));
  button.textContent = state.aquariumPinned ? '수조 고정됨' : '수조 고정';
}

function toggleAquariumPin() {
  const pinning = !state.aquariumPinned;
  const scene = activeAquariumScene;
  if (pinning && scene) snapshotFishPositions(scene);
  state.aquariumPinned = pinning;
  stopAquariumMotion();
  if (scene) {
    activeAquariumScene = scene;
    scene.classList.toggle('aquarium-pinned', state.aquariumPinned);
    if (!state.aquariumPinned) startAquariumMotion(scene);
  }
  updateAquariumPinButton();
}

function createSprite(className, { index, columns, rows, url, label, individual = false }) {
  if (individual) {
    const image = document.createElement('img');
    image.className = className; image.src = siteUrl(url); image.alt = label; image.decoding = 'async';
    return image;
  }
  const sprite = document.createElement('span');
  sprite.className = className;
  sprite.setAttribute('role', 'img');
  sprite.setAttribute('aria-label', label);
  const column = index % columns;
  const row = Math.floor(index / columns);
  sprite.style.backgroundImage = `url('${siteUrl(url)}')`;
  sprite.style.backgroundSize = `${columns * 100}% ${rows * 100}%`;
  sprite.style.backgroundPosition = `${(column / Math.max(1, columns - 1)) * 100}% ${(row / Math.max(1, rows - 1)) * 100}%`;
  return sprite;
}

function makeItemGroups(offers) {
  const groups = new Map();
  for (const offer of offers) {
    if (!groups.has(offer.groupKey)) groups.set(offer.groupKey, { key: offer.groupKey, name: offer.groupName, category: itemCategory(offer.groupName), offers: [] });
    groups.get(offer.groupKey).offers.push(offer);
  }
  return [...groups.values()].sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.name.localeCompare(b.name, 'ko'));
}

function confirmedOffers(offers) {
  return offers.filter((offer) => offer.availability !== 'needs_review');
}

function bestPrice(offers) {
  return confirmedOffers(offers)
    .filter((offer) => offer.availability === 'available')
    .sort((a, b) => a.price_krw_per_kg - b.price_krw_per_kg)[0] ?? null;
}

function createDetailRow(offer, { showItem = false } = {}) {
  const row = document.createElement('div');
  row.className = 'market-detail-row';
  row.classList.toggle('with-item', showItem);
  if (showItem) {
    const sprite = detailItemSprite(offer.groupName);
    const item = document.createElement('strong'); item.className = 'detail-item-name'; item.textContent = offer.groupName;
    row.append(sprite, item);
  } else {
    const merchant = merchantLink(offer) ?? Object.assign(document.createElement('strong'), { className: 'detail-item-name', textContent: offer.merchant_name });
    row.append(merchant);
  }
  const conditions = document.createElement('span');
  conditions.className = 'detail-condition';
  conditions.textContent = [offer.sizeText === '—' ? '크기 미표기' : offer.sizeText, offer.grade, offer.conditionText === '조건 미표기' ? null : offer.conditionText, offer.originText === '—' ? null : offer.originText].filter(Boolean).join(' · ');
  const price = document.createElement('strong');
  price.className = 'detail-price';
  price.textContent = offer.availability === 'needs_review' ? '원/kg 미확정' : `${won.format(offer.price_krw_per_kg)}원`;
  const postUrl = sourcePostUrl(offer);
  if (postUrl) {
    const source = document.createElement('a');
    source.className = 'detail-source'; source.href = postUrl; source.target = '_blank'; source.rel = 'noreferrer'; source.textContent = '게시글';
    row.append(conditions, price, source);
  } else row.append(conditions, price);
  return row;
}

function createInspector({ title, kicker, category, offers, sprite, showItem = false, merchantLinkOffer = null }) {
  const panel = document.createElement('aside');
  panel.className = 'market-inspector';
  panel.setAttribute('aria-live', 'polite');
  const head = document.createElement('header'); head.className = 'inspector-head';
  const identity = document.createElement('div'); identity.className = 'inspector-identity';
  identity.append(sprite);
  const copy = document.createElement('div');
  const label = document.createElement('p'); label.className = 'inspector-kicker'; label.textContent = kicker;
  const heading = document.createElement('h3');
  if (merchantLinkOffer) heading.append(merchantLink(merchantLinkOffer) ?? document.createTextNode(title));
  else heading.textContent = title;
  const sub = document.createElement('span'); sub.textContent = category;
  copy.append(label, heading, sub); identity.append(copy); head.append(identity); panel.append(head);

  const confirmed = confirmedOffers(offers);
  const references = offers.filter((offer) => offer.availability === 'needs_review');
  const best = bestPrice(offers);
  const uniqueMerchants = new Set(offers.map((offer) => offer.merchant_id || offer.merchant_name)).size;
  const metrics = document.createElement('div'); metrics.className = 'inspector-metrics';
  for (const [labelText, value] of [
    ['최저', best ? `${won.format(best.price_krw_per_kg)}원/kg` : '—'],
    [showItem ? '품목' : '상회', `${won.format(showItem ? new Set(offers.map((offer) => offer.groupKey)).size : uniqueMerchants)}곳`],
    ['참고', `${won.format(references.length)}건`]
  ]) {
    const metric = document.createElement('div');
    const key = document.createElement('span'); key.textContent = labelText;
    const valueNode = document.createElement('strong'); valueNode.textContent = value;
    metric.append(key, valueNode); metrics.append(metric);
  }
  panel.append(metrics);

  const listTitle = document.createElement('p'); listTitle.className = 'inspector-list-title'; listTitle.textContent = showItem ? '이 상회의 품목' : '판매 상회 비교';
  const list = document.createElement('div'); list.className = 'market-detail-list';
  const rows = showItem
    ? [...confirmed].sort((a, b) => a.groupName.localeCompare(b.groupName, 'ko') || a.price_krw_per_kg - b.price_krw_per_kg)
    : sortConfirmedOffers(confirmed);
  rows.forEach((offer) => list.append(createDetailRow(offer, { showItem })));
  if (!rows.length) {
    const empty = document.createElement('p'); empty.className = 'inspector-empty'; empty.textContent = '확정 kg 단가가 없습니다.'; list.append(empty);
  }
  panel.append(listTitle, list);
  return panel;
}

function openMarketPopup(options) {
  document.querySelector('#marketPopup')?.close();
  document.querySelector('#marketPopup')?.remove();
  const popup = document.createElement('dialog');
  popup.id = 'marketPopup'; popup.className = 'market-popup';
  popup.setAttribute('aria-label', `${options.title} 상세 시세`);
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'popup-close'; close.setAttribute('aria-label', '상세 시세 닫기'); close.textContent = '×';
  close.addEventListener('click', () => popup.close());
  popup.addEventListener('click', (event) => { if (event.target === popup) popup.close(); });
  popup.addEventListener('close', () => popup.remove());
  popup.append(close, createInspector(options));
  document.body.append(popup); popup.showModal();
}

function renderItems(offers) {
  const table = $('#offerTable'); table.replaceChildren();
  const groups = makeItemGroups(offers);
  if (!groups.length) return 0;
  const selector = document.createElement('section'); selector.className = 'market-selector aquarium-selector';
  const aquarium = document.createElement('div'); aquarium.className = 'aquarium-scene';
  const sceneHead = document.createElement('div'); sceneHead.className = 'scene-head';
  sceneHead.innerHTML = '<span>오늘의 수조</span>';
  const grid = document.createElement('div'); grid.className = 'aquarium-grid';
  const floorCount = groups.filter(isBottomDweller).length;
  let floorIndex = 0;
  groups.forEach((group, index) => {
    const placement = aquariumPlacement(group, index, isBottomDweller(group) ? floorIndex++ : 0, floorCount);
    const button = document.createElement('button'); button.type = 'button'; button.className = `fish-choice category-${CATEGORY_ORDER[group.category]}`;
    button.classList.toggle('bottom-dweller', placement.bottom);
    button.classList.toggle('stationary', placement.stationary);
    button.style.setProperty('--fish-x', `${placement.x}%`);
    button.style.setProperty('--fish-y', `${placement.y}%`);
    button.style.setProperty('--fish-width', `${placement.width.toFixed(2)}rem`);
    button.style.setProperty('--floor-count', String(placement.floorCount));
    button.style.setProperty('--floor-bay-width', `${placement.floorBayWidth.toFixed(4)}%`);
    button.dataset.floorCount = String(placement.floorCount);
    button.dataset.floorIndex = String(placement.floorIndex);
    button.dataset.headSide = speciesHeadSide(group.name);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `${group.name}, ${group.category}, ${confirmedOffers(group.offers).length}개 가격`);
    const spriteMotion = document.createElement('span');
    spriteMotion.className = 'fish-sprite-motion';
    spriteMotion.append(itemSprite(group.name));
    button.append(spriteMotion, Object.assign(document.createElement('span'), { className: 'fish-choice-name', textContent: displayFishName(group.name) }));
    button.addEventListener('click', () => openMarketPopup({
      title: displayFishName(group.name), kicker: '선택한 수조', category: group.category, offers: group.offers, sprite: itemSprite(group.name, 'inspector-sprite')
    }));
    grid.append(button);
  });
  aquarium.append(sceneHead, grid);
  selector.append(aquarium); table.append(selector);
  startAquariumMotion(aquarium);
  return groups.length;
}

function makeMerchants(offers) {
  const merchants = new Map();
  for (const offer of offers) {
    const key = offer.merchant_id || offer.merchant_name;
    if (!merchants.has(key)) merchants.set(key, { key, name: offer.merchant_name, offers: [], first: offer });
    merchants.get(key).offers.push(offer);
  }
  return [...merchants.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

function renderMerchants(offers) {
  const table = $('#offerTable'); table.replaceChildren();
  const merchants = makeMerchants(offers);
  if (!merchants.length) return 0;
  const selector = document.createElement('section'); selector.className = 'market-selector stall-selector';
  const alley = document.createElement('div'); alley.className = 'market-alley';
  const sceneHead = document.createElement('div'); sceneHead.className = 'scene-head';
  sceneHead.innerHTML = '<span>오늘의 시장</span>';
  const grid = document.createElement('div'); grid.className = 'stall-grid';
  for (const merchant of merchants) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'stall-choice';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `${merchant.name}, 확정 ${confirmedOffers(merchant.offers).length}건`);
    const sprite = merchantStallSprite('stall-sprite', merchant);
    const count = document.createElement('span'); count.className = 'stall-count'; count.textContent = `확정 ${confirmedOffers(merchant.offers).length}`;
    button.append(sprite, count);
    button.addEventListener('click', () => openMarketPopup({
      title: merchant.name, kicker: '선택한 상회', category: '좌판 품목과 kg 가격', offers: merchant.offers, showItem: true, merchantLinkOffer: merchant.first,
      sprite: merchantStallSprite('inspector-stall-sprite', merchant)
    }));
    grid.append(button);
  }
  alley.append(sceneHead, grid);
  selector.append(alley); table.append(selector);
  return merchants.length;
}

function renderOffers() {
  stopAquariumMotion();
  document.body.classList.toggle('immersive-items', state.view === 'items');
  document.body.classList.toggle('immersive-merchants', state.view === 'merchants');
  const matchingOffers = filteredOffers();
  const includeReferences = $('#referenceInput').checked;
  const visibleOffers = includeReferences
    ? matchingOffers
    : matchingOffers.filter((offer) => offer.availability !== 'needs_review');
  const count = state.view === 'items' ? renderItems(visibleOffers) : renderMerchants(visibleOffers);
  $('#offerTable').setAttribute('aria-busy', 'false');
  document.body.classList.remove('is-loading');
  $('#emptyState').hidden = count > 0;
  const confirmed = matchingOffers.filter((offer) => offer.availability !== 'needs_review');
  const references = matchingOffers.filter((offer) => offer.availability === 'needs_review');
  $('#confirmedCount').textContent = won.format(confirmed.length);
  $('#referenceCount').textContent = won.format(references.length);
  $('#itemCount').textContent = won.format(new Set(matchingOffers.map((offer) => offer.groupKey)).size);
}

function formatDateKey(date) {
  if (!date) return '날짜 미표기';
  const [year, month, day] = date.split('-').map(Number);
  return `${year}년 ${month}월 ${day}일`;
}

function renderHeader() {
  const run = state.data?.latestRun;
  const date = state.data?.date ?? $('#dateInput').value;
  $('#boardDate').textContent = `${formatDateKey(date)} 기준 · 확정 kg 단가와 참고 거래를 분리해 표시`;
  $('#headerDateLabel').textContent = date ? `${formatDateKey(date)} ▾` : '날짜 선택';
  renderDateRail();
  if (!run) {
    $('#asOf').textContent = '수집 기록 없음';
    return;
  }
  $('#asOf').textContent = run.finished_at ? `${formatter.format(new Date(run.finished_at))} 수집` : '수집 중';
}

function getDateSummaries() {
  return state.runtime.dateSummaries
    ?? (state.runtime.dates ?? []).map((date) => ({ date, total: (state.runtime.availableDates ?? []).includes(date) ? 1 : 0 }));
}

function monthKey(date) {
  return String(date ?? '').slice(0, 7);
}

function calendarDateKey(year, monthIndex, day) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function positionDatePicker() {
  const picker = $('#datePicker');
  const trigger = $('#headerDateButton');
  const rect = trigger.getBoundingClientRect();
  const gap = 8;
  const width = picker.offsetWidth;
  const height = picker.offsetHeight;
  const left = Math.min(window.innerWidth - width - gap, Math.max(gap, rect.right - width));
  const below = rect.bottom + gap;
  const top = below + height <= window.innerHeight - gap ? below : Math.max(gap, rect.top - height - gap);
  picker.style.left = `${Math.round(left)}px`;
  picker.style.top = `${Math.round(top)}px`;
}

function renderDatePicker() {
  const picker = $('#datePicker');
  if (!picker) return;
  const summaries = getDateSummaries();
  const byDate = new Map(summaries.map((summary) => [summary.date, summary]));
  const availableDates = summaries.filter((summary) => summary.total > 0).map((summary) => summary.date).sort();
  const selectedDate = state.data?.date ?? $('#dateInput').value;
  const fallbackMonth = monthKey(selectedDate) || monthKey(availableDates.at(-1)) || monthKey(today());
  if (!state.calendarMonth || !/^\d{4}-\d{2}$/.test(state.calendarMonth)) state.calendarMonth = fallbackMonth;
  const [year, month] = state.calendarMonth.split('-').map(Number);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  $('#datePickerMonth').textContent = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', timeZone: 'Asia/Seoul' }).format(monthStart);
  const grid = $('#datePickerGrid');
  grid.replaceChildren();
  for (let blank = 0; blank < monthStart.getUTCDay(); blank += 1) grid.append(document.createElement('span'));
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = calendarDateKey(year, month - 1, day);
    const summary = byDate.get(date);
    const complete = Boolean(summary?.total > 0);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'calendar-day';
    button.classList.toggle('complete', complete);
    button.classList.toggle('active', date === selectedDate);
    button.disabled = !complete;
    button.textContent = String(day);
    button.setAttribute('aria-pressed', String(date === selectedDate));
    button.setAttribute('aria-label', complete
      ? `${formatDateKey(date)}, 수집 완료, 확정 ${summary.confirmed ?? summary.total}건`
      : `${formatDateKey(date)}, 수집 기록 없음`);
    if (complete) button.addEventListener('click', async () => {
      if ($('#dateInput').value !== date) {
        $('#dateInput').value = date;
        await load();
      }
      closeDatePicker();
    });
    grid.append(button);
  }
  const firstMonth = monthKey(availableDates[0]);
  const lastMonth = monthKey(availableDates.at(-1));
  $('#datePickerPrevious').disabled = !firstMonth || state.calendarMonth <= firstMonth;
  $('#datePickerNext').disabled = !lastMonth || state.calendarMonth >= lastMonth;
  $('#datePickerHint').textContent = availableDates.length
    ? `청록색 ${availableDates.length}일만 수집 완료되어 선택할 수 있습니다.`
    : '수집이 완료된 날짜가 없습니다.';
}

function openDatePicker() {
  const selectedDate = state.data?.date ?? $('#dateInput').value;
  state.calendarMonth = monthKey(selectedDate) || state.calendarMonth;
  renderDatePicker();
  const picker = $('#datePicker');
  picker.hidden = false;
  $('#headerDateButton').setAttribute('aria-expanded', 'true');
  requestAnimationFrame(positionDatePicker);
}

function closeDatePicker() {
  const picker = $('#datePicker');
  picker.hidden = true;
  $('#headerDateButton').setAttribute('aria-expanded', 'false');
}

function renderDateRail() {
  const rail = $('#dateRail');
  rail.replaceChildren();
  const summaries = getDateSummaries();
  const selectedDate = state.data?.date ?? $('#dateInput').value;

  for (const summary of summaries) {
    const available = summary.total > 0;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'market-date';
    button.classList.toggle('available', available);
    button.classList.toggle('active', summary.date === selectedDate);
    button.disabled = !available;
    button.dataset.date = summary.date;
    button.setAttribute('aria-pressed', String(summary.date === selectedDate));
    button.setAttribute('aria-label', available
      ? `${formatDateKey(summary.date)}, 확정 ${summary.confirmed ?? summary.total}건, 참고 ${summary.references ?? 0}건`
      : `${formatDateKey(summary.date)}, 자료 없음`);

    const day = document.createElement('span');
    day.className = 'market-date-day';
    day.textContent = weekdayFormatter.format(new Date(`${summary.date}T12:00:00+09:00`));
    const number = document.createElement('strong');
    number.className = 'market-date-number';
    const [, month, date] = summary.date.split('-').map(Number);
    number.textContent = `${month}.${String(date).padStart(2, '0')}`;
    const count = document.createElement('span');
    count.className = 'market-date-count';
    count.textContent = available
      ? `확정 ${won.format(summary.confirmed ?? summary.total)} · 참고 ${won.format(summary.references ?? 0)}`
      : '자료 없음';
    button.append(day, number, count);
    if (available) {
      button.addEventListener('click', async () => {
        if ($('#dateInput').value === summary.date) return;
        $('#dateInput').value = summary.date;
        await load();
      });
    }
    rail.append(button);
  }
}

function updateBoardCopy() {
  const itemView = state.view === 'items';
  $('#boardTitle').textContent = itemView ? '오늘의 수조' : '오늘의 시장';
  $('#offerTable').setAttribute('aria-label', itemView ? '수조형 품목 시세판' : '좌판형 상회 시세판');
  updateAquariumPinButton();
}

async function load() {
  const date = $('#dateInput').value || today();
  let response;
  if (state.runtime.static) {
    const available = state.runtime.availableDates ?? [];
    const selectedDate = available.includes(date) ? date : state.runtime.latestDate;
    response = await fetch(siteUrl(`data/${encodeURIComponent(selectedDate)}.json`));
    if (!response.ok) response = await fetch(siteUrl('data/latest.json'));
  } else {
    response = await fetch(`/api/dashboard?date=${encodeURIComponent(date)}`);
  }
  if (!response.ok) throw new Error(`가격 데이터를 불러오지 못했습니다 (${response.status})`);
  state.data = await response.json();
  if (state.data.date) {
    $('#dateInput').value = state.data.date;
  }
  renderHeader(); renderOffers();
}

async function loadRuntime() {
  const staticHost = window.location.protocol === 'https:' || window.location.hostname.endsWith('.github.io');
  const staticResponse = staticHost ? await fetch(siteUrl('runtime.json')).catch(() => null) : null;
  if (staticResponse?.ok) state.runtime = await staticResponse.json();
  else {
    const dynamicResponse = await fetch('/api/runtime').catch(() => null);
    if (dynamicResponse?.ok) state.runtime = await dynamicResponse.json();
    else {
      const fallbackResponse = await fetch(siteUrl('runtime.json')).catch(() => null);
      if (!fallbackResponse?.ok) return;
      state.runtime = await fallbackResponse.json();
    }
  }
  const canCollect = !state.runtime.static && !state.runtime.readOnly;
  $('#collectButton').hidden = !canCollect;
  $('#headerCollectButton').hidden = !canCollect;
  $('#dateControl').hidden = Boolean(state.runtime.static);
  renderDateRail();
  updateBoardCopy();
}

$('#dateInput').value = today();
$('#dateInput').addEventListener('change', load);
$('#headerDateButton').addEventListener('click', () => ($('#datePicker').hidden ? openDatePicker() : closeDatePicker()));
$('#datePickerPrevious').addEventListener('click', () => {
  const [year, month] = state.calendarMonth.split('-').map(Number);
  state.calendarMonth = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
  renderDatePicker(); positionDatePicker();
});
$('#datePickerNext').addEventListener('click', () => {
  const [year, month] = state.calendarMonth.split('-').map(Number);
  state.calendarMonth = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
  renderDatePicker(); positionDatePicker();
});
document.addEventListener('pointerdown', (event) => {
  const picker = $('#datePicker');
  if (!picker.hidden && !picker.contains(event.target) && !$('#headerDateButton').contains(event.target)) closeDatePicker();
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeDatePicker(); });
window.addEventListener('resize', () => { if (!$('#datePicker').hidden) positionDatePicker(); });
$('#aquariumPinButton').addEventListener('click', toggleAquariumPin);
$('#searchInput').addEventListener('input', renderOffers);
$('#soldOutInput').addEventListener('change', renderOffers);
$('#referenceInput').addEventListener('change', renderOffers);
document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => {
  state.view = button.dataset.view;
  document.querySelectorAll('[data-view]').forEach((item) => {
    const active = item === button;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  });
  updateBoardCopy();
  renderOffers();
}));
async function requestCollection(button) {
  const originalLabel = button.textContent;
  button.disabled = true; button.textContent = '수집 중…';
  try {
    const date = $('#dateInput').value || today();
    const response = await fetch(`/api/collect?date=${encodeURIComponent(date)}`, { method: 'POST' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    await loadRuntime();
    await load();
    if (result.publication?.status === 'failed') {
      window.alert(`수집은 완료됐지만 공개 페이지 발행에 실패했습니다. ${result.publication.error}`);
    } else if (result.status !== 'ok') {
      window.alert('일부 소스 수집이 실패해 공개 페이지에는 발행하지 않았습니다. 소스 상태를 확인한 뒤 다시 수집하세요.');
    }
  }
  catch (error) { window.alert(`수집을 시작하지 못했습니다. ${error.message}`); }
  finally { button.disabled = false; button.textContent = originalLabel; }
}

$('#collectButton').addEventListener('click', (event) => requestCollection(event.currentTarget));
$('#headerCollectButton').addEventListener('click', (event) => requestCollection(event.currentTarget));
loadRuntime().then(load).catch((error) => { console.error(`대시보드 오류: ${error.message}`); });
