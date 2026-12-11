import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT, RETENTION_DAYS, kstDateKey, loadSources, sourceDirectory } from './config.mjs';
import { dashboardData } from './db.mjs';

const WEB_FILES = ['index.html', 'app.js', 'style.css'];
const PUBLISH_PATHS = [...WEB_FILES, 'assets', 'data', 'runtime.json', '.nojekyll', '.sashimi-pages'];

function dateObject(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`날짜가 올바르지 않습니다: ${date}`);
  const value = new Date(`${date}T00:00:00+09:00`);
  if (Number.isNaN(value.getTime()) || kstDateKey(value) !== date) throw new Error(`날짜가 올바르지 않습니다: ${date}`);
  return value;
}

function dateOffset(date, days) {
  const value = dateObject(date);
  value.setUTCDate(value.getUTCDate() - days);
  return kstDateKey(value);
}

function run(command, args, cwd) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`${command} ${args.join(' ')} 실패 (${code}): ${stderr.trim() || stdout.trim()}`));
      resolveRun({ stdout, stderr });
    });
  });
}

async function copyWeb(outputDir) {
  await mkdir(outputDir, { recursive: true });
  // Assets are generated from web/ on every export. Clear this directory first
  // so a removed sprite cannot survive in dist and later be republished.
  await rm(join(outputDir, 'assets'), { recursive: true, force: true });
  for (const file of WEB_FILES) await cp(join(ROOT, 'web', file), join(outputDir, file), { force: true });
  await cp(join(ROOT, 'web', 'assets'), join(outputDir, 'assets'), { recursive: true, force: true });
  // A storefront sign shows its merchant's name, so only public sources keep theirs.
  const publicIds = Object.keys(sourceDirectory({ publicOnly: true }));
  const stallDir = join(outputDir, 'assets', 'stalls');
  for (const name of await readdir(stallDir)) {
    const belongsToPublicSource = publicIds.some((id) => name.startsWith(`${id}-sign-`));
    if (!belongsToPublicSource) await unlink(join(stallDir, name));
  }
  await writeFile(join(outputDir, '.nojekyll'), '');
}

async function clearExportData(dataDir) {
  await mkdir(dataDir, { recursive: true });
  for (const name of await readdir(dataDir)) {
    if (!/^(?:\d{4}-\d{2}-\d{2}|latest|index)\.json$/.test(name)) continue;
    const target = join(dataDir, name);
    if ((await stat(target)).isFile()) await unlink(target);
  }
}

export async function exportStaticSite({ outputDir = process.env.SASHIMI_EXPORT_DIR ?? join(ROOT, 'dist'), targetDate = kstDateKey(), days = Number(process.env.SASHIMI_EXPORT_DAYS ?? RETENTION_DAYS) } = {}) {
  const targetDateKey = targetDate ?? kstDateKey();
  dateObject(targetDateKey);
  const dayCount = Number.isInteger(days) && days > 0 && days <= 31 ? days : RETENTION_DAYS;
  const destination = resolve(outputDir);
  await copyWeb(destination);
  const dataDir = join(destination, 'data');
  await clearExportData(dataDir);

  const dates = [];
  const dateSummaries = [];
  let generatedAt = new Date(`${targetDateKey}T00:00:00+09:00`).toISOString();
  for (let offset = 0; offset < dayCount; offset += 1) {
    const date = dateOffset(targetDateKey, offset);
    const dashboard = dashboardData(date, { publicOnly: true });
    if (offset === 0) generatedAt = dashboard.latestRun?.finished_at ?? generatedAt;
    await writeFile(join(dataDir, `${date}.json`), JSON.stringify({ date, generatedAt, ...dashboard }));
    dates.push(date);
    const references = dashboard.offers.filter((offer) => offer.availability === 'needs_review').length;
    dateSummaries.push({
      date,
      confirmed: dashboard.offers.length - references,
      references,
      total: dashboard.offers.length,
      runStatus: dashboard.latestRun?.status ?? null
    });
  }
  const availableDates = dateSummaries.filter((item) => item.total > 0).map((item) => item.date);
  const latestDate = availableDates[0] ?? targetDateKey;
  const latest = JSON.parse(await readFile(join(dataDir, `${latestDate}.json`), 'utf8'));
  await writeFile(join(dataDir, 'latest.json'), JSON.stringify(latest));
  await writeFile(join(dataDir, 'index.json'), JSON.stringify({ latestDate, dates, availableDates, dateSummaries, generatedAt }));
  await writeFile(join(destination, 'runtime.json'), JSON.stringify({
    static: true,
    readOnly: true,
    exposeRawNotices: false,
    sources: sourceDirectory({ publicOnly: true }),
    latestDate,
    dates,
    availableDates,
    dateSummaries
  }));
  return { outputDir: destination, latestDate, dates, availableDates, generatedAt, offers: latest.offers.length };
}

