// The result comes first (and a tapped effect chip explains itself): a curse set off by a question shows under the answer ("Then…"), not as a pop-up
// over it; the ride it slows says so; a power reward waits behind "Pick your power" until the answer is read.
const { chromium } = require('playwright');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const fail = (m) => { throw new Error(m); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [name, vp] of [['mob', { width: 390, height: 844 }], ['desk', { width: 1440, height: 900 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem('hsj:tutorial:hidden', '1'); } catch {} });
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    // daily #7: its first Region question sets off a Cancelled train
    await P.getByRole('button', { name: /^Show \d+ more/ }).click().catch(() => {});
    await P.locator('.stub', { hasText: '#7' }).click();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 20000 });
    await P.locator('.cats .cat', { hasText: 'Same as mine' }).click();
    await P.locator('.strip .tile', { hasText: 'Region' }).click();
    await P.locator('.focus .btn.primary').first().click();
    await P.locator('.focus .answer-a').waitFor();
    await P.waitForTimeout(800);
    if (await P.locator('.pop-card').count()) fail('a curse still pops up over the answer');
    const then = await P.locator('.focus .after').innerText();
    console.log(name, 'then:', then.replace(/\n+/g, ' | '));
    if (!/The hider played Cancelled train: your next ride takes 45 min longer/.test(then)) fail('no curse under the answer');
    if (!/^No|^Yes/.test(await P.locator('.focus .answer-a').innerText())) fail('answer not shown');
    await P.screenshot({ path: `${OUT}result-curse-${name}.png` });
    // the ride it slows says so
    await P.locator('.focus .x').click();
    // the curse chip in the top bar explains itself when tapped
    await P.locator('header .fx.bad').first().click();
    await P.locator('.toast', { hasText: 'Cancelled train: your next ride takes 45 min longer.' }).waitFor();
    await P.screenshot({ path: `${OUT}result-chip-${name}.png` });
    await P.locator('.tab', { hasText: 'Ride' }).click();
    await P.locator('.tile.dest').nth(3).click();
    await P.locator('.focus .btn.primary').first().click();
    const toast = P.locator('.toast', { hasText: 'nobody here' });
    await toast.waitFor({ timeout: 20000 });
    const tt = await toast.innerText();
    console.log(name, 'ride toast:', tt);
    if (!/\+45 min from Cancelled train/.test(tt)) fail('ride toast does not name the curse');

    // a power reward: the picker waits for the answer to be read
    await P.getByRole('button', { name: 'Back to start' }).click();
    await P.locator('#hx-c-title').waitFor();
    await P.evaluate(() => {
      const k = 'hsj:game:daily:2026-11-30';
      const g = JSON.parse(localStorage.getItem(k));
      const keep = g.candidates.slice(0, 700);
      if (!keep.includes(g.hide)) keep.push(g.hide);
      g.candidates = keep; g.powersOn = true; g.curse = null;
      localStorage.setItem(k, JSON.stringify(g));
    });
    await P.getByRole('button', { name: /^Show \d+ more/ }).click().catch(() => {});
    await P.locator('.stub', { hasText: '#7' }).click();
    await P.locator('.strip .tile').first().waitFor();
    let got = false;
    for (const cat of ['Radar', 'Same as mine', 'Closer than me', 'Transit']) {
      await P.locator('.cats .cat', { hasText: cat }).click();
      const n = await P.locator('.strip .tile:not(.dim)').count();
      for (let i = 0; i < n && !got; i++) {
        await P.locator('.strip .tile:not(.dim)').first().click();
        await P.locator('.focus .btn.primary').first().click();
        await P.locator('.focus .answer-a').waitFor();
        await P.waitForTimeout(700);
        if (await P.locator('.pop-card').count()) await P.locator('.pop-card').getByRole('button', { name: 'OK' }).click();
        if (await P.locator('.focus .reward').count()) { got = true; break; }
        await P.locator('.focus .x').click();
      }
      if (got) break;
    }
    if (!got) fail('no reward earned');
    const dlg = P.getByRole('dialog', { name: 'Pick a power' });
    if (await dlg.count()) fail('the picker covers the answer');
    await P.screenshot({ path: `${OUT}result-reward-${name}.png` });
    await P.locator('.focus .reward').getByRole('button', { name: 'Pick your power' }).click();
    await dlg.waitFor();
    await dlg.getByRole('button', { name: 'Take neither' }).click();
    await dlg.waitFor({ state: 'detached' });
    await ctx.close();
  }
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
