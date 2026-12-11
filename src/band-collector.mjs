import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { CDP_ENDPOINT, CHROME_BIN, kstDateKey } from './config.mjs';

const KOREAN_DATE = /(20\d{2})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(오전|오후)\s*(\d{1,2}):(\d{2})/;
const MAX_DATE_SCAN_ROUNDS = Number(process.env.SASHIMI_BAND_MAX_DATE_SCAN_ROUNDS ?? 60);
const MAX_TARGET_ARTICLES = Number(process.env.SASHIMI_BAND_MAX_TARGET_ARTICLES ?? 500);
const SCROLL_WAIT_MS = Number(process.env.SASHIMI_BAND_SCROLL_WAIT_MS ?? 700);
const NAVIGATION_DEADLINE_MS = Number(process.env.SASHIMI_BAND_NAVIGATION_TIMEOUT_MS ?? 20_000);
const NETWORK_RECOVERY_WAIT_MS = Number(process.env.SASHIMI_BAND_NETWORK_RECOVERY_WAIT_MS ?? 1_500);
const FIRST_PAGE_TIMEOUT_MS = Number(process.env.SASHIMI_BAND_FIRST_PAGE_TIMEOUT_MS ?? 20_000);
// The BAND web client loads its feed from these JSON endpoints. Reading them
// gives the complete body, exact timestamp and original photos of each post,
// with no "...더보기" expansion or rendered-date parsing.
const FEED_API = /\/v[\d.]+\/get_posts(?:_and_announcements)?\?/;
// A post's own page loads the post through this batched request.
const POST_PAGE_API = /\/v[\d.]+\/batch\?/;
const POST_PAGE_TIMEOUT_MS = 15_000;
// Deleted posts leave gaps in the post numbers. This many gaps in a row end
// the walk through older posts.
const MAX_MISSING_POST_NUMBERS = 15;

const IMAGE_PRICE_POST = /단가|시세|판매가|가격/;

function withDeadline(promise, label, timeoutMs = NAVIGATION_DEADLINE_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} 시간 초과 (${timeoutMs}ms)`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Some merchants post the next day's price table the evening before, e.g.
// "2026 9/24 목요일 단가표" at 9/23 23:15. Such a post belongs to the date in
// its title, but only when that date is the posting day or the day after.
export function priceDateFromText(text, postedDate) {
  if (!postedDate) return null;
  const body = String(text ?? '')
    .replace(new RegExp(KOREAN_DATE.source, 'g'), ' ')
    .split('\n').filter((line) => !/게시글$|^\d+\s*(?:분|시간)\s*전$/.test(line.trim()))
    .slice(0, 12).join('\n');
  const match = body.match(/(?:(20\d{2})\s*[.\s/년-]\s*)?(\d{1,2})\s*(?:\/|월\s*)(\d{1,2})(?!\d)/);
  if (!match) return null;
  const [year, month, day] = [Number(match[1] ?? postedDate.slice(0, 4)), Number(match[2]), Number(match[3])];
  const candidates = [year, year + 1].map((value) => `${value}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  const nextDay = kstDateKey(new Date(new Date(`${postedDate}T00:00:00+09:00`).getTime() + 86_400_000));
  return candidates.find((date) => date === postedDate || date === nextDay) ?? null;
}

function previousDate(date) {
  return kstDateKey(new Date(new Date(`${date}T00:00:00+09:00`).getTime() - 86_400_000));
}

