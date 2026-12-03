// Group play: seekers ping the map and see the station each teammate has picked; the hider sees neither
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

  // Ben pings the middle of the map: Cat sees it in Ben's colour, the hider doesn't
  if (await B.locator('.focus .x').count()) await B.locator('.focus .x').click();
  await B.getByRole('button', { name: 'Ping' }).click();
  await B.getByText('Tap the map to ping your team').waitFor();
  const box = await B.locator('.maplibregl-canvas').boundingBox();
  await B.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.35);
  await C.locator('.ping', { hasText: 'Ben' }).waitFor({ timeout: 15000 });
  await B.locator('.ping', { hasText: 'You' }).waitFor({ timeout: 5000 });
  await C.waitForTimeout(700);
  await C.screenshot({ path: OUT + 't-ping.png' });
  await B.screenshot({ path: OUT + 't-ping-mobile.png' });
  must(await A.locator('.ping').count() === 0, 'the hider sees no pings');
  await C.locator('.ping').waitFor({ state: 'detached', timeout: 10000 });
  console.log('ok: ping fades on its own');

  // Ben picks a station to ride to: Cat sees it ringed in Ben's colour
  await B.getByRole('tab', { name: 'Ride' }).click();
  await B.locator('.tile.dest').first().click();
  await C.locator('.team-sel', { hasText: 'Ben' }).waitFor({ timeout: 15000 });
  const where = await C.locator('.team-sel').getAttribute('aria-label');
  console.log('ok: Cat sees', where);
  await C.waitForTimeout(500);
  await C.screenshot({ path: OUT + 't-team-sel.png' });
  must(await A.locator('.team-sel').count() === 0, 'the hider sees no picks');
  // Ben closes his pick: it goes from Cat's map
  await B.locator('.focus .x').click();
  await C.locator('.team-sel').waitFor({ state: 'detached', timeout: 15000 });
  console.log('ok: a closed pick disappears for teammates');
  console.log('errors', errs);
  if (errs.length) process.exit(1);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
