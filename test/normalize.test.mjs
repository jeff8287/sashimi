import test from 'node:test';
import assert from 'node:assert/strict';
import { kstDateKey, kstHour, parseCollectionHours } from '../src/config.mjs';
import { canonicalizeItemName, extractGrade, parseDeterministicNotice, parseKrwPerKg, redactAndClean } from '../src/normalize.mjs';
import { resolveMerchant } from '../src/collector.mjs';

test('날짜 선택은 UTC가 아니라 한국 시각을 기준으로 한다', () => {
  const lateUtc = new Date('2026-07-23T16:30:00.000Z');
  assert.equal(kstDateKey(lateUtc), '2026-07-24');
  assert.equal(kstHour(lateUtc), 1);
});

test('수집 스케줄은 중복을 제거하고 시간순으로 정렬한다', () => {
  assert.deepEqual(parseCollectionHours('11,6,6,8'), [6, 8, 11]);
  assert.throws(() => parseCollectionHours('25,-1,nope'), /수집 시간을 확인/);
  assert.throws(() => parseCollectionHours(''), /수집 시간을 확인/);
});

test('만원과 정수 원/kg을 같은 단위로 환산한다', () => {
  assert.equal(parseKrwPerKg('광어 kg 2.8만원'), 28_000);
  assert.equal(parseKrwPerKg('전복 kg 20000'), 20_000);
  assert.equal(parseKrwPerKg('대게 kg당 3.5만원'), 35_000);
  assert.equal(parseKrwPerKg('광어 38.000원 (2.2~2.8kg)'), 38_000);
  assert.equal(parseKrwPerKg('블루킹크랩 kg 100,000원'), 100_000);
  assert.equal(parseKrwPerKg('1절지 kg - 70000'), 70_000);
  assert.equal(parseKrwPerKg('자연산민어3.7~6k업다운ㅡ56000'), 56_000);
});

test('원산지 제목과 자연산·규격을 다음 품목에 적용한다', () => {
  const result = parseDeterministicNotice({
    merchantId: 'samyang', merchantName: '삼양물산', observedAt: '2026-07-24T00:00:00.000Z',
    text: `🇰🇷 국내산\n광어 (제주) kg 28000 (2.0~2.3)\n자연산 감성돔 kg 23000 (0.7~1.2)`
  });
  assert.equal(result.offers.length, 2);
  assert.equal(result.offers[0].origin, '국내산');
  assert.equal(result.offers[0].sizeMinKg, 2);
  assert.equal(result.offers[0].sizeMaxKg, 2.3);
  assert.equal(result.offers[1].cultivation, '자연산');
});

test('A급과 꼬물급을 품목명에서 분리한다', () => {
  const result = parseDeterministicNotice({
    merchantId: 'samyang', merchantName: '삼양물산', observedAt: '2026-07-24T00:00:00.000Z',
    text: `광어 A급 kg 28000\n광어 꼬물급 kg 18000`
  });
  assert.equal(result.offers[0].itemName, '광어');
  assert.equal(result.offers[0].grade, 'A급');
  assert.equal(result.offers[1].itemName, '광어');
  assert.equal(result.offers[1].grade, '꼬물급');
  assert.deepEqual(extractGrade('광어 (A급)'), { item: '광어', grade: 'A급' });
  assert.deepEqual(extractGrade('2. (러) 🅰️ 광어 1'), { item: '광어', grade: 'A급' });
});

test('동의어 품목은 합치고 1번·2번은 조건으로 보존한다', () => {
  assert.equal(canonicalizeItemName('백생합'), '백합');
  assert.equal(canonicalizeItemName('벤자리돔'), '벤자리');
  assert.equal(canonicalizeItemName('벤자리돔 1번'), '벤자리 1번');
  assert.equal(canonicalizeItemName('붉바리 2번'), '붉바리 2번');
  assert.equal(canonicalizeItemName('참돔'), '도미');
  assert.equal(canonicalizeItemName('무점메가리'), '무점매가리');
  assert.equal(canonicalizeItemName('무점매가리'), '무점매가리');
  assert.equal(canonicalizeItemName('대왕 자바리 반/반'), '대왕자바리');
  assert.equal(canonicalizeItemName('대왕자바리 반마리'), '대왕자바리');
  assert.equal(canonicalizeItemName('돌도다리'), '돌도다리');
  assert.equal(canonicalizeItemName('도다리'), '도다리');
  const result = parseDeterministicNotice({
    merchantId: 'test', merchantName: '테스트', observedAt: '2026-07-25T00:00:00.000Z',
    text: `백생합 kg 12000\n벤자리돔 1번 kg 22000\n붉바리 2번 kg 35000\n참돔 kg 16000\n무점메가리 kg 18000`
  });
  assert.deepEqual(result.offers.map((offer) => offer.itemName), ['백합', '벤자리 1번', '붉바리 2번', '도미', '무점매가리']);
});

test('포장과 손질 비용은 판매가로 뽑지 않는다', () => {
  const result = parseDeterministicNotice({
    merchantId: 'samyang', merchantName: '삼양물산', observedAt: '2026-07-24T00:00:00.000Z',
    text: `아이스박스 포장 3000원\n원물 손질 kg당 2,000원\n회뜨기 비용 kg 당 4,000원\n도미 kg 16000`
  });
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].itemName, '도미');
});

test('전화번호와 URL을 정제한다', () => {
  const clean = redactAndClean('문의 010-1234-5678 https://example.com 광어 kg 28000');
  assert.doesNotMatch(clean, /010-1234/);
  assert.doesNotMatch(clean, /example\.com/);
  assert.match(clean, /광어 kg 28000/);
});

test('믿음수산 공유방은 게시자 기준으로 삼양물산을 분류한다', () => {
  const shared = { id: 'band-mideum', merchantId: 'mideum', merchantName: '믿음수산' };
  assert.deepEqual(resolveMerchant(shared, { author: '삼양물산' }), { ...shared, merchantId: 'samyang', merchantName: 'OK삼양물산' });
  assert.deepEqual(resolveMerchant(shared, { author: '믿음수산 매니저' }), shared);
  assert.deepEqual(resolveMerchant(shared, { author: '멤버', text: '삼양물산 시세표' }), shared);
});
