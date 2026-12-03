const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
(async () => {
  const b = await chromium.launch();
  for (const [mode, rm] of [['normal', 'no-preference'], ['reduced', 'reduce']]) {
    for (const [n, vp] of [['mob', { width: 390, height: 844 }], ['desk', { width: 1280, height: 800 }]]) {
      const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1, reducedMotion: rm });
      const p = await ctx.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
      await p.getByRole('button', { name: /Start the hunt/ }).click();
      await p.locator('.cd').waitFor();
      const t0 = Date.now();
      for (const t of [30, 200, 1080, 1180, 1280, 3000, 5200, 5720, 5800, 5880, 5960, 6300]) {
        const w = t - (Date.now() - t0); if (w > 0) await p.waitForTimeout(w);
        await p.screenshot({ path: `${__dirname}/shots/countdown-${mode}-${n}-${String(t).padStart(4, '0')}.png` });
      }
      console.log(mode, n, 'cd gone', await p.locator('.cd').count() === 0, 'tutorial', await p.locator('.tut').count(), 'errors', errs);
      await ctx.close();
    }
  }
  await b.close();
})();
