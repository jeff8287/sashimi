import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ROOT, kstDateKey } from './config.mjs';
import { contentHash } from './normalize.mjs';

const run = promisify(execFile);

// KakaoTalk offers no way to read an open chat room from outside, so the
// room's board posts are read off the Mac app's own window through the macOS
// Accessibility API. native/kakao-board.swift does the reading and prints what
// it found as JSON.
const HELPER_SOURCE = join(ROOT, 'native', 'kakao-board.swift');
const HELPER_BINARY = join(ROOT, 'native', 'KakaoAX');
// The helper waits up to 30 seconds for the keyboard to be quiet before it
// brings KakaoTalk to the front.
const HELPER_TIMEOUT_MS = Number(process.env.SASHIMI_KAKAO_TIMEOUT_MS ?? 90_000);

// The helper is compiled on first use and again whenever its source changes.
async function builtHelper() {
  const source = await stat(HELPER_SOURCE);
  const binary = await stat(HELPER_BINARY).catch(() => null);
  if (binary && binary.mtimeMs >= source.mtimeMs) return HELPER_BINARY;
  await run('swiftc', ['-O', HELPER_SOURCE, '-o', HELPER_BINARY], { timeout: 300_000 }).catch((error) => {
    throw new Error(`카카오톡 읽기 도우미를 빌드하지 못했습니다: ${String(error.stderr || error.message).trim().slice(0, 400)}`);
  });
  return HELPER_BINARY;
}

// Runs one helper command and returns the JSON it printed. A failure carries
// the helper's own message, for example that KakaoTalk is logged out.
export async function runKakaoHelper(args) {
  const helper = await builtHelper();
  try {
    const { stdout } = await run(helper, args, { timeout: HELPER_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (error) {
    throw new Error(String(error.stderr || error.message).trim().slice(0, 400));
  }
}

// A board post is headed "6시간 전 ・ t.lee" on its first day and
// "12월 11일 오전 7:52 ・ t.lee" afterwards. The first form is exact only to
// the hour or minute it is rounded to.
export function postedAtFromHeader(header, observedAt) {
  const observed = new Date(observedAt).getTime();
  const time = String(header).split('・')[0].trim();
  if (time === '방금') return new Date(observed).toISOString();
  const age = time.match(/^(\d+)\s*(분|시간)\s*전$/);
  if (age) return new Date(observed - Number(age[1]) * (age[2] === '분' ? 60_000 : 3_600_000)).toISOString();
  const dated = time.match(/^(\d{1,2})월\s*(\d{1,2})일\s*(오전|오후)\s*(\d{1,2}):(\d{2})$/);
  if (!dated) return null;
  const [month, day, minute] = [dated[1], dated[2], dated[5]].map((part) => part.padStart(2, '0'));
  const hour = String(Number(dated[4]) % 12 + (dated[3] === '오후' ? 12 : 0)).padStart(2, '0');
  // The header leaves out the year: it is the latest year that puts the post in the past.
  const observedYear = Number(kstDateKey(new Date(observed)).slice(0, 4));
  const posted = [observedYear, observedYear - 1]
    .map((year) => new Date(`${year}-${month}-${day}T${hour}:${minute}:00+09:00`).getTime())
    .find((value) => value <= observed);
  return posted === undefined ? null : new Date(posted).toISOString();
}

export function authorFromHeader(header) {
  return String(header).split('・').slice(1).join('・').trim() || null;
}

// Turns the posts the helper read into notices for the requested dates. A
// post belongs to the day it was posted, as a BAND post does. Posts with a
// header in an unknown form are skipped.
export function noticesFromBoard(source, posts, targetDates, observedAt = new Date().toISOString()) {
  const dated = posts
    .map((post) => ({ ...post, postedAt: postedAtFromHeader(post.header, observedAt) }))
    .filter((post) => post.postedAt && String(post.text ?? '').trim())
    .map((post) => ({ ...post, date: kstDateKey(new Date(post.postedAt)) }))
    .sort((a, b) => a.postedAt.localeCompare(b.postedAt));
  const postsPerDate = new Map();
  return dated.flatMap((post) => {
    // KakaoTalk exposes no post number. A post is numbered by its place among
    // the posts of its day, oldest first, which stays the same as newer posts arrive.
    const dayIndex = (postsPerDate.get(post.date) ?? 0) + 1;
    postsPerDate.set(post.date, dayIndex);
    if (!targetDates.includes(post.date)) return [];
    const sourcePostId = `board-${post.date}-${dayIndex}`;
    const text = post.text.trim();
    return [{
      targetDate: post.date,
      sourcePostId,
      sourcePostUrl: null,
      author: authorFromHeader(post.header),
      postedAt: post.postedAt,
      observedAt,
      text,
      imageUrls: [],
      contentHash: contentHash(source.id, sourcePostId, text)
    }];
  });
}

export async function collectKakao(source, targetDates) {
  if (process.platform !== 'darwin') throw new Error('카카오톡 게시글은 macOS에서만 읽을 수 있습니다.');
  const board = await runKakaoHelper(['board', source.room]);
  return noticesFromBoard(source, board.posts ?? [], [targetDates].flat());
}
