// Phone layout of the game screen: the dock never scrolls up and down, the tabs are even,
// the zoom buttons sit in line above the side buttons without touching them, and the ride card
// is compact with the journey folded behind "Show detailed journey". Desktop keeps the full journey.
const { chromium } = require('playwright');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const fail = (m) => { throw new Error(m); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [name, vp, phone] of [['390', { width: 390, height: 844 }, true], ['375', { width: 375, height: 667 }, true], ['desk', { width: 1440, height: 900 }, false]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.addInitScript(() => { try { localStorage.setItem('hsj:tutorial:hidden', '1'); } catch {} });
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    // through the home page first: its styles must not leak into the game
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    await P.getByRole('button', { name: /Today’s Game|Resume/ }).first().click();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await P.locator('.strip .tile').first().waitFor();
    await P.waitForTimeout(600);

    const check = async (where) => {
      const r = await P.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const dock = box(document.querySelector('.dock'));
        const strip = document.querySelector('.strip');
        const tiles = [...strip.querySelectorAll('.tile')].slice(0, 3);
        return {
          scrollY: strip.scrollHeight - strip.clientHeight,
          clipped: tiles.filter((t) => t.scrollHeight > t.clientHeight + 1 || box(t).bottom > dock.bottom + 0.5).length,
        };
      });
      console.log(name, where, JSON.stringify(r));
      if (r.scrollY > 0) fail(`${name} ${where}: the tile row scrolls up and down`);
      if (r.clipped) fail(`${name} ${where}: ${r.clipped} tile(s) cut off`);
    };
    await check('ask');

    const lay = await P.evaluate(() => {
      const box = (s) => { const e = document.querySelector(s); return e && e.getBoundingClientRect(); };
      const tabs = [...document.querySelectorAll('.tabs .tab')].map((t) => Math.round(t.getBoundingClientRect().width));
      const zoom = box('.maplibregl-ctrl-top-right .maplibregl-ctrl-group');
      const side = box('.map-side');
      return { tabs, gap: Math.round(side.top - zoom.bottom), zoomW: Math.round(zoom.width), sideW: Math.round(box('.map-side .note-btn').width), right: Math.round(innerWidth - zoom.right) + '/' + Math.round(innerWidth - side.right) };
    });
    console.log(name, 'layout', JSON.stringify(lay));
    if (Math.max(...lay.tabs) - Math.min(...lay.tabs) > 2) fail(name + ': tabs are not even');
    if (lay.gap < 6) fail(name + ': zoom buttons touch the side buttons');
    if (phone && Math.abs(lay.zoomW - lay.sideW) > 2) fail(name + ': zoom buttons not as wide as the side buttons');
    await P.screenshot({ path: `${OUT}mobile-ask-${name}.png` });

    // ride card
    await P.getByRole('tab', { name: 'Ride' }).click();
    await P.locator('.tile.dest').first().click();
    await P.locator('.focus .ride-actions').waitFor();
    await P.waitForTimeout(400);
    await check('ride');
    const legsShown = () => P.locator('.focus .legs').isVisible();
    const toggle = P.getByRole('button', { name: /Show detailed journey/ });
    if (phone) {
      if (await legsShown()) fail(name + ': journey not folded on a phone');
      const h = await P.locator('.focus').evaluate((e) => Math.round(e.getBoundingClientRect().height));
      console.log(name, 'ride card height', h);
      if (h > 200) fail(name + ': ride card too tall');
      await P.screenshot({ path: `${OUT}mobile-ride-${name}.png` });
      await toggle.click();
      if (!(await legsShown())) fail(name + ': journey did not open');
      await P.getByRole('button', { name: /Hide journey/ }).waitFor();
      await P.screenshot({ path: `${OUT}mobile-ride-open-${name}.png` });
    } else {
      if (!(await legsShown())) fail('desktop: journey should stay visible');
      if (await toggle.isVisible()) fail('desktop: no journey button needed');
      await P.screenshot({ path: `${OUT}mobile-ride-${name}.png` });
    }
    await ctx.close();
  }
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
