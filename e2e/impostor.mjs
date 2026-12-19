// End-to-end browser test for 誰是臥底: iPhone + iPad + Android + desktop play two full games through the real UI
// (hidden roles, players voted out over several turns, civilians win one game and the spy wins the other).
//
//   npm run build && npm start          (in one terminal; works with or without ANTHROPIC_API_KEY)
//   npm run test:e2e:impostor           (in another)
//
// Env: E2E_URL (default http://localhost:3001), E2E_SCREENSHOTS=0 to skip screenshots.
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  console.error('Playwright not found. Install with: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}
const { chromium, devices } = pw;

const BASE = process.env.E2E_URL ?? 'http://localhost:3001';
const SHOTS = process.env.E2E_SCREENSHOTS !== '0';
const shotDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots');
const T = 30_000;

const results = [];
const errors = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
if (SHOTS) await mkdir(shotDir, { recursive: true });

async function client(name, device) {
  const { defaultBrowserType: _ignored, ...opts } = device;
  const ctx = await browser.newContext({ ...opts, locale: 'zh-TW' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(T);
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|apple-touch-icon/.test(m.text())) errors.push(`${name} console: ${m.text()}`);
  });
  return { name, ctx, page };
}

async function shot(c, file) {
  if (!SHOTS) return;
  await c.page.waitForTimeout(400);
  await c.page.screenshot({ path: path.join(shotDir, `${file}.png`) });
}

async function noOverflow(c, where) {
  const scroll = await c.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(`${c.name}: no horizontal overflow (${where})`, !scroll);
}

const wordOf = async (c) => (await c.page.getByTestId('my-word').textContent()).trim();

async function describe(c, text) {
  await c.page.getByLabel('你的描述').fill(text);
  await c.page.getByRole('button', { name: '送出' }).click();
  // The last description moves everyone straight to voting.
  await c.page.locator('[data-testid="my-answer"], [data-testid="vote-panel"]').first().waitFor();
}

async function vote(voter, target, names) {
  await voter.page.getByTestId('vote-option').filter({ hasText: names.get(target) }).click();
  // The last vote ends the turn at once.
  await voter.page
    .locator('[data-testid="vote-option"][aria-pressed="true"], [data-testid="eliminated-card"], [data-testid="impostor-results"]')
    .first()
    .waitFor();
}

