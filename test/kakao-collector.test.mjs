import test from 'node:test';
import assert from 'node:assert/strict';
import { authorFromHeader, noticesFromBoard, postedAtFromHeader } from '../src/kakao-collector.mjs';

const kst = (value) => new Date(`${value}+09:00`).toISOString();
const observedAt = kst('2026-12-12T09:05:00');
const source = { id: 'kakao-chamjoeun' };

test('게시글 머리글의 경과 시간과 날짜에서 게시 시각을 얻는다', () => {
  assert.equal(postedAtFromHeader('35분 전 ・ t.lee', observedAt), kst('2026-12-12T08:30:00'));
  assert.equal(postedAtFromHeader('1시간 전 ・ t.lee', observedAt), kst('2026-12-12T08:05:00'));
  assert.equal(postedAtFromHeader('방금 ・ t.lee', observedAt), observedAt);
  assert.equal(postedAtFromHeader('12월 11일 오전 7:52 ・ t.lee', observedAt), kst('2026-12-11T07:52:00'));
  assert.equal(postedAtFromHeader('12월 6일 오후 12:05 ・ ☆참조은수산~~♡♡', observedAt), kst('2026-12-06T12:05:00'));
  assert.equal(postedAtFromHeader('12월 6일 오전 12:05 ・ t.lee', observedAt), kst('2026-12-06T00:05:00'));
  assert.equal(postedAtFromHeader('어제 ・ t.lee', observedAt), null);
});

test('해가 바뀐 뒤에 읽은 지난해 게시글은 지난해 날짜로 본다', () => {
  assert.equal(postedAtFromHeader('12월 31일 오전 7:50 ・ t.lee', kst('2027-01-02T09:00:00')), kst('2026-12-31T07:50:00'));
});

test('머리글에서 작성자를 얻는다', () => {
  assert.equal(authorFromHeader('6시간 전 ・ t.lee'), 't.lee');
  assert.equal(authorFromHeader('12월 6일 오전 6:46 ・ ☆참조은수산~~♡♡'), '☆참조은수산~~♡♡');
  assert.equal(authorFromHeader('6시간 전'), null);
});

test('목표 날짜에 올라온 게시글만 게시글로 만든다', () => {
  const posts = [
    { header: '1시간 전 ・ t.lee', text: '12월12토요일 시세표\n광어 (제주) 37.000원' },
    { header: '12월 11일 오전 7:52 ・ t.lee', text: '12월11일 참조은수산 시세표' },
    { header: '어제 ・ t.lee', text: '형식을 모르는 머리글' },
    { header: '12월 10일 오전 7:29 ・ t.lee', text: '   ' }
  ];
  const notices = noticesFromBoard(source, posts, ['2026-12-12'], observedAt);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].targetDate, '2026-12-12');
  assert.equal(notices[0].postedAt, kst('2026-12-12T08:05:00'));
  assert.equal(notices[0].author, 't.lee');
  assert.equal(notices[0].sourcePostId, 'board-2026-12-12-1');
  assert.equal(notices[0].sourcePostUrl, null);
  assert.deepEqual(noticesFromBoard(source, posts, ['2026-12-11', '2026-12-12'], observedAt).map((notice) => notice.targetDate), ['2026-12-11', '2026-12-12']);
});

test('같은 날 게시글 번호는 오래된 글부터 매겨, 새 글이 올라와도 바뀌지 않는다', () => {
  const morning = { header: '2시간 전 ・ t.lee', text: '아침 시세표' };
  const later = { header: '10분 전 ・ t.lee', text: '도다리 완판' };
  const before = noticesFromBoard(source, [morning], ['2026-12-12'], observedAt);
  const after = noticesFromBoard(source, [later, morning], ['2026-12-12'], observedAt);
  assert.equal(before[0].sourcePostId, 'board-2026-12-12-1');
  assert.deepEqual(after.map((notice) => [notice.text, notice.sourcePostId]), [['아침 시세표', 'board-2026-12-12-1'], ['도다리 완판', 'board-2026-12-12-2']]);
});
