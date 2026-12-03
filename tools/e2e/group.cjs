const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const BASE = 'http://localhost:4173/?broker=ws://localhost:8883';
const gotIt = async (P) => { for (let i = 0; i < 6 && await P.locator('.overlay').count(); i++) { const b = P.getByRole('button', { name: /Got it|Let.s go|Start/ }).first(); if (await b.count()) await b.click(); else break; await P.waitForTimeout(200); } };
(async () => {
  const b = await chromium.launch();
  const mk = async (vp, touch) => (await b.newContext({ viewport: vp, hasTouch: !!touch, deviceScaleFactor: 2 })).newPage();
  const A = await mk({ width: 1280, height: 820 }), B = await mk({ width: 390, height: 844 }, 1), C = await mk({ width: 1280, height: 820 });
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B], ['C', C]]) { p.on('pageerror', (e) => errs.push(n + ' ' + e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ' console ' + m.text())); }
  await A.goto(BASE, { waitUntil: 'networkidle' });
  await A.getByRole('button', { name: 'Open a room' }).click();
  await A.locator('#nm').fill('Ann');
  await A.getByRole('radio', { name: 'Group play' }).click();
  await A.screenshot({ path: OUT + 'g-setup.png' });
  await A.getByRole('button', { name: 'Create room' }).click();
  await A.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 20000 });
  const code = new URL(A.url()).searchParams.get('room');
  for (const [P, n] of [[B, 'Ben'], [C, 'Cat']]) {
    await P.goto(BASE + '&room=' + code, { waitUntil: 'networkidle' });
    await P.locator('#gn').fill(n); await P.getByRole('button', { name: 'Join the lobby' }).click();
  }
  await B.getByText('presses Ready').waitFor({ timeout: 20000 });
  await A.getByRole('button', { name: 'Ready · start with 3' }).waitFor({ timeout: 20000 });
  await A.screenshot({ path: OUT + 'g-lobby-host.png' });
  await B.screenshot({ path: OUT + 'g-lobby-guest.png' });
  await A.getByRole('button', { name: 'Ready · start with 3' }).click();
  await A.getByText('Your reach').waitFor({ timeout: 20000 });
  await B.getByText('is hiding').waitFor({ timeout: 20000 });
  await B.screenshot({ path: OUT + 'g-wait.png' });
  await A.waitForTimeout(1500);
  await A.locator('.tile.dest').nth(5).click(); await A.waitForTimeout(500);
  await A.getByRole('button', { name: /^Hide at/ }).click();
  await B.locator('.role-pill').waitFor({ timeout: 20000 }); await C.locator('.role-pill').waitFor({ timeout: 20000 });
  await B.waitForTimeout(2000); await C.waitForTimeout(1000);
  await gotIt(B); await gotIt(C);
  // 1) Ben proposes, Cat confirms
  await B.locator('.tile', { hasText: '200 km' }).click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await C.locator('.confirm').waitFor({ timeout: 15000 });
  await B.waitForTimeout(800);
  await B.screenshot({ path: OUT + 'g-proposer.png' });
  await C.screenshot({ path: OUT + 'g-confirm.png' });
  await A.screenshot({ path: OUT + 'g-hider-proposal.png' });
  const t0 = Date.now();
  await C.getByRole('button', { name: 'Yes', exact: true }).click();
  await C.locator('.confirm').waitFor({ state: 'detached', timeout: 15000 });
  await B.locator('.answer-a').waitFor({ timeout: 15000 });
  console.log('1) confirmed + answered in', Date.now() - t0, 'ms');
  await gotIt(B); await gotIt(C);
  await B.waitForTimeout(1000);
  const asked = async (P) => (await P.locator('.hud').innerText()).replace(/\n/g, ' | ');
  console.log('B hud', await asked(B)); console.log('C hud', await asked(C));
  // 2) Cat proposes, Ben ignores -> goes ahead after 10 s
  if (await C.locator('.focus .x').count()) await C.locator('.focus .x').click();
  await C.locator('.cat', { hasText: 'Closer than me' }).click();
  await C.locator('.tile', { hasText: 'Closer to the sea' }).click();
  await C.getByRole('button', { name: /^Ask ·/ }).click();
  await B.locator('.confirm').waitFor({ timeout: 15000 });
  const t1 = Date.now();
  await B.screenshot({ path: OUT + 'g-confirm-mob.png' });
  await B.locator('.confirm').waitFor({ state: 'detached', timeout: 20000 });
  console.log('2) auto after', Date.now() - t1, 'ms');
  await C.locator('.answer-a').waitFor({ timeout: 15000 });
  await gotIt(B); await gotIt(C);
  // 3) Ben proposes, Cat says no
  if (await B.locator('.focus .x').count()) await B.locator('.focus .x').click();
  await B.locator('.cat', { hasText: 'Radar' }).click().catch(() => {});
  await B.locator('.tile', { hasText: '100 km' }).first().click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await C.locator('.confirm').waitFor({ timeout: 15000 });
  await C.getByRole('button', { name: 'No', exact: true }).click();
  await B.getByText(/said no to/).waitFor({ timeout: 15000 });
  console.log('3) B saw:', await B.getByText(/said no to/).first().innerText());
  await B.screenshot({ path: OUT + 'g-said-no.png' });
  // 4) a 3-card draw waits for the hider to keep one, then the hand is over the limit
  await A.evaluate((code) => {
    const k = `hsj:vs:${code}:priv:1`; const g = JSON.parse(localStorage.getItem(k));
    g.hand = ['bonus15', 'bonus30', 'veto', 'amnesia', 'cancelled', 'bonus15', 'signal', 'bonus30'];
    g.picks = [['veto', 'signal', 'bonus60']]; localStorage.setItem(k, JSON.stringify(g));
  }, code);
  await A.reload({ waitUntil: 'networkidle' });
  await A.getByRole('heading', { name: 'Pick a card to keep' }).waitFor({ timeout: 20000 });
  await A.screenshot({ path: OUT + 'g-keep.png' });
  await A.locator('.hand-pick li', { hasText: 'Adds 60' }).getByRole('button', { name: 'Keep' }).click();
  await A.getByRole('heading', { name: /use or discard/ }).waitFor({ timeout: 10000 });
  await A.screenshot({ path: OUT + 'g-handfull.png' });
  await A.locator('.hand-pick li').nth(0).getByRole('button', { name: 'Discard' }).click();
  await A.waitForTimeout(400);
  await A.locator('.hand-pick li').nth(0).getByRole('button', { name: 'Discard' }).click();
  await A.waitForTimeout(400);
  await A.locator('.hand-pick li', { hasText: 'Cancelled train' }).getByRole('button', { name: 'Use' }).click();
  // 5) the played curse pops up for everyone
  await A.locator('.pop-card').waitFor({ timeout: 10000 });
  await B.locator('.pop-card').waitFor({ timeout: 20000 });
  await C.locator('.pop-card').waitFor({ timeout: 20000 });
  await B.waitForTimeout(1600);
  await B.screenshot({ path: OUT + 'g-pop.png' });
  console.log('5) pop on B:', (await B.locator('.pop-card').innerText()).replace(/\n+/g, ' | '));
  await A.getByRole('button', { name: 'OK', exact: true }).click();
  await B.getByRole('button', { name: 'OK', exact: true }).click();
  await C.getByRole('button', { name: 'OK', exact: true }).click();
  await A.waitForTimeout(800);
  console.log('4) hand-pick still open:', await A.locator('.hand-pick').count(), 'cards:', await A.locator('.tile.hcard').count(), 'pop B:', await B.locator('.pop-card').count());
  // tutorial: shown on first game, "Hide tutorial" keeps it away
  await A.screenshot({ path: OUT + 'g-cards.png' });
  console.log('dim cards on A:', await A.locator('.tile.hcard.off').count(), 'bonus tile:', await A.locator('.tile.tbonus').innerText());
  console.log('6) tutorial on C:', await C.locator('.tut').count());
  await C.getByRole('button', { name: 'Hide tutorial' }).click();
  console.log('   after hide:', await C.locator('.tut').count(), await C.evaluate(() => localStorage.getItem('hsj:tutorial:hidden')));
  console.log('errors', errs);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