try {
  const iphone = await client('iPhone', devices['iPhone 14']);
  const ipad = await client('iPad', devices['iPad (gen 7)']);
  const android = await client('Android', devices['Pixel 7']);
  const desktop = await client('Desktop', { viewport: { width: 1366, height: 860 } });
  const all = [iphone, ipad, android, desktop];
  const names = new Map([[iphone, '小明'], [ipad, '小華'], [android, '阿凱'], [desktop, '阿美']]);

  // Host creates a room on the iPhone.
  await iphone.page.goto(BASE + '/');
  check('home page is the 誰是臥底 game', (await iphone.page.title()) === '誰是臥底' && (await iphone.page.getByRole('heading', { level: 1 }).textContent()).includes('誰是臥底'));
  await iphone.page.getByRole('button', { name: '建立房間' }).first().click();
  check('no game-mode switch on the create screen', (await iphone.page.getByRole('radio', { name: '經典出題' }).count()) === 0);
  await iphone.page.locator('#player-name').fill('小明');
  await shot(iphone, 'impostor-01-iphone-create');
  await iphone.page.getByRole('button', { name: '建立房間' }).last().click();
  await iphone.page.waitForURL(/\/room\/[A-Z]{4}$/);
  const code = (await iphone.page.getByTestId('room-code').textContent()).trim();
  check('room created', /^[A-Z]{4}$/.test(code));

  for (const c of [ipad, android, desktop]) {
    await c.page.goto(`${BASE}/join/${code}`);
    await c.page.locator('#player-name').fill(names.get(c));
    await c.page.getByRole('button', { name: '加入房間' }).click();
    await c.page.waitForURL(new RegExp(`/room/${code}$`));
    await c.page.getByRole('button', { name: '我準備好了' }).click();
  }
  await iphone.page.getByText('臥底 1 位').first().waitFor();
  await shot(iphone, 'impostor-02-iphone-lobby');
  await iphone.page.waitForFunction(() =>
    [...document.querySelectorAll('button')].some((x) => x.textContent?.includes('開始遊戲') && !x.disabled),
  );
  await iphone.page.getByRole('button', { name: '開始遊戲' }).click();

  for (let game = 1; game <= 2; game++) {
    const g = `game ${game}`;
    for (const c of all) await c.page.getByTestId('my-word').waitFor();
    const words = await Promise.all(all.map(wordOf));
    const counts = new Map();
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    check(`${g}: two similar words dealt (3 + 1)`, counts.size === 2 && [...counts.values()].sort().join() === '1,3', words.join(' / '));
    const spy = all[words.findIndex((w) => counts.get(w) === 1)];
    const civilians = all.filter((c) => c !== spy);
    const spyWord = await wordOf(spy);
    const civilianWord = await wordOf(civilians[0]);
    const spyText = await spy.page.locator('body').innerText();
    check(`${g}: spy is not told the civilian word`, !spyText.includes(civilianWord));
    check(`${g}: nobody is told they are the spy`, !/你是臥底/.test(spyText) && (await spy.page.getByTestId('word-card').getAttribute('data-state')) === 'alive');
    check(`${g}: turn label shows turn 1`, (await iphone.page.getByTestId('turn-label').textContent()).includes('第 1 輪'));

    if (game === 1) {
      await shot(iphone, 'impostor-03-iphone-word');
      await shot(ipad, 'impostor-04-ipad-word');
      await shot(android, 'impostor-05-android-word');
      await shot(desktop, 'impostor-06-desktop-word');
      for (const c of all) await noOverflow(c, 'describing');
      // Saying your own word is refused.
      await civilians[0].page.getByLabel('你的描述').fill(`就是${civilianWord}`);
      await civilians[0].page.getByRole('button', { name: '送出' }).click();
      await civilians[0].page.getByText('描述不能直接說出你的詞語').first().waitFor();
      check(`${g}: own word in a description is refused`, true);
    }

    // Turn 1: everyone describes; a civilian is voted out.
    for (const c of all) await describe(c, c === spy ? '嗯嗯，大家都知道' : '嗯嗯，很常見');
    for (const c of all) await c.page.getByTestId('vote-panel').waitFor();
    check(`${g}: voting lists all 4 descriptions`, (await iphone.page.getByTestId('vote-option').count()) === 4);
    if (game === 1) await shot(iphone, 'impostor-07-iphone-voting');
    const [out1, ...others] = civilians;
    for (const c of [spy, ...others]) await vote(c, out1, names);
    await vote(out1, game === 1 ? spy : others[0], names);

    for (const c of all) await c.page.getByTestId('eliminated-card').waitFor();
    const elimText = await iphone.page.getByTestId('eliminated-card').innerText();
    check(`${g}: eliminated card names the player but not the role`, elimText.includes(names.get(out1)) || (iphone === out1 && elimText.includes('你被投出局')), elimText.split('\n')[0]);
    check(`${g}: words still secret after turn 1`, !(await spy.page.locator('body').innerText()).includes(civilianWord));
    if (game === 1) await shot(desktop, 'impostor-08-desktop-eliminated');

    // Turn 2: the eliminated player can no longer write or vote.
    for (const c of [spy, ...others]) await c.page.getByLabel('你的描述').waitFor({ timeout: 15_000 });
    check(`${g}: turn 2 starts`, (await iphone.page.getByTestId('turn-label').textContent()).includes('第 2 輪'));
    check(`${g}: eliminated player has no description box`, (await out1.page.getByLabel('你的描述').count()) === 0);
    check(`${g}: eliminated player's card is marked out`, (await out1.page.getByTestId('word-card').getAttribute('data-state')) === 'out');
    if (game === 1) await shot(out1, 'impostor-09-eliminated-player');
    for (const c of [spy, ...others]) await describe(c, '嗯嗯，第二輪');
    for (const c of all) await c.page.getByTestId('vote-panel').waitFor();
    check(`${g}: only living players are listed`, (await iphone.page.getByTestId('vote-option').count()) === 3);
    check(`${g}: eliminated player cannot vote`, await out1.page.getByTestId('vote-option').first().isDisabled());

    if (game === 1) {
      // Civilians vote the spy out.
      for (const c of others) await vote(c, spy, names);
      await vote(spy, others[0], names);
    } else {
      // Another civilian goes out: 1 spy vs 1 civilian, the spy wins.
      await vote(spy, others[0], names);
      await vote(others[0], spy, names);
      await vote(others[1], others[0], names);
    }

    for (const c of all) await c.page.getByTestId('impostor-results').waitFor();
    const winner = await iphone.page.getByTestId('impostor-results').getAttribute('data-winner');
    check(`${g}: winner`, winner === (game === 1 ? 'civilians' : 'spies'), winner);
    check(`${g}: both words revealed`, (await iphone.page.getByTestId('revealed-civilian').textContent()).trim() === civilianWord && (await iphone.page.getByTestId('revealed-spy').textContent()).trim() === spyWord);
    check(`${g}: every role revealed`, (await iphone.page.getByTestId('result-player').count()) === 4);
    if (game === 1) {
      await shot(iphone, 'impostor-10-iphone-results');
      await shot(desktop, 'impostor-11-desktop-results');
      await noOverflow(iphone, 'results');
      await iphone.page.getByRole('button', { name: '立即開始下一局' }).click();
    } else {
      await shot(iphone, 'impostor-12-iphone-spy-wins');
      await iphone.page.getByRole('button', { name: '查看最終排名' }).click();
    }
  }

  for (const c of all) await c.page.getByTestId('final-leaderboard').waitFor();
  check('final leaderboard shown to everyone', true);
  await shot(iphone, 'impostor-13-iphone-final');
  await shot(desktop, 'impostor-14-desktop-final');
} catch (err) {
  check('impostor e2e run', false, (err && err.message) || String(err));
} finally {
  await browser.close();
}

if (errors.length) for (const e of errors) check('browser error', false, e);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
