const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const BASE = 'http://localhost:4173/?broker=ws://localhost:8883';
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 1280, height: 820 } })).newPage();
  const B = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
  const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + ' ' + e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(n + ' console ' + m.text())); }
  await A.goto(BASE, { waitUntil: 'networkidle' });
  await A.screenshot({ path: OUT + 'home-desk.png', fullPage: true });
  await A.getByRole('button', { name: 'Open a room' }).click();
  await A.locator('#nm').fill('Ann');
  await A.getByRole('button', { name: 'Create room' }).click();
  await A.getByRole('heading', { name: /Waiting\s*Lobby/ }).waitFor({ timeout: 20000 });
  await A.getByRole('radio', { name: 'Coral' }).click();  // the host hides in coral: her picked station shows in coral
  const code = new URL(A.url()).searchParams.get('room');
  console.log('room', code);
  await A.screenshot({ path: OUT + 'vs-lobby.png' });
  await B.goto(BASE + '&room=' + code, { waitUntil: 'networkidle' });
  await B.waitForTimeout(1500); console.log('B text:', (await B.locator('body').innerText()).slice(0, 300));
  await B.locator('#gn').fill('Ben');
  await B.screenshot({ path: OUT + 'vs-invite.png' });
  await B.getByRole('button', { name: 'Join the lobby' }).click();
  // waiting lobby: nothing starts until the host presses Ready; Ben changes colour meanwhile
  await A.getByRole('button', { name: /^Ready/ }).waitFor({ timeout: 20000 });
  await B.getByText('presses Ready').waitFor({ timeout: 20000 });
  console.log('lobby B taken swatches:', await B.locator('.swatch.taken').count());
  await B.getByRole('radio', { name: 'Sky blue' }).click();
  await A.waitForFunction(() => [...document.querySelectorAll('.lobby-players .pdot')].some((d) => d.style.background.includes('63, 169, 245')), null, { timeout: 15000 });
  console.log('A sees Ben in sky blue: yes; A taken swatches:', await A.locator('.swatch.taken').count());
  await A.screenshot({ path: OUT + 'vs-lobby-2.png' });
  await B.screenshot({ path: OUT + 'vs-lobby-guest.png' });
  await A.getByRole('button', { name: /^Ready/ }).click();
  await A.getByText('Your reach').waitFor({ timeout: 20000 });
  await B.getByText('is hiding').waitFor({ timeout: 20000 });
  await A.waitForTimeout(2500);
  await A.screenshot({ path: OUT + 'vs-pick.png' });
  await B.screenshot({ path: OUT + 'vs-wait.png' });
  await A.locator('.tile.dest').nth(5).click();
  await A.waitForTimeout(800);
  await A.screenshot({ path: OUT + 'vs-pick-sel.png' });
  await A.getByRole('button', { name: /^Hide at/ }).click();
  await B.locator('.role-pill').waitFor({ timeout: 20000 });
  await B.waitForTimeout(2500);
  await B.screenshot({ path: OUT + 'vs-seek.png' });
  // seeker asks a question
  await B.locator('.tile', { hasText: '200 km' }).click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await B.locator('.answer-a').waitFor({ timeout: 20000 });
  for (let i = 0; i < 4 && await B.locator('.overlay').count(); i++) { await B.getByRole('button', { name: 'Got it' }).click(); }
  await B.waitForTimeout(2000); await B.locator('.focus .x').click(); await B.waitForTimeout(500); await B.screenshot({ path: OUT + 'vs-seek-answer.png' });
  await A.waitForTimeout(1500);
  await A.screenshot({ path: OUT + 'vs-hider.png' });
  console.log('A hud:', (await A.locator('.hud').innerText()).replace(/\n/g, ' | '));
  // a second question so the hider has cards
  await B.locator('.cat', { hasText: 'Closer than me' }).click();
  await B.locator('.tile', { hasText: 'Closer to the sea' }).click();
  await B.getByRole('button', { name: /^Ask ·/ }).click();
  await B.waitForTimeout(3000);
  for (let i = 0; i < 4 && await B.locator('.overlay').count(); i++) { await B.getByRole('button', { name: 'Got it' }).click(); }
  const cards = await A.locator('.tile.hcard').count();
  console.log('hider cards', cards);
  const curse = A.locator('.tile.hcard.curse, .tile.hcard.action').first();
  if (await curse.count()) {
    await curse.click();
    await A.waitForTimeout(400);
    await A.screenshot({ path: OUT + 'vs-hider-card.png' });
    await A.locator('.focus .btn.primary').click();
    await A.waitForTimeout(2500);
    console.log('B hud after curse:', (await B.locator('.hud').innerText()).replace(/\n/g, ' | '));
    for (let i = 0; i < 4 && await B.locator('.overlay').count(); i++) { await B.screenshot({ path: OUT + 'vs-seek-curse.png' }); await B.getByRole('button', { name: 'Got it' }).click(); }
  }
  // emote
  await B.getByRole('button', { name: 'Activity' }).click();
  await B.locator('.modal.activity').waitFor(); await B.waitForTimeout(700);
  await B.screenshot({ path: OUT + 'vs-activity-B.png' });
  await B.getByRole('button', { name: 'Tick tock' }).click();
  await B.locator('.act-head .x').click();
  await A.waitForTimeout(1500);
  console.log('A toast:', await A.locator('.toast').innerText().catch(() => ''));
  // cheat for the test: ride to the hiding spot
  const hide = await A.evaluate((c) => JSON.parse(localStorage.getItem(`hsj:vs:${c}:priv:1`)).hide, code);
  const st = await A.evaluate(async (h) => (await (await fetch('data/stations.json')).json()).find((s) => s.id === h).en, hide);
  console.log('hide', st);
  await B.getByRole('tab', { name: 'Ride' }).click();
  await B.locator('.search').fill(st);
  await B.locator('.tile.dest').first().click();
  // picked station, route and tile in Ben's sky blue (wide, so the card does not cover the station)
  await B.waitForTimeout(1200); await B.screenshot({ path: OUT + 'vs-ride-sel.png' });
  await B.setViewportSize({ width: 1280, height: 820 }); await B.waitForTimeout(1500); await B.screenshot({ path: OUT + 'vs-ride-sel-wide.png' });
  await B.setViewportSize({ width: 390, height: 844 }); await B.waitForTimeout(500);
  await B.getByRole('button', { name: /^Ride ·/ }).click();
  await B.getByText('hid for').waitFor({ timeout: 20000 });
  await A.getByText('hid for').waitFor({ timeout: 20000 });
  // stamps in multiplayer: the hider gets the 潜伏 hid stamp, the seeker the 発見 found stamp
  const stA = await A.evaluate((h) => JSON.parse(localStorage.getItem('hsj:stamps') || '{}')[h], hide);
  const stB = await B.evaluate((h) => JSON.parse(localStorage.getItem('hsj:stamps') || '{}')[h], hide);
  console.log('stamps A', stA, 'B', stB);
  if (!stA?.h || !stB?.f) throw new Error('multiplayer stamps missing');
  await A.screenshot({ path: OUT + 'vs-roundend-A.png' });
  await B.screenshot({ path: OUT + 'vs-roundend-B.png' });
  await B.getByRole('button', { name: /Choose my hiding spot/ }).click();
  await B.getByText('Your reach').waitFor({ timeout: 20000 });
  await A.getByText('is hiding').waitFor({ timeout: 20000 });
  console.log('B reach:', (await B.locator('.hud').innerText()).replace(/\n/g, ' | '));
  await A.screenshot({ path: OUT + 'vs-round2-wait.png' });
  console.log('errors', errs);
  await b.close();
})();
