const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [name, vp] of [['desk', { width: 1440, height: 900 }], ['mob', { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: name === 'mob', isMobile: name === 'mob' });
    const P = await ctx.newPage();
    P.on('pageerror', e => errs.push(name + ' ' + e.message)); P.on('console', m => m.type() === 'error' && errs.push(name + ' ' + m.text()));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' }); await P.waitForTimeout(1000);
    if (name === 'desk') {
      await P.mouse.move(80, 860); await P.waitForTimeout(1500);
      console.log('tilt', await P.evaluate(() => { const e = document.querySelector('.ticket.main'); return [e.className, e.style.getPropertyValue('--tx'), e.style.getPropertyValue('--ty')]; }));
      await P.screenshot({ path: `${OUT}tilt-bl.png`, clip: { x: 640, y: 180, width: 800, height: 400 } });
      await P.mouse.move(1400, 40); await P.waitForTimeout(1500);
      await P.screenshot({ path: `${OUT}tilt-tr.png`, clip: { x: 640, y: 180, width: 800, height: 400 } });
    }
    const seen = new Set();
    for (let k = 0; k < 6; k++) { seen.add(await P.evaluate(() => document.querySelector('.unknown svg.on path')?.getAttribute('d')?.slice(0, 12))); await P.waitForTimeout(800); }
    console.log(name, 'motifs seen', seen.size);
    await P.getByRole('button', { name: 'Info' }).click(); await P.waitForTimeout(400);
    await P.screenshot({ path: `${OUT}info-${name}.png` });
    await P.locator('.hx-info:not(.hx-fb)').evaluate(e => e.scrollTop = 9999); await P.waitForTimeout(200);
    await P.screenshot({ path: `${OUT}info-${name}-end.png` });
    await P.keyboard.press('Escape'); await P.waitForTimeout(200);
    console.log(name, 'dialog closed', !(await P.locator('.hx-info:not(.hx-fb)').evaluate(e => e.open)));
    await P.evaluate(() => scrollTo(0, 1e6)); await P.waitForTimeout(300);
    await P.screenshot({ path: `${OUT}foot-${name}.png` });
    console.log(name, 'overflow', await P.evaluate(() => document.documentElement.scrollWidth > innerWidth));
    await ctx.close();
  }
  console.log('errors', errs); await b.close();
})();
