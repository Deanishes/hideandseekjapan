const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
(async () => {
  const b = await chromium.launch();
  for (const [n, vp] of [['desk', { width: 1280, height: 800 }], ['mob', { width: 375, height: 760 }]]) {
    const p = await (await b.newContext({ viewport: vp, deviceScaleFactor: 1 })).newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    await p.screenshot({ path: `${__dirname}/shots/fb-${n}-top.png`, clip: { x: 0, y: 0, width: vp.width, height: 90 } });
    await p.getByRole('button', { name: 'Feedback' }).click();
    await p.waitForTimeout(400);
    await p.screenshot({ path: `${__dirname}/shots/fb-${n}.png` });
    console.log(n, 'overflow', await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'links', await p.locator('dialog.hx-fb a').evaluateAll((a) => a.map((x) => x.href)));
    await p.keyboard.press('Escape');
    await p.goto('http://localhost:4173/#vs', { waitUntil: 'networkidle' }).catch(() => {});
    console.log('errors', errs);
  }
  await b.close();
})();
