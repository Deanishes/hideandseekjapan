// Single-player turn timer (shortened with ?turn=8, localhost only) and the game sounds:
// countdown ticks, the train on a ride, the timer ticks and the +1 h penalty; with Sound off, nothing plays.
const { chromium } = require('playwright');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const fail = (m) => { throw new Error(m); };
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

async function clearPops(P) {
  for (let i = 0; i < 8; i++) {
    await P.waitForTimeout(300);
    const ok = P.locator('.pop-wrap .btn, .overlay .btn.block').first();
    if (!(await ok.count())) break;
    await ok.click().catch(() => {});
  }
}

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [name, vp, sound] of [['mob', { width: 390, height: 844 }, true], ['desk', { width: 1440, height: 900 }, true], ['mute', { width: 390, height: 844 }, false]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
    await ctx.addInitScript((sound) => {
      try {
        localStorage.setItem('hsj:tutorial:hidden', '1');
        if (!sound) localStorage.setItem('hsj:sound', '0');
      } catch {}
      // count every sound: oscillators (chimes, ticks, answers) and noise sources (the train)
      window.__osc = 0; window.__noise = 0;
      const C = window.AudioContext;
      const o = C.prototype.createOscillator, n = C.prototype.createBufferSource;
      C.prototype.createOscillator = function () { window.__osc++; return o.call(this); };
      C.prototype.createBufferSource = function () { window.__noise++; return n.call(this); };
    }, sound);
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    await P.goto('http://localhost:4173/?turn=8', { waitUntil: 'networkidle' });
    await P.getByRole('button', { name: /Today’s Game/ }).click();
    await P.locator('.cd').waitFor();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 });
    const cdNotes = await P.evaluate(() => window.__osc);
    console.log(name, 'countdown notes', cdNotes);
    if (sound && cdNotes < 3) fail('no countdown ticks');

    // the clock is in the top bar and runs
    const clock = P.locator('.turn-clock');
    await clock.waitFor();
    const t1 = await clock.innerText();
    await P.waitForTimeout(2200);
    const t2 = await clock.innerText();
    console.log(name, 'clock', t1.replace(/\s+/g, ' '), '→', t2.replace(/\s+/g, ' '));
    if (t1 === t2) fail('turn clock does not run');
    await P.screenshot({ path: `${OUT}solo-clock-${name}.png` });

    // run out: +60 min, a toast, a new turn
    const key = 'hsj:game:daily:' + today();
    const before = await P.evaluate((k) => JSON.parse(localStorage.getItem(k)).time, key);
    await P.locator('.toast', { hasText: /Turn timer ran out/ }).waitFor({ timeout: 15000 });
    await P.screenshot({ path: `${OUT}solo-timeout-${name}.png` });
    const after = await P.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
    console.log(name, 'time', before, '→', after.time, 'log', after.log.at(-1));
    if (after.time - before !== 60 || after.log.at(-1).t !== 'timeout') fail('no 1 h penalty');
    const saved = await P.evaluate((k) => localStorage.getItem('hsj:turn:' + k.replace('hsj:game:', '')), key);
    if (!saved) fail('turn timer not saved');
    await clearPops(P);

    // a ride: the train plays, the clock starts again
    await P.getByRole('tab', { name: 'Ride' }).click();
    await P.locator('.tile.dest').first().click();
    await P.waitForFunction(() => /0:0[1-4]/.test(document.querySelector('.turn-clock').textContent), null, { timeout: 15000 });
    const noise0 = await P.evaluate(() => window.__noise);
    await P.getByRole('button', { name: /^Ride ·/ }).click();
    await P.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).log.some((l) => l.t === 'ride'), key, { timeout: 5000 });
    await P.waitForTimeout(300);
    const noise1 = await P.evaluate(() => window.__noise);
    console.log(name, 'noise sources on the ride', noise1 - noise0);
    if (sound && noise1 - noise0 < 2) fail('no train sound');
    const t3 = await clock.innerText();
    await P.screenshot({ path: `${OUT}solo-ride-${name}.png` });
    console.log(name, 'after ride', t3.replace(/\s+/g, ' '));
    if (!/0:0[5-8]/.test(t3)) fail('clock did not restart after the ride');
    await P.waitForTimeout(3000);
    if (!sound && (await P.evaluate(() => window.__osc + window.__noise))) fail('sound played while Sound is off');
    await ctx.close();
  }
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
