// End-to-end browser test for AI impostor mode: iPhone + iPad + desktop play two rounds through the real UI.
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

const roleOf = async (c) => (await c.page.getByTestId('role-card').getAttribute('data-role')) ?? '';

try {
  const iphone = await client('iPhone', devices['iPhone 14']);
  const ipad = await client('iPad', devices['iPad (gen 7)']);
  const desktop = await client('Desktop', { viewport: { width: 1366, height: 860 } });
  const all = [iphone, ipad, desktop];
  const names = new Map([[iphone, '小明'], [ipad, '小華'], [desktop, '阿美']]);

  // Host creates an impostor-mode room on the iPhone.
  await iphone.page.goto(BASE + '/');
  check('home page is the 誰是臥底 game', (await iphone.page.title()) === '誰是臥底' && (await iphone.page.getByRole('heading', { level: 1 }).textContent()).includes('誰是臥底'));
  await iphone.page.getByRole('button', { name: '建立房間' }).first().click();
  check('no game-mode switch on the create screen', (await iphone.page.getByRole('radio', { name: '經典出題' }).count()) === 0);
  await iphone.page.locator('#player-name').fill('小明');
  await iphone.page.getByRole('button', { name: /食物飲料/ }).click();
  await iphone.page.getByRole('button', { name: /動物/ }).click();
  await iphone.page.getByRole('button', { name: /航空/ }).click();
  await shot(iphone, 'impostor-01-iphone-create');
  await iphone.page.getByRole('button', { name: '建立房間' }).last().click();
  await iphone.page.waitForURL(/\/room\/[A-Z]{4}$/);
  const code = (await iphone.page.getByTestId('room-code').textContent()).trim();
  check('room created in impostor mode', /^[A-Z]{4}$/.test(code));

  for (const [c, name] of [[ipad, '小華'], [desktop, '阿美']]) {
    await c.page.goto(`${BASE}/join/${code}`);
    await c.page.locator('#player-name').fill(name);
    await c.page.getByRole('button', { name: '加入房間' }).click();
    await c.page.waitForURL(new RegExp(`/room/${code}$`));
    await c.page.getByRole('button', { name: '我準備好了' }).click();
  }
  await iphone.page.getByText('臥底 1 位').first().waitFor();
  await shot(iphone, 'impostor-02-iphone-lobby');
  const start = iphone.page.getByRole('button', { name: '開始遊戲' });
  await iphone.page.waitForFunction(() =>
    [...document.querySelectorAll('button')].some((x) => x.textContent?.includes('開始遊戲') && !x.disabled),
  );
  await start.click();

  for (let round = 0; round < 2; round++) {
    for (const c of all) await c.page.getByTestId('role-card').waitFor();
    const roles = await Promise.all(all.map(roleOf));
    check(`round ${round + 1}: exactly one impostor`, roles.filter((r) => r === 'impostor').length === 1, roles.join(','));
    const impostor = all[roles.indexOf('impostor')];
    const crew = all.filter((c) => c !== impostor);
    const secret = (await crew[0].page.getByTestId('crew-secret').textContent()).trim();
    const crewSecrets = await Promise.all(crew.map(async (c) => (await c.page.getByTestId('crew-secret').textContent()).trim()));
    check(`round ${round + 1}: crew share the secret`, crewSecrets.every((s) => s === secret), secret);
    const impText = await impostor.page.locator('body').innerText();
    check(`round ${round + 1}: impostor screen does not show the secret`, !impText.includes(secret));
    const hint = (await impostor.page.getByTestId('impostor-hint').textContent()).trim();
    check(`round ${round + 1}: impostor sees a category hint`, hint.length > 0, hint);
    const question = (await iphone.page.getByTestId('public-question').innerText()).trim();
    check(`round ${round + 1}: public question shown`, question.includes('？'), question.replace(/\s+/g, ' '));

    if (round === 0) {
      await shot(iphone, `impostor-03-iphone-${await roleOf(iphone)}`);
      await shot(ipad, `impostor-04-ipad-${await roleOf(ipad)}`);
      await shot(desktop, `impostor-05-desktop-${await roleOf(desktop)}`);
      for (const c of all) await noOverflow(c, 'answering');
    }

    // Everyone answers.
    for (const c of all) {
      await c.page.getByLabel('你的回答').fill(c === impostor ? '還不錯吧' : '要看心情');
      await c.page.getByRole('button', { name: '送出' }).click();
    }
    for (const c of all) await c.page.getByTestId('vote-panel').waitFor();
    check(`round ${round + 1}: voting shows every answer`, (await iphone.page.getByTestId('vote-option').count()) === 3);
    if (round === 0) await shot(iphone, 'impostor-06-iphone-voting');

    // Round 1: crew catch the impostor. Round 2: crew split their votes, so the impostor escapes.
    for (const c of crew) {
      const target = round === 0 ? impostor : crew.find((o) => o !== c);
      await c.page.getByTestId('vote-option').filter({ hasText: names.get(target) }).click();
    }
    await impostor.page.getByTestId('vote-option').filter({ hasText: names.get(crew[0]) }).click();

    if (round === 0) {
      await impostor.page.getByTestId('last-chance').waitFor();
      await shot(impostor, 'impostor-07-last-chance');
      await impostor.page.getByLabel('猜秘密答案').fill('完全猜不到');
      await impostor.page.getByRole('button', { name: '猜', exact: true }).click();
    }
    for (const c of all) await c.page.getByTestId('impostor-results').waitFor();
    const revealed = (await iphone.page.getByTestId('revealed-answer').textContent()).trim();
    check(`round ${round + 1}: secret revealed to everyone`, revealed === secret);
    const results = await iphone.page.getByTestId('impostor-results').innerText();
    check(`round ${round + 1}: outcome`, round === 0 ? results.includes('抓到臥底') : results.includes('臥底'), results.split('\n')[0]);
    if (round === 0) {
      await shot(iphone, 'impostor-08-iphone-results');
      await shot(desktop, 'impostor-09-desktop-results');
      await iphone.page.getByRole('button', { name: '立即開始下一回合' }).click();
      const next = await Promise.race([
        iphone.page.getByTestId('impostor-preparing').waitFor().then(() => 'preparing'),
        iphone.page.getByTestId('role-card').waitFor().then(() => 'role'),
      ]);
      check('next round starts', !!next, next);
    }
  }
} catch (err) {
  check('impostor e2e run', false, (err && err.message) || String(err));
} finally {
  await browser.close();
}

if (errors.length) for (const e of errors) check('browser error', false, e);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
