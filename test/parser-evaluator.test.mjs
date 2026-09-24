import test from 'node:test';
import assert from 'node:assert/strict';
import { compareExtractionResults } from '../src/parser-evaluator.mjs';

function result(offers, review = []) {
  return { offers, review };
}

function offer({ itemName, priceKrwPerKg, grade = null }) {
  return {
    itemName,
    grade,
    origin: '국내산',
    cultivation: null,
    productForm: '원물',
    sizeMinKg: null,
    sizeMaxKg: null,
    priceKrwPerKg,
    availability: 'available'
  };
}

test('그림자 비교는 같은 게시글의 동일 행과 모델별 차이를 분리한다', () => {
  const terra = new Map([['notice:10', result([offer({ itemName: '도미', priceKrwPerKg: 18000 }), offer({ itemName: '광어', priceKrwPerKg: 22000 })])]]);
  const luna = new Map([['notice:10', result(
    [offer({ itemName: '도미', priceKrwPerKg: 18000 })],
    [{ reason: '모호', evidenceLine: '광어 가격 확인 필요' }]
  )]]);
  const comparison = compareExtractionResults(terra, luna);
  assert.equal(comparison.strictMatches, 1);
  assert.equal(comparison.coreMatches, 1);
  assert.deepEqual(comparison.terraOnly.map((item) => item.item), ['광어']);
  assert.equal(comparison.lunaOnly.length, 0);
  assert.equal(comparison.terra.offers, 2);
  assert.equal(comparison.luna.review, 1);
});
