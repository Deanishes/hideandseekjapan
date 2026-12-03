const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [name, vp] of [['desk', { width: 1440, height: 900 }], ['mob', { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem('hsj:daily', JSON.stringify({
      '2026-12-01': { dateKey: '2026-12-01', final: 412, found: true, asks: 9, rides: 5, station: 'x' },
      '2026-11-28': { dateKey: '2026-11-28', final: 655, found: true, asks: 12, rides: 7, station: 'x' },
      '2026-11-26': { dateKey: '2026-11-26', final: 390, found: true, asks: 8, rides: 4, station: 'x' } })); } catch {} });
    const P = await ctx.newPage();
    P.on('pageerror', e => errs.push(name + ' ' + e.message)); P.on('console', m => m.type() === 'error' && errs.push(name + ' ' + m.text()));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' }); await P.waitForTimeout(1500);
    await P.screenshot({ path: `${OUT}final-${name}.png` });
    await P.screenshot({ path: `${OUT}final-${name}-full.png`, fullPage: true });
    const rows = await P.locator('.stub').count();
    await P.locator('.hx-c-arch .more').click(); await P.waitForTimeout(300);
    const rows2 = await P.locator('.stub').count();
    await P.locator('.hx-c-arch').screenshot({ path: `${OUT}final-${name}-arch-open.png` });
    const ov = await P.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    console.log(name, 'rows', rows, '->', rows2, 'overflow', ov);
    await ctx.close();
  }
  console.log('errors', errs); await b.close();
})();