// API bodies are HTML-escaped and wrap hashtags/mentions in <band:*> tags.
export function decodeBandContent(content) {
  return String(content ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?band:[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

function bandNoFromUrl(url) {
  return new URL(url).pathname.match(/\/(?:band|page)\/(\d+)/)?.[1] ?? null;
}

// get_posts returns posts directly; get_posts_and_announcements wraps them.
export function postsFromFeedResponse(body) {
  const items = body?.result_data?.items;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => (item?.post && typeof item.post === 'object' ? item.post : item))
    .filter((post) => post && post.post_no !== undefined && Number.isFinite(post.created_at));
}

export function postFromPostPageResponse(body) {
  const results = body?.result_data?.batch_result;
  if (!Array.isArray(results)) return null;
  return results.map((result) => result?.result_data?.post)
    .find((post) => post && post.post_no !== undefined && Number.isFinite(post.created_at)) ?? null;
}

// The API reports photos on coresos.phinf.naver.net, which does not answer
// direct downloads; the web client serves the same files from pstatic.net.
function downloadableImageUrl(url) {
  const image = new URL(url.replace(/^http:/, 'https:'));
  if (image.hostname === 'coresos.phinf.naver.net') image.hostname = 'coresos-phinf.pstatic.net';
  image.search = '';
  return image.href;
}

export function noticeFromPost(source, post, targetDate, observedAt = new Date().toISOString()) {
  const text = decodeBandContent(post.content);
  const postedDate = kstDateKey(new Date(post.created_at));
  const priceDate = source.priceDateFromText ? priceDateFromText(text, postedDate) ?? postedDate : postedDate;
  if (priceDate !== targetDate) return null;
  // Offers are dated by postedAt, so an evening post for the next day is
  // stored at the start of the date printed in its title.
  const postedAt = priceDate === postedDate
    ? new Date(post.created_at).toISOString()
    : new Date(`${targetDate}T00:00:00+09:00`).toISOString();
  const imagePattern = source.imageTextPattern ? new RegExp(source.imageTextPattern) : IMAGE_PRICE_POST;
  // The feed lists a post's photos as an array. A post read at its own address
  // lists them as an object keyed by photo number.
  const photos = Object.values(post.attachment?.photo ?? {});
  const imageUrls = source.imageText && imagePattern.test(text)
    ? [...new Set(photos.map((photo) => photo.photo_url).filter(Boolean)
      .map(downloadableImageUrl))]
    : [];
  const sourcePostId = String(post.post_no);
  const contentHash = createHash('sha256').update([source.id, sourcePostId, text, ...imageUrls].join('\u0000')).digest('hex');
  return {
    sourcePostId,
    sourcePostUrl: post.web_url ?? new URL(`post/${sourcePostId}`, source.url.replace(/\/?post\/?$/, '/')).href,
    author: post.author?.name?.trim() || null,
    postedAt,
    observedAt,
    text,
    imageUrls,
    contentHash
  };
}

function isNetworkDisconnected(error) {
  return /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_CONNECTION_RESET/i.test(String(error?.message ?? error));
}

async function clearOfflineMode(context) {
  // A CDP-attached context can retain a previously emulated offline state.
  // Clearing it is harmless when the Mac itself has a working connection.
  await context.setOffline(false).catch(() => {});
}

async function gotoBand(page, url, label) {
  await clearOfflineMode(page.context());
  try {
    return await withDeadline(page.goto(url, { waitUntil: 'commit', timeout: 12_000 }), label);
  } catch (error) {
    if (!isNetworkDisconnected(error)) throw error;
    // Do one short recovery attempt so a transient offline CDP context does
    // not make every merchant fail immediately at the morning collection slot.
    await clearOfflineMode(page.context());
    await page.waitForTimeout(NETWORK_RECOVERY_WAIT_MS);
    return withDeadline(page.goto(url, { waitUntil: 'commit', timeout: 12_000 }), `${label} 재시도`);
  }
}

// A public BAND shows its posts to visitors who are not logged in. It is read
// with a temporary headless Chrome that has no profile and no BAND session, so
// collecting it needs neither the dedicated Chrome window nor a BAND login.
export async function openLoggedOutBand() {
  const browser = await withDeadline(chromium.launch({ executablePath: CHROME_BIN, headless: true }), '로그인 없는 Chrome 실행', 20_000);
  await browser.newContext({ locale: 'ko-KR' });
  return browser;
}

// Member-only BANDs are read through the dedicated Chrome, which stays logged in.
export async function connectBand() {
  try {
    return await withDeadline(chromium.connectOverCDP(CDP_ENDPOINT, { timeout: 7_000 }), '전용 Chrome CDP 연결', 10_000);
  } catch {
    throw new Error(`전용 Chrome에 연결할 수 없습니다. npm run chrome 실행 후 BAND 로그인 상태를 확인하세요 (${CDP_ENDPOINT}).`);
  }
}

export async function disconnectBand(browser) {
  // Closing a CDP-attached browser only detaches Playwright: the dedicated
  // Chrome window and its tabs stay open. Playwright stays usable, so the
  // dashboard can run another collection in the same server process.
  await browser?.close().catch(() => {});
}

async function readPostPage(page, source, postNo) {
  const postUrl = new URL(`post/${postNo}`, source.url.replace(/\/?post\/?$/, '/')).href;
  const loaded = page.waitForResponse((response) => POST_PAGE_API.test(response.url()), { timeout: POST_PAGE_TIMEOUT_MS }).catch(() => null);
  await gotoBand(page, postUrl, `${source.merchantName} 게시글 ${postNo} 이동`);
  const response = await loaded;
  // A deleted post redirects to the login page, which leaves no readable body.
  const body = await response?.json().catch(() => null);
  return postFromPostPageResponse(body);
}

// A logged-out visitor receives only the newest page of a BAND's feed (20
// posts), yet every post of a public BAND still opens at its own address. When
// the feed ends inside the requested dates, older posts are read there one at
// a time, walking post numbers downward until a post predates those dates.
async function readOlderPostPages(page, source, posts, oldestRelevantDate) {
  const feedPosts = [...posts.values()].filter((post) => !post.is_major_notice);
  if (!feedPosts.length) return;
  let postNo = Math.min(...feedPosts.map((post) => Number(post.post_no))) - 1;
  let oldestDate = kstDateKey(new Date(Math.min(...feedPosts.map((post) => post.created_at))));
  let missingInARow = 0;
  let readCount = 0;
  while (oldestDate >= oldestRelevantDate && postNo > 0
    && missingInARow < MAX_MISSING_POST_NUMBERS && posts.size < MAX_TARGET_ARTICLES) {
    const post = await readPostPage(page, source, postNo);
    if (post) {
      posts.set(String(post.post_no), post);
      oldestDate = kstDateKey(new Date(post.created_at));
      missingInARow = 0;
      readCount += 1;
    } else {
      missingInARow += 1;
    }
    postNo -= 1;
    await page.waitForTimeout(SCROLL_WAIT_MS);
  }
  if (readCount) console.log(`[${source.merchantName}] 피드 밖의 이전 게시글 ${readCount}개를 게시글 주소로 읽음 (${oldestDate}까지)`);
}

// Reads the feed once for every requested date. Each returned notice carries
// the targetDate it belongs to, so a week of dates costs one scroll per band.
export async function collectBand(source, connectedBrowser = null, targetDates = kstDateKey()) {
  const dates = [...new Set([targetDates].flat())].sort();
  let browser = connectedBrowser;
  if (!browser) {
    browser = await connectBand();
  }
  const context = browser.contexts()[0];
  if (!context) throw new Error('전용 Chrome에 브라우저 컨텍스트가 없습니다. npm run chrome으로 다시 시작하세요.');
  const page = await withDeadline(context.newPage(), `${source.merchantName} 수집 탭 생성`, 10_000);
  const bandNo = bandNoFromUrl(source.url);
  const posts = new Map();
  const pending = new Set();
  let responses = 0;
  let apiError = null;
  page.on('response', (response) => {
    const url = response.url();
    if (!FEED_API.test(url) || new URL(url).searchParams.get('band_no') !== bandNo) return;
    const task = response.json().then((body) => {
      responses += 1;
      if (body?.result_code !== 1) {
        apiError = `BAND 피드 응답 오류 (result_code ${body?.result_code})`;
        return;
      }
      for (const post of postsFromFeedResponse(body)) posts.set(String(post.post_no), post);
    }).catch((error) => { apiError = `BAND 피드 응답을 읽지 못함: ${error.message}`; })
      .finally(() => pending.delete(task));
    pending.add(task);
  });
  try {
    await gotoBand(page, source.url, `${source.merchantName} BAND 이동`);
    const firstPageDeadline = Date.now() + FIRST_PAGE_TIMEOUT_MS;
    while (!responses && Date.now() < firstPageDeadline) await page.waitForTimeout(250);
    await Promise.allSettled([...pending]);
    if (!responses) {
      const hint = source.public === true
        ? '로그인 없이도 게시글이 보이는 공개 BAND인지 확인하세요.'
        : 'BAND 로그인·가입 상태를 확인하세요.';
      throw new Error(apiError ?? `${source.merchantName} 게시글 API 응답이 없습니다. ${hint}`);
    }

    // Evening posts for the next day sit one calendar day before it.
    const oldestRelevantDate = source.priceDateFromText ? previousDate(dates[0]) : dates[0];
    const oldestPostDate = () => {
      // Pinned notices can be months old; only the regular feed marks progress.
      const dates = [...posts.values()].filter((post) => !post.is_major_notice)
        .map((post) => kstDateKey(new Date(post.created_at)));
      return dates.length ? dates.sort()[0] : null;
    };
    let stalledRounds = 0;
    for (let round = 0; round < MAX_DATE_SCAN_ROUNDS; round += 1) {
      const oldest = oldestPostDate();
      if (oldest && oldest < oldestRelevantDate) break;
      if (posts.size >= MAX_TARGET_ARTICLES || stalledRounds >= 3) break;
      const before = responses;
      await page.mouse.wheel(0, 1400).catch(() => {});
      await page.evaluate(() => {
        const scrollables = [document.scrollingElement, ...document.querySelectorAll('*')]
          .filter((element) => element && element.scrollHeight - element.clientHeight > 200)
          .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight));
        const target = scrollables[0];
        if (target) target.scrollTop = target.scrollHeight;
        window.scrollTo(0, document.body.scrollHeight);
      }).catch(() => {});
      await page.waitForTimeout(SCROLL_WAIT_MS);
      await Promise.allSettled([...pending]);
      stalledRounds = responses === before ? stalledRounds + 1 : 0;
    }
    if (apiError) throw new Error(apiError);
    if (source.public === true) await readOlderPostPages(page, source, posts, oldestRelevantDate);

    const observedAt = new Date().toISOString();
    return [...posts.values()]
      .sort((a, b) => b.created_at - a.created_at)
      .flatMap((post) => dates.flatMap((targetDate) => {
        const notice = noticeFromPost(source, post, targetDate, observedAt);
        return notice ? [{ ...notice, targetDate }] : [];
      }));
  } finally {
    await page.close().catch(() => {});
    if (!connectedBrowser) await disconnectBand(browser);
  }
}
