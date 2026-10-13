import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/codex-parser.mjs';
import { recentDates } from '../src/collector.mjs';

test('최근 N일은 끝 날짜까지 오래된 순으로 만든다', () => {
  assert.deepEqual(recentDates('2026-10-14', 7), [
    '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14'
  ]);
  assert.deepEqual(recentDates('2026-03-01', 2), ['2026-02-28', '2026-03-01']);
  assert.throws(() => recentDates('2026-02-30', 2), /수집 날짜가 올바르지 않습니다/);
});

test('Codex 호출은 동시에 최대 4개까지만 실행한다', async () => {
  // Each child prints its start and end time; at no instant may more than 4 overlap.
  const script = 'const s=Date.now();setTimeout(()=>{console.log(s+" "+Date.now())},150)';
  const results = await Promise.all(Array.from({ length: 9 }, () => run(process.execPath, ['-e', script], null, process.cwd())));
  const spans = results.map((result) => result.stdout.trim().split(' ').map(Number));
  const peak = Math.max(...spans.map(([start]) => spans.filter(([s, e]) => s <= start && start < e).length));
  assert.ok(peak <= 4, `동시 실행 ${peak}개`);
  assert.ok(peak >= 2, '여러 호출이 병렬로 실행되어야 함');
});
