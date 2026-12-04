// New cards and questions: the power reward picker (two cards, Keep or Use now), the category tints,
// the new photo kinds, 350 km radar, tourist attraction, large lake, 20 min station names and the new curses.
const { chromium } = require('playwright');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const fail = (m) => { throw new Error(m); };
const KEY = 'hsj:game:daily:2026-11-28';

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [name, vp] of [['mob', { width: 390, height: 844 }], ['desk', { width: 1440, height: 900 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem('hsj:tutorial:hidden', '1'); } catch {} });
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    // start daily #5 from the archive, then leave (it is saved)
    await P.getByRole('button', { name: /^Show \d+ more/ }).click().catch(() => {});
    await P.locator('.stub', { hasText: '#5' }).click();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 20000 });
    await P.locator('.strip .tile').first().waitFor();

    // tints: every category chip has its own colour, tiles carry a bar in it
    const tints = await P.evaluate(() => [...document.querySelectorAll('.cats .cat')].map((c) => getComputedStyle(c.querySelector('svg')).color));
    console.log(name, 'chip tints', tints.join(' '));
    if (new Set(tints).size < 7) fail('category chips are not tinted apart');
    const bar = await P.evaluate(() => getComputedStyle(document.querySelector('.strip .tile')).boxShadow);
    if (!/inset/.test(bar)) fail('tile has no tint bar: ' + bar);
    const radar = await P.locator('.strip .tile .t-title').allInnerTexts();
    if (!radar.includes('350 km') || radar.includes('500 km')) fail('radar tiles: ' + radar.join(','));
    await P.screenshot({ path: `${OUT}cards-tints-${name}.png` });
    await P.locator('.cats .cat', { hasText: 'Same as mine' }).click();
    const match = await P.locator('.strip .tile .t-title').allInnerTexts();
    if (!match.includes('Nearest major tourist attraction') || match.some((t) => /Mains/.test(t))) fail('matching tiles: ' + match.join(','));
    await P.locator('.strip .tile', { hasText: 'Nearest major tourist attraction' }).click();
    const q = await P.locator('.focus .qtext').innerText();
    console.log(name, q);
    if (!/tourist attraction the same as mine \(.+\)/.test(q)) fail('tourist question');
    await P.screenshot({ path: `${OUT}cards-tour-${name}.png` });
    await P.locator('.focus .x').click();
    await P.locator('.cats .cat', { hasText: 'Closer than me' }).click();
    const meas = await P.locator('.strip .tile .t-title').allInnerTexts();
    if (!meas.includes('Closer to a large lake') || meas.includes('Closer to a big city')) fail('measuring tiles: ' + meas.join(','));
    await P.locator('.cats .cat', { hasText: 'Take a picture' }).click();
    const photos = await P.locator('.strip .tile .t-title').allInnerTexts();
    if (!photos.includes('Largest body of water') || !photos.includes('Popular local food') || photos.length !== 9) fail('photo tiles: ' + photos.join(','));
    await P.locator('.strip .tile', { hasText: 'Popular local food' }).click();
    if (!/food popular where you are/.test(await P.locator('.focus .qtext').innerText())) fail('food question');
    await P.locator('.focus .x').click();
    await P.locator('.cats .cat', { hasText: 'Station name' }).click();
    await P.screenshot({ path: `${OUT}cards-photo-${name}.png` });

    // a power draw waits: back home, add one to the save, come back
    await P.getByRole('button', { name: 'Back to start' }).click();
    await P.locator('#hx-c-title').waitFor();
    await P.evaluate((k) => {
      const g = JSON.parse(localStorage.getItem(k));
      g.time = 200; g.powerPicks = [{ cards: ['refund', 'golden'] }, { cards: ['lookout', 'shield'] }];
      g.seekerHand = []; g.powersOn = true;
      // a few of the new curses on the seeker
      g.toll = true; g.photoLock = g.qCount + 2; g.curse = 'slow';
      g.hand = []; g.candidates = g.candidates.slice(0, 600).concat(g.candidates.includes(g.hide) ? [] : [g.hide]);
      localStorage.setItem(k, JSON.stringify(g));
    }, KEY);
    await P.getByRole('button', { name: /^Show \d+ more/ }).click().catch(() => {});
    await P.locator('.stub', { hasText: '#5' }).click();
    const dlg = P.getByRole('dialog', { name: 'Pick a power' });
    await dlg.waitFor({ timeout: 20000 });
    await P.waitForTimeout(500);
    const cards = await dlg.locator('.pick-card .pc-name').allInnerTexts();
    console.log(name, 'pick', cards.join(' | '), '| rare:', await dlg.locator('.pc-rare').count());
    if (cards.join() !== 'Time Refund,Golden Ticket') fail('pick cards: ' + cards);
    if ((await dlg.locator('.pick-card.rare').count()) !== 1) fail('golden should be rare');
    if (!/1 more to pick/i.test(await dlg.innerText())) fail('more to pick');
    await P.screenshot({ path: `${OUT}cards-pick-${name}.png` });
    // curse chips
    const chips = await P.locator('header .chips').evaluate((e) => e.textContent);
    if (!/Toll/.test(chips) || !/Camera shy/.test(chips) || !/Local Trains Only/.test(chips)) fail('curse chips: ' + chips);
    // Use now: the Golden Ticket takes 45 min off straight away (its card pops up)
    await dlg.locator('.pick-card').nth(1).getByRole('button', { name: 'Use now' }).click();
    await P.locator('.pop-card').waitFor();
    if (!/Golden Ticket/.test(await P.locator('.pop-card').innerText())) fail('pop');
    await P.locator('.pop-card').getByRole('button', { name: 'OK' }).click();
    let g = await P.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
    if (g.time !== 155) fail('golden ticket time ' + g.time);
    // the second draw: keep the Shield
    await dlg.waitFor();
    if (await dlg.locator('.pc-rare').count()) fail('no rare in the second draw');
    await dlg.locator('.pick-card').nth(1).getByRole('button', { name: 'Keep' }).click();
    await dlg.waitFor({ state: 'detached' });
    await P.locator('.toast', { hasText: 'Shield kept' }).waitFor();
    g = await P.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
    if (g.seekerHand.join() !== 'shield' || g.powerPicks.length) fail('kept: ' + JSON.stringify(g.seekerHand));
    // photos are locked by Camera Shy, the toll doubles the cost
    await P.locator('.cats .cat', { hasText: 'Take a picture' }).click();
    if (!/Locked: Camera Shy, for 2 more questions/.test(await P.locator('.strip').innerText())) fail('camera lock');
    await P.locator('.cats .cat', { hasText: 'Radar' }).click();
    const cost = await P.locator('.strip .tile', { hasText: '25 km' }).locator('.cost').innerText();
    if (cost !== '+40′') fail('toll cost ' + cost);
    await P.locator('.tab', { hasText: 'Powers' }).click();
    await P.screenshot({ path: `${OUT}cards-powers-${name}.png` });
    // the activity log tells the story
    await P.getByRole('button', { name: 'Activity' }).click().catch(() => {});
    const log = await P.locator('.modal.activity').innerText().catch(() => '');
    console.log(name, 'log has pick lines:', /Picked and used Golden Ticket/.test(log), /Picked and kept Shield/.test(log));
    if (log && (!/Picked and used Golden Ticket/.test(log) || !/Picked and kept Shield/.test(log))) fail('log');
    await P.screenshot({ path: `${OUT}cards-log-${name}.png` });
    await ctx.close();
  }
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
