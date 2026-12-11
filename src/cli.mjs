import { access, chmod, mkdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { CHROME_BIN, CHROME_PROFILE_DIR, CDP_PORT, COLLECTION_HOURS, DATA_DIR, ROOT, kstDateKey, kstHour, nowIso } from './config.mjs';
import { collectAll, recentDates } from './collector.mjs';
import { evaluateParserModels } from './parser-evaluator.mjs';
import { archiveLegacyOffers, archiveOpenReviewsBefore, db, lastFinishedRun } from './db.mjs';
import { exportStaticSite, publicSourcesCollected, publishCollectionResult, publishStaticSite } from './exporter.mjs';
import { serve } from './server.mjs';

const command = process.argv[2] ?? 'serve';
const valueAfter = (flag) => {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
};

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function resolvedExecutable(name, fallback = name) {
  const result = spawnSync('which', [name], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : fallback;
}

async function openChrome() {
  await mkdir(CHROME_PROFILE_DIR, { recursive: true, mode: 0o700 });
  await chmod(CHROME_PROFILE_DIR, 0o700);
  await access(CHROME_BIN, constants.X_OK).catch(() => {
    throw new Error(`Google Chrome 실행 파일을 찾지 못했습니다: ${CHROME_BIN}`);
  });
  const child = spawn(CHROME_BIN, [
    `--user-data-dir=${CHROME_PROFILE_DIR}`,
    `--remote-debugging-address=127.0.0.1`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--new-window',
    'https://www.band.us/'
  ], { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
  console.log('전용 Chrome을 열었습니다. 이 새 창에서 BAND에 로그인한 뒤 다시 수집하세요.');
}

async function doctor() {
  const checks = [];
  checks.push({ name: '데이터베이스', ok: Boolean(db()) });
  checks.push({ name: 'Codex CLI', ok: spawnSync(process.env.SASHIMI_CODEX_BIN ?? 'codex', ['--version'], { encoding: 'utf8' }).status === 0 });
  checks.push({ name: 'Google Chrome', ok: await access(CHROME_BIN, constants.X_OK).then(() => true, () => false) });
  // Public BANDs are read logged out. Only member-only BANDs need the dedicated
  // Chrome, so a closed window is reported without failing the check.
  const dedicatedChromeOpen = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`).then((result) => result.ok, () => false);
  checks.push({
    name: '전용 Chrome CDP (멤버 전용 BAND)',
    ok: dedicatedChromeOpen,
    required: false,
    action: dedicatedChromeOpen ? '' : 'npm run chrome 실행 후 BAND 로그인'
  });
  console.table(checks);
  if (checks.some((check) => !check.ok && check.required !== false)) process.exitCode = 1;
}

async function installAgent() {
  const launchDir = join(homedir(), 'Library', 'LaunchAgents');
  const plistPath = join(launchDir, 'local.sashimi-prices.collect.plist');
  const node = process.execPath;
  const slots = COLLECTION_HOURS.map((hour) => `
    <dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>0</integer></dict>`).join('');
  const launchEnvironment = new Map([
    ['PATH', [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(':')],
    ['SASHIMI_CODEX_BIN', process.env.SASHIMI_CODEX_BIN ?? resolvedExecutable('codex')],
    ['SASHIMI_GIT_BIN', process.env.SASHIMI_GIT_BIN ?? resolvedExecutable('git')]
  ]);
  for (const name of [
    'SASHIMI_DATA_DIR', 'SASHIMI_CDP_PORT', 'SASHIMI_CHROME_BIN', 'SASHIMI_COLLECTION_HOURS',
    'SASHIMI_CODEX_BIN', 'SASHIMI_CODEX_ENABLED', 'SASHIMI_DETERMINISTIC_FALLBACK',
    'SASHIMI_CODEX_TIMEOUT_MS', 'SASHIMI_PUBLISH_ON_SUCCESS', 'SASHIMI_PAGES_REPO_DIR',
    'SASHIMI_PAGES_BRANCH', 'SASHIMI_PUBLISH_MESSAGE', 'SASHIMI_EXPORT_DAYS', 'SASHIMI_CODEX_CONCURRENCY'
  ]) {
    if (process.env[name] !== undefined) launchEnvironment.set(name, process.env[name]);
  }
  const inheritedEnvironment = [...launchEnvironment.entries()]
    .map(([name, value]) => `<key>${name}</key><string>${xmlEscape(value)}</string>`)
    .join('');
  const environmentBlock = inheritedEnvironment
    ? `<key>EnvironmentVariables</key><dict>${inheritedEnvironment}</dict>`
    : '';
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>local.sashimi-prices.collect</string>
  <key>ProgramArguments</key><array><string>${node}</string><string>${join(ROOT, 'src', 'cli.mjs')}</string><string>tick</string></array>
  <key>StartCalendarInterval</key><array>${slots}</array>
  <key>StartInterval</key><integer>300</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  ${environmentBlock}
  <key>StandardOutPath</key><string>${join(DATA_DIR, 'logs', 'collector.log')}</string>
  <key>StandardErrorPath</key><string>${join(DATA_DIR, 'logs', 'collector.error.log')}</string>
</dict></plist>`;
  await mkdir(launchDir, { recursive: true });
  await mkdir(join(DATA_DIR, 'logs'), { recursive: true, mode: 0o700 });
  await writeFile(plistPath, plist, { mode: 0o600 });
  const domain = `gui/${process.getuid()}`;
  // Reinstalling should update the schedule instead of leaving an older job loaded.
  spawnSync('launchctl', ['bootout', domain, plistPath], { encoding: 'utf8' });
  const result = spawnSync('launchctl', ['bootstrap', domain, plistPath], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || 'launchd 작업을 등록하지 못했습니다.');
  console.log(`launchd 작업을 설치하고 활성화했습니다: ${plistPath}`);
  console.log('5분마다 누락된 오늘의 슬롯만 보충 확인하므로, 절전에서 깨어난 뒤에도 한 번 수집합니다.');
}

async function installServer() {
  const launchDir = join(homedir(), 'Library', 'LaunchAgents');
  const plistPath = join(launchDir, 'local.sashimi-prices.server.plist');
  const node = process.execPath;
  const inheritedEnvironment = [
    'SASHIMI_DATA_DIR', 'SASHIMI_PORT', 'SASHIMI_PUBLIC_READ_ONLY',
    'SASHIMI_EXPOSE_RAW_NOTICES', 'SASHIMI_ADMIN_TOKEN'
  ].filter((name) => process.env[name] !== undefined)
    .map((name) => `<key>${name}</key><string>${xmlEscape(process.env[name])}</string>`)
    .join('');
  const environmentBlock = inheritedEnvironment
    ? `<key>EnvironmentVariables</key><dict>${inheritedEnvironment}</dict>`
    : '';
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>local.sashimi-prices.server</string>
  <key>ProgramArguments</key><array><string>${xmlEscape(node)}</string><string>${xmlEscape(join(ROOT, 'src', 'cli.mjs'))}</string><string>serve</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  ${environmentBlock}
  <key>StandardOutPath</key><string>${xmlEscape(join(DATA_DIR, 'logs', 'server.log'))}</string>
  <key>StandardErrorPath</key><string>${xmlEscape(join(DATA_DIR, 'logs', 'server.error.log'))}</string>
</dict></plist>`;
  await mkdir(launchDir, { recursive: true });
  await mkdir(join(DATA_DIR, 'logs'), { recursive: true, mode: 0o700 });
  await writeFile(plistPath, plist, { mode: 0o600 });
  const domain = `gui/${process.getuid()}`;
  spawnSync('launchctl', ['bootout', domain, plistPath], { encoding: 'utf8' });
  const result = spawnSync('launchctl', ['bootstrap', domain, plistPath], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || '조회 서버 launchd 작업을 등록하지 못했습니다.');
  console.log(`조회 서버 launchd 작업을 설치하고 활성화했습니다: ${plistPath}`);
}

async function tick() {
  const hour = kstHour();
  const dueHour = [...COLLECTION_HOURS].reverse().find((slot) => slot <= hour);
  if (dueHour === undefined) {
    console.log('아직 첫 수집 시간 전입니다.');
    return;
  }
  const previous = lastFinishedRun();
  const previousInSlot = previous
    && kstDateKey(new Date(previous.started_at)) === kstDateKey()
    && kstHour(new Date(previous.started_at)) >= dueHour;
  // Only public sources are published, so the slot is covered once all of them
  // were collected. A private source that failed is read again at the next slot.
  const alreadyCovered = previousInSlot && await publicSourcesCollected(kstDateKey());
  if (alreadyCovered) {
    const publication = await publishCollectionResult({ targetDate: kstDateKey() });
    if (publication.status === 'published') console.log(`GitHub Pages 발행 확인 완료 (${publication.latestDate})`);
    if (publication.status === 'failed') {
      console.error(`GitHub Pages 발행 실패: ${publication.error}`);
      process.exitCode = 1;
    }
    console.log(`${dueHour}시 슬롯은 이미 수집했습니다.`);
    return;
  }
  const retryDelayMs = 30 * 60 * 1000;
  const previousFinishedAt = previous?.finished_at ? new Date(previous.finished_at).getTime() : 0;
  if (previousInSlot && previous.status !== 'ok' && Date.now() - previousFinishedAt < retryDelayMs) {
    console.log(`${dueHour}시 수집이 완전하지 않아 30분 뒤 다시 시도합니다.`);
    return;
  }
  const result = await collectAll(`scheduled-${String(dueHour).padStart(2, '0')}`);
  const publication = await publishCollectionResult(result);
  console.log(JSON.stringify({ ...result, publication }, null, 2));
  if (publication.status === 'failed') process.exitCode = 1;
  if (result.status === 'failed') process.exitCode = 1;
}

if (command === 'serve') serve({ port: Number(valueAfter('--port') ?? undefined) || undefined });
else if (command === 'collect') {
  // --days 7 collects the 7 dates ending at --date (default: today, KST).
  const days = Number(valueAfter('--days') ?? 1);
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new Error('--days는 1~7 사이 정수여야 합니다 (원문 보관 기간 7일).');
  const dates = days === 1 ? valueAfter('--date') : recentDates(valueAfter('--date') ?? kstDateKey(), days);
  const result = await collectAll(valueAfter('--reason') ?? 'manual', dates);
  const publication = await publishCollectionResult(result);
  console.log(JSON.stringify({ ...result, publication }, null, 2));
  if (publication.status === 'failed') process.exitCode = 1;
  if (result.status === 'failed') process.exitCode = 1;
} else if (command === 'rebuild') {
  const cutoff = nowIso();
  console.log('GPT 기준으로 다시 수집합니다. 기존 가격은 수집 성공 후 보관 처리합니다.');
  const result = await collectAll('rebuild', valueAfter('--date'));
  if (result.status === 'ok') {
    const archived = archiveLegacyOffers();
    const archivedReviews = archiveOpenReviewsBefore(cutoff);
    console.log(`이전 가격 추출 ${archived}건과 검토 항목 ${archivedReviews}건을 보관 처리했습니다.`);
  }
  const publication = await publishCollectionResult(result);
  console.log(JSON.stringify({ ...result, publication }, null, 2));
  if (publication.status === 'failed') process.exitCode = 1;
  if (result.status === 'failed') process.exitCode = 1;
} else if (command === 'export') {
  const result = await exportStaticSite({ outputDir: valueAfter('--out'), targetDate: valueAfter('--date') });
  console.log(JSON.stringify(result, null, 2));
} else if (command === 'publish') {
  const result = await publishStaticSite({ pagesRepoDir: valueAfter('--repo'), targetDate: valueAfter('--date') });
  console.log(JSON.stringify(result, null, 2));
} else if (command === 'chrome') await openChrome();
else if (command === 'doctor') await doctor();
else if (command === 'evaluate-parser') {
  const targetDate = valueAfter('--date') ?? kstDateKey();
  const result = await evaluateParserModels(targetDate);
  console.log(JSON.stringify(result, null, 2));
}
else if (command === 'install-agent') await installAgent();
else if (command === 'install-server') await installServer();
else if (command === 'tick') await tick();
else {
  console.error('사용법: sashimi <serve|collect|rebuild|export|publish|chrome|doctor|evaluate-parser|install-agent|install-server|tick>');
  process.exitCode = 1;
}

// A CDP transport or keep-alive socket can outlive a one-shot command and keep
// the process (and the launchd job) alive after its result was printed. The
// unref'd timer never delays a clean exit; it only ends a lingering one.
if (!['serve', 'chrome'].includes(command)) setTimeout(() => process.exit(), 3_000).unref();
