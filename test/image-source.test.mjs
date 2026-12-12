import test from 'node:test';
import assert from 'node:assert/strict';
import { priceDateFromText } from '../src/band-collector.mjs';
import { withImageText } from '../src/collector.mjs';
import { transcriptText } from '../src/image-ocr.mjs';
import { readFile } from 'node:fs/promises';
import { publicSourceIds, sourceDirectory, withLocalSources } from '../src/config.mjs';

const header = '2026년 9월 23일 오후 11:15 게시글\n리더\n관리자 관리하는 사람\n14시간 전\n\n';

test('an evening price table belongs to the next date in its title', () => {
  assert.equal(priceDateFromText(`${header}2026 9/24 목요일 단가표입니다`, '2026-09-23'), '2026-09-24');
  assert.equal(priceDateFromText(`${header}9/23 수요일 단가표`, '2026-09-23'), '2026-09-23');
  assert.equal(priceDateFromText('2026년 12월 31일 오후 11:00 게시글\n\n1/1 단가표', '2026-12-31'), '2027-01-01');
});

test('title dates outside the posting day or the next day are ignored', () => {
  assert.equal(priceDateFromText(`${header}3/2 휴무 안내`, '2026-09-23'), null);
  assert.equal(priceDateFromText(`${header}우럭 0.7/0.8kg`, '2026-09-23'), null);
  assert.equal(priceDateFromText(`${header}단가표`, '2026-09-23'), null);
});

test('image transcripts are appended to the post text in image order', async () => {
  const transcript = transcriptText({ images: [
    { index: 2, title: null, lines: ['품목(패류) | 단위 | 단가'] },
    { index: 1, title: '서울수산 품목 단가표', lines: ['품목(활어) | 중량 | 단가(kg)', '우럭 | 0.7-0.8kg | 26,000 | 국산 | 입고'] }
  ] });
  assert.match(transcript, /^\[이미지 1\] 서울수산 품목 단가표\n품목\(활어\)/);
  assert.ok(transcript.indexOf('[이미지 2]') > transcript.indexOf('우럭'));

  const notice = await withImageText({ text: '9/24 단가표', imageUrls: ['https://example.test/a.jpg'] }, async () => transcript);
  assert.match(notice.text, /^9\/24 단가표\n\n\[이미지 단가표 판독\]\n\[이미지 1\]/);
  const plain = { text: '광어 kg 30,000원', imageUrls: [] };
  assert.equal(await withImageText(plain, async () => { throw new Error('must not run'); }), plain);
});

test('the tracked sources are the four open BANDs, and only they are published', async () => {
  const openBands = ['band-chamjoeun', 'band-yunho', 'band-seongjeon', 'band-julpo'];
  const trackedSources = JSON.parse(await readFile(new URL('../config/sources.json', import.meta.url), 'utf8'));
  assert.deepEqual(trackedSources.map((source) => source.id), openBands);
  // These hold with or without a config/sources.local.json on this machine.
  assert.deepEqual([...publicSourceIds()], openBands);
  assert.deepEqual(Object.keys(sourceDirectory({ publicOnly: true })), openBands);
});

test('a source from the local file stays local even when it is marked public', () => {
  const kakaoRoom = { id: 'kakao-example', platform: 'kakao', room: '방 이름', public: true };
  const sources = withLocalSources([{ id: 'band-open', public: true }], [kakaoRoom]);
  assert.deepEqual(sources.map((source) => [source.id, source.public]), [['band-open', true], ['kakao-example', false]]);
});

test('중국산 rows are not mistaken for 국산', async () => {
  const { normalizeCodexResult } = await import('../src/codex-parser.mjs');
  const line = '농어 | 2.5-3kg내외 | 29,000 | 중국산 | 입고';
  const { offers } = normalizeCodexResult({ offers: [{
    itemName: '농어', itemRaw: '농어', grade: null, origin: '중국산', cultivation: null, productForm: null,
    sizeMinKg: 2.5, sizeMaxKg: 3, priceKrwPerKg: 29000, availability: 'available', evidenceLine: line
  }], review: [] }, { text: line, merchantId: 'seoul', merchantName: '서울수산', observedAt: '2026-09-24T00:00:00.000Z' });
  assert.equal(offers[0].origin, '중국산');
});