async function copyPublishOutput(sourceDir, pagesRepoDir) {
  // These directories are entirely generated. Mirroring them avoids stale
  // public image files and old daily data after an asset is removed locally.
  await rm(join(pagesRepoDir, 'assets'), { recursive: true, force: true });
  await rm(join(pagesRepoDir, 'data'), { recursive: true, force: true });
  for (const file of WEB_FILES) await cp(join(sourceDir, file), join(pagesRepoDir, file), { force: true });
  await cp(join(sourceDir, 'assets'), join(pagesRepoDir, 'assets'), { recursive: true, force: true });
  await cp(join(sourceDir, 'data'), join(pagesRepoDir, 'data'), { recursive: true, force: true });
  await cp(join(sourceDir, 'runtime.json'), join(pagesRepoDir, 'runtime.json'), { force: true });
  await cp(join(sourceDir, '.nojekyll'), join(pagesRepoDir, '.nojekyll'), { force: true });
  await writeFile(join(pagesRepoDir, '.sashimi-pages'), 'Generated by sashimi-prices. Do not edit generated files manually.\n');
}

function gitBinary() {
  return process.env.SASHIMI_GIT_BIN ?? 'git';
}

export async function publishStaticSite({ pagesRepoDir = process.env.SASHIMI_PAGES_REPO_DIR, targetDate = kstDateKey(), branch = process.env.SASHIMI_PAGES_BRANCH ?? 'main', message = process.env.SASHIMI_PUBLISH_MESSAGE ?? 'Publish latest seafood prices' } = {}) {
  if (!pagesRepoDir) throw new Error('GitHub Pages 저장소 경로가 없습니다. SASHIMI_PAGES_REPO_DIR를 설정하세요.');
  const destination = resolve(pagesRepoDir);
  if (!(await stat(destination).catch(() => null)) || !(await stat(join(destination, '.git')).catch(() => null))) {
    throw new Error(`GitHub Pages 저장소가 아닙니다: ${destination}`);
  }
  const temporaryDir = await mkdtemp(join(tmpdir(), 'sashimi-pages-'));
  try {
    const exported = await exportStaticSite({ outputDir: temporaryDir, targetDate });
    await copyPublishOutput(temporaryDir, destination);
    await run(gitBinary(), ['add', '--', ...PUBLISH_PATHS], destination);
    const status = (await run(gitBinary(), ['status', '--porcelain', '--', ...PUBLISH_PATHS], destination)).stdout.trim();
    const branchInfo = (await run(gitBinary(), ['status', '--porcelain=v2', '--branch'], destination)).stdout;
    const currentBranch = branchInfo.match(/^# branch.head (.+)$/m)?.[1];
    const upstreamExists = /^# branch.upstream /m.test(branchInfo);
    const ahead = Number(branchInfo.match(/^# branch.ab \+(\d+)/m)?.[1] ?? 0);
    const hasPendingPush = !upstreamExists || ahead > 0;
    if (status) {
      // Do not accidentally include an operator's unrelated staged changes in
      // the generated Pages commit.
      await run(gitBinary(), ['commit', '--only', '-m', message, '--', ...PUBLISH_PATHS], destination);
    } else if (!hasPendingPush) {
      return { ...exported, pagesRepoDir: destination, changed: false };
    }
    const pushTarget = currentBranch === branch ? branch : `HEAD:${branch}`;
    await run(gitBinary(), ['push', 'origin', pushTarget], destination);
    return { ...exported, pagesRepoDir: destination, changed: Boolean(status) };
  } finally {
    await rm(temporaryDir, { recursive: true, force: true });
  }
}

// The published board shows public sources only, so a date is ready once every
// enabled public source was read and parsed in its latest run. A private source
// that failed, for example after its BAND login expired, does not hold it back.
export async function publicSourcesCollected(date) {
  const board = dashboardData(date, { publicOnly: true });
  if (!['ok', 'partial'].includes(board.latestRun?.status)) return false;
  const publicSources = (await loadSources()).filter((source) => source.public === true);
  return publicSources.every((source) => {
    const checks = board.sourceChecks.filter((check) => check.source_id === source.id);
    return checks.length > 0 && checks.every((check) => check.status === 'ok');
  });
}

export async function publishCollectionResult(result) {
  if (!(await publicSourcesCollected(result.targetDate))) {
    return { status: 'skipped', reason: 'collection_not_complete' };
  }
  const targetDashboard = dashboardData(result.targetDate, { publicOnly: true });
  if (targetDashboard.offers.length === 0) {
    return { status: 'skipped', reason: 'no_target_data' };
  }
  // Publishing is opt-in: it needs both the flag and an explicit repository path.
  const pagesRepoDir = process.env.SASHIMI_PAGES_REPO_DIR;
  const enabled = process.env.SASHIMI_PUBLISH_ON_SUCCESS === '1' && Boolean(pagesRepoDir);
  if (!enabled) return { status: 'skipped', reason: 'not_configured' };
  const repositoryExists = Boolean(await stat(join(pagesRepoDir, '.git')).catch(() => null));
  if (!repositoryExists) return { status: 'failed', error: `GitHub Pages 저장소가 없습니다: ${pagesRepoDir}` };
  try {
    const published = await publishStaticSite({ pagesRepoDir, targetDate: result.targetDate });
    return { status: 'published', changed: published.changed, latestDate: published.latestDate };
  } catch (error) {
    return { status: 'failed', error: String(error.message ?? error) };
  }
}
