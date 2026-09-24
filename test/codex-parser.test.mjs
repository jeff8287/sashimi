import test from 'node:test';
import assert from 'node:assert/strict';
import { BATCH_OUTPUT_SCHEMA, BATCH_PROMPT, normalizeCodexResult, PROMPT } from '../src/codex-parser.mjs';

test('GPT 프롬프트에 동의어와 번호 조건 규칙이 포함된다', () => {
  assert.match(PROMPT, /백생합.*백합/);
  assert.match(PROMPT, /벤자리.*벤자리돔/);
  assert.match(PROMPT, /붉바리.*1번.*2번/);
  assert.match(PROMPT, /참돔.*도미/);
  assert.match(PROMPT, /대왕 자바리.*대왕자바리/);
  assert.match(PROMPT, /돌도다리.*도다리.*different species/);
  assert.match(PROMPT, /모둠회.*not a single comparable seafood species/);
  assert.match(PROMPT, /반\/반.*productForm='반마리\/반반'/);
  assert.match(PROMPT, /displayOffer/);
  assert.match(PROMPT, /weightKg.*totalPriceKrw/);
});

test('대왕자바리의 반반은 판매 형태로 분리하고 돌도다리는 도다리와 구분한다', () => {
  const text = `🅰 대왕 자바리 kg 3.2만원 (3.0kg)(반/반)\n돌도다리 kg 25000\n도다리 kg 20000`;
  const result = normalizeCodexResult({
    offers: [
      { itemName: '대왕 자바리 반/반', itemRaw: '대왕 자바리 (반/반)', grade: 'A급', origin: '중국산', cultivation: null, productForm: '반마리/반반', sizeMinKg: 3, sizeMaxKg: null, priceKrwPerKg: 32000, availability: 'available', evidenceLine: '🅰 대왕 자바리 kg 3.2만원 (3.0kg)(반/반)' },
      { itemName: '돌도다리', itemRaw: '돌도다리', grade: null, origin: '국내산', cultivation: null, productForm: null, sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 25000, availability: 'available', evidenceLine: '돌도다리 kg 25000' },
      { itemName: '도다리', itemRaw: '도다리', grade: null, origin: '국내산', cultivation: null, productForm: null, sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 20000, availability: 'available', evidenceLine: '도다리 kg 20000' }
    ],
    review: []
  }, {
    text,
    merchantId: 'test',
    merchantName: '테스트',
    postedAt: '2026-07-28T00:00:00.000Z',
    observedAt: '2026-07-28T00:00:00.000Z'
  });
  assert.deepEqual(result.offers.map((offer) => offer.itemName), ['대왕자바리', '돌도다리', '도다리']);
  assert.equal(result.offers[0].productForm, '반마리/반반');
});

test('전체 배치는 batchId로 게시글별 결과를 구분한다', () => {
  assert.deepEqual(BATCH_OUTPUT_SCHEMA.properties.posts.items.required, ['batchId', 'offers', 'review']);
  assert.match(BATCH_PROMPT, /batchId/);
  assert.match(BATCH_PROMPT, /multiple merchants/);
});

test('GPT 결과는 등급·원산지를 분리하고 손질비를 제외한다', () => {
  const text = `***국내산***
SSS 자연산 활민어 38.000원 (2.2~2.8kg↕️)🚫🚫
🦐국산 활새우 kg 43,000원 (40마리 내외)
오로시(필렛) kg당 2,000원`;
  const result = normalizeCodexResult({
    offers: [
      {
        itemName: 'SSS 자연산 활민어', itemRaw: 'SSS 자연산 활민어', grade: 'SSS', origin: '국내산',
        cultivation: '자연산', productForm: '원물', sizeMinKg: 2.2, sizeMaxKg: 2.8,
        priceKrwPerKg: 38000, availability: 'sold_out',
        evidenceLine: 'SSS 자연산 활민어 38.000원 (2.2~2.8kg↕️)🚫🚫'
      },
      {
        itemName: '국산 활새우', itemRaw: '국산 활새우', grade: null, origin: '일본산',
        cultivation: null, productForm: '원물', sizeMinKg: null, sizeMaxKg: null,
        priceKrwPerKg: 43000, availability: 'available',
        evidenceLine: '🦐국산 활새우 kg 43,000원 (40마리 내외)'
      },
      {
        itemName: '오로시', itemRaw: '오로시', grade: null, origin: null,
        cultivation: null, productForm: '필렛', sizeMinKg: null, sizeMaxKg: null,
        priceKrwPerKg: 2000, availability: 'available',
        evidenceLine: '오로시(필렛) kg당 2,000원'
      }
    ],
    review: []
  }, {
    text,
    merchantId: 'chamjoeun',
    merchantName: '참조은수산',
    postedAt: '2026-07-24T00:00:00.000Z',
    observedAt: '2026-07-24T00:00:00.000Z'
  });

  assert.equal(result.offers.length, 2);
  assert.equal(result.offers[0].itemName, '활민어');
  assert.equal(result.offers[0].grade, 'SSS');
  assert.equal(result.offers[0].availability, 'sold_out');
  assert.equal(result.offers[1].origin, '국내산');
  assert.equal(result.review.length, 1);
  assert.match(result.review[0].reason, /검증/);
});

test('GPT 동의어는 canonical 품목으로 정리하고 번호는 조건으로 남긴다', () => {
  const text = `백생합 kg 12000\n벤자리돔 1번 kg 22000\n붉바리 2번 kg 35000\n참돔 kg 16000`;
  const result = normalizeCodexResult({
    offers: [
      { itemName: '백생합', itemRaw: '백생합', grade: null, origin: null, cultivation: null, productForm: '원물', sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 12000, availability: 'available', evidenceLine: '백생합 kg 12000' },
      { itemName: '벤자리돔 1번', itemRaw: '벤자리돔 1번', grade: null, origin: null, cultivation: null, productForm: '원물', sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 22000, availability: 'available', evidenceLine: '벤자리돔 1번 kg 22000' },
      { itemName: '붉바리 2번', itemRaw: '붉바리 2번', grade: null, origin: null, cultivation: null, productForm: '원물', sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 35000, availability: 'available', evidenceLine: '붉바리 2번 kg 35000' },
      { itemName: '참돔', itemRaw: '참돔', grade: null, origin: null, cultivation: null, productForm: '원물', sizeMinKg: null, sizeMaxKg: null, priceKrwPerKg: 16000, availability: 'available', evidenceLine: '참돔 kg 16000' }
    ],
    review: []
  }, {
    text,
    merchantId: 'test',
    merchantName: '테스트',
    postedAt: '2026-07-25T00:00:00.000Z',
    observedAt: '2026-07-25T00:00:00.000Z'
  });
  assert.deepEqual(result.offers.map((offer) => offer.itemName), ['백합', '벤자리 1번', '붉바리 2번', '도미']);
});
