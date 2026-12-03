// Settings (dark mode, players, removing a quiet player), the hider's emote bar, and the card offer
const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const BASE = 'http://localhost:4173/?broker=ws://localhost:8883';
const gotIt = async (P) => { for (let i = 0; i < 6 && await P.locator('.overlay').count(); i++) { const b = P.getByRole('button', { name: /Got it|Let.s go|Start/ }).first(); if (await b.count()) await b.click(); else break; await P.waitForTimeout(200); } };
const must = (ok, msg) => { if (!ok) throw new Error('FAILED: ' + msg); console.log('ok:', msg); };
(async () => {
  const b = await chromium.launch();
  const mk = async (vp, touch) => (await b.newContext({ viewport: vp, hasTouch: !!touch })).newPage();
  const A = await mk({ width: 1280, height: 820 }), B = await mk({ width: 390, height: 844 }, 1), C = await mk({ width: 1280, height: 820 });
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) { p.on('pageerror', (e) => errs.push(n + ' ' + e.message)); p.on('dialog', (d) => d.accept()); }
  await A.goto(BASE, { waitUntil: 'networkidle' });
  await A.getByRole('button', { name: 'Open a room' }).click();
  await A.locator('#nm').fill('Ann');
  await A.getByRole('radio', { name: 'Group play' }).click();
  await A.getByRole('button', { name: 'Create room' }).click();
  await A.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 20000 });
  const code = new URL(A.url()).searchParams.get('room');
  for (const [P, n] of [[B, 'Ben'], [C, 'Cat']]) {
    await P.goto(BASE + '&room=' + code, { waitUntil: 'networkidle' });
    await P.locator('#gn').fill(n); await P.getByRole('button', { name: 'Join the lobby' }).click();
  }
  await A.getByRole('button', { name: 'Ready · start with 3' }).click();
  await A.getByText('Your reach').waitFor({ timeout: 20000 });
  await A.waitForTimeout(1500);
  await A.locator('.tile.dest').nth(5).click(); await A.waitForTimeout(500);
  await A.getByRole('button', { name: /^Hide at/ }).click();
  await B.locator('.role-pill').waitFor({ timeout: 20000 }); await C.locator('.role-pill').waitFor({ timeout: 20000 });
  await B.waitForTimeout(1500); await gotIt(A); await gotIt(B); await gotIt(C);

  // a question offers the hider 2 or 3 cards
  await B.locator('.tile', { hasText: '200 km' }).click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await C.locator('.confirm').waitFor({ timeout: 15000 });
  await C.getByRole('button', { name: 'Yes', exact: true }).click();
  await A.locator('.hand-pick li').first().waitFor({ timeout: 20000 });
  const offer = await A.locator('.hand-pick li').count();
  must(offer >= 2 && offer <= 3, `hider is offered ${offer} cards`);
  await A.screenshot({ path: OUT + 's-offer.png' });
  await A.getByRole('button', { name: 'Keep' }).first().click();
  await gotIt(B); await gotIt(C);

  // the hider's emote bar: an animation on the seekers' screens, then 30 s of cooldown
  await A.locator('.emote-bar').waitFor({ timeout: 10000 });
  await A.screenshot({ path: OUT + 's-emote-bar.png' });
  await A.getByRole('button', { name: 'Tick tock' }).click();
  await B.locator('.emote-fx.emo-tick').waitFor({ timeout: 15000 });
  await C.locator('.emote-fx').waitFor({ timeout: 15000 });
  await B.waitForTimeout(500);
  await B.screenshot({ path: OUT + 's-emote-seeker.png' });
  must(await A.locator('.emote-btn:disabled').count() === 4, 'emotes cool down after sending');
  must(/\d+s/.test(await A.locator('.emote-cd').innerText()), 'cooldown shows seconds left');
  await B.locator('.emote-fx').waitFor({ state: 'detached', timeout: 6000 });

  // Settings: a seeker sees the players but can't remove anyone
  await B.getByRole('button', { name: 'Settings' }).click();
  await B.locator('.set-players li').first().waitFor();
  must(await B.locator('.set-players li').count() === 3, 'seeker sees 3 players');
  must(await B.getByRole('button', { name: 'Remove' }).count() === 0, 'only the host can remove');
  await B.getByRole('radio', { name: 'Dark' }).click(); await B.waitForTimeout(1200);
  await B.screenshot({ path: OUT + 's-settings-seeker-dark.png' });
  await B.locator('.settings .x').click();
  await B.waitForTimeout(1500);
  await B.screenshot({ path: OUT + 's-game-dark-mobile.png' });

  // the host (also the hider here) removes Cat, a seeker
  await A.getByRole('button', { name: 'Settings' }).click(); await A.waitForTimeout(500);
  await A.screenshot({ path: OUT + 's-settings-host.png' });
  await A.locator('.set-players li', { hasText: 'Cat' }).getByRole('button', { name: 'Remove' }).click();
  await C.getByText('You were removed').waitFor({ timeout: 15000 });
  await C.screenshot({ path: OUT + 's-removed.png' });
  await B.getByRole('button', { name: 'Settings' }).click();
  await B.waitForFunction(() => document.querySelectorAll('.set-players li').length === 2, null, { timeout: 15000 });
  console.log('ok: Cat removed, game goes on with 2');
  await B.locator('.settings .x').click();
  must(await B.locator('.role-pill').count() === 1, 'Ben still seeking');

  // 1v1: the host removes the hider who went quiet: back to the lobby
  const D = await mk({ width: 1280, height: 820 }), E = await mk({ width: 1280, height: 820 });
  for (const [n, p] of [['D', D], ['E', E]]) { p.on('pageerror', (e) => errs.push(n + ' ' + e.message)); p.on('dialog', (d) => d.accept()); }
  await D.goto(BASE, { waitUntil: 'networkidle' });
  await D.getByRole('button', { name: 'Open a room' }).click();
  await D.locator('#nm').fill('Dee');
  await D.getByRole('button', { name: 'Create room' }).click();
  await D.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 20000 });
  const code2 = new URL(D.url()).searchParams.get('room');
  await E.goto(BASE + '&room=' + code2, { waitUntil: 'networkidle' });
  await E.locator('#gn').fill('Eve'); await E.getByRole('button', { name: 'Join the lobby' }).click();
  await D.getByRole('button', { name: /^Ready/ }).waitFor({ timeout: 20000 });
  await D.getByRole('radio', { name: /Eve/ }).click(); await D.waitForTimeout(500);
  await D.getByRole('button', { name: /^Ready/ }).click();
  await D.getByText('is hiding').waitFor({ timeout: 20000 });
  await E.getByText('Your reach').waitFor({ timeout: 20000 });
  await E.close();  // Eve goes quiet while choosing
  await D.getByRole('button', { name: 'Settings' }).click(); await D.waitForTimeout(500);
  await D.screenshot({ path: OUT + 's-settings-waiting.png' });
  await D.locator('.set-players li', { hasText: 'Eve' }).getByRole('button', { name: 'Remove' }).click();
  await D.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 15000 });
  console.log('ok: removing the quiet hider brings the host back to the lobby');
  console.log('errors', errs);
  if (errs.length) process.exit(1);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
