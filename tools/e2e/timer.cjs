// The seekers' turn timer (shortened to 8 s on localhost with ?turn=8): running out adds 1 h to the hider's time
const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const BASE = 'http://localhost:4173/?broker=ws://localhost:8883&turn=8';
const gotIt = async (P) => { for (let i = 0; i < 6 && await P.locator('.overlay').count(); i++) { const b = P.getByRole('button', { name: /Got it|Let.s go|Start/ }).first(); if (await b.count()) await b.click(); else break; await P.waitForTimeout(200); } };
const must = (ok, msg) => { if (!ok) throw new Error('FAILED: ' + msg); console.log('ok:', msg); };
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 1280, height: 820 } })).newPage();
  const B = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ' ' + e.message)); p.on('dialog', (d) => d.accept()); }
  await A.goto(BASE, { waitUntil: 'networkidle' });
  await A.getByRole('button', { name: 'Open a room' }).click();
  await A.locator('#nm').fill('Ann');
  await A.getByRole('button', { name: 'Create room' }).click();
  await A.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 20000 });
  const code = new URL(A.url()).searchParams.get('room');
  await B.goto(BASE + '&room=' + code, { waitUntil: 'networkidle' });
  await B.locator('#gn').fill('Ben'); await B.getByRole('button', { name: 'Join the lobby' }).click();
  await A.getByRole('button', { name: /^Ready/ }).waitFor({ timeout: 20000 });
  await A.getByRole('button', { name: /^Ready/ }).click();
  await A.getByText('Your reach').waitFor({ timeout: 20000 });
  await A.waitForTimeout(1500);
  await A.locator('.tile.dest').nth(5).click(); await A.waitForTimeout(500);
  await A.getByRole('button', { name: /^Hide at/ }).click();
  await B.locator('.turn-clock').waitFor({ timeout: 20000 });
  await gotIt(B); await gotIt(A);
  const time = async (P) => (await P.locator('.hud .stat').first().innerText()).split('\n')[0];
  console.log('B before:', await time(B), '| clock', await B.locator('.turn-clock b').innerText());
  await B.screenshot({ path: OUT + 'tm-seeker.png' });
  await A.screenshot({ path: OUT + 'tm-hider.png' });
  // Ben does nothing: the timer runs out, Ann's time goes up by an hour, a new turn starts
  await B.getByText(/Turn timer ran out/).waitFor({ timeout: 20000 });
  console.log('B after:', await time(B));
  must(/1 h/.test(await time(B)), 'an hour added to the game time');
  must(/1 h/.test(await time(A)), 'the hider sees the hour too');
  await B.screenshot({ path: OUT + 'tm-timeout.png' });
  // a move restarts the timer
  await B.waitForTimeout(3000);
  await B.locator('.tile', { hasText: '200 km' }).click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await B.locator('.answer-a').waitFor({ timeout: 15000 });
  const left = await B.locator('.turn-clock b').innerText();
  must(/^0:0[5-8]$/.test(left), 'a move restarts the timer (' + left + ')');
  console.log('errors', errs);
  if (errs.length) process.exit(1);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
