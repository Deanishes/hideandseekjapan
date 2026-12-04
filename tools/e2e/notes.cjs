const { chromium } = require('playwright');
require('fs').mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
(async () => {
  const b = await chromium.launch(); const errs = [];
  for (const [name, vp, touch] of [['desk', { width: 1280, height: 820 }], ['mob', { width: 390, height: 844 }, 1]]) {
    const P = await (await b.newContext({ viewport: vp, hasTouch: !!touch, deviceScaleFactor: 2 })).newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message)); P.on('console', (m) => m.type() === 'error' && errs.push(name + ' ' + m.text()));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
    await P.getByRole('button', { name: /Today’s Game|Resume/ }).click();
    await P.locator('.hud').waitFor(); await P.waitForTimeout(2500);
    for (let i = 0; i < 6 && await P.locator('.overlay').count(); i++) { const x = P.getByRole('button', { name: /Got it|Let.s go|Start/ }).first(); if (await x.count()) await x.click(); await P.waitForTimeout(200); }
    await P.locator('.note-btn:not(.tut-btn):not(.act-btn):not(.set-btn):not(.ping-btn):not(.giveup-btn)').click();
    await P.screenshot({ path: OUT + `note-placing-${name}.png` });
    const box = await P.locator('.map').boundingBox();
    const at = { x: box.width * 0.62, y: box.height * 0.33 };
    if (touch) await P.touchscreen.tap(at.x, at.y); else await P.mouse.click(at.x, at.y);
    await P.locator('.note-card').waitFor({ timeout: 5000 });
    await P.locator('#nt-x').fill('Hider said yes to the sea question. Try the coast next.');
    await P.screenshot({ path: OUT + `note-dialog-${name}.png` });
    await P.getByRole('button', { name: 'Save note' }).click();
    await P.waitForTimeout(400);
    console.log(name, 'pins', await P.locator('.note-pin').count(), 'dialog', await P.locator('.note-card').count());
    await P.screenshot({ path: OUT + `note-pin-${name}.png` });
    await P.reload({ waitUntil: 'networkidle' }); if (await P.getByRole('button', { name: /Today’s Game|Resume/ }).count()) await P.getByRole('button', { name: /Today’s Game|Resume/ }).click(); await P.waitForTimeout(2500);
    console.log(name, 'pins after reload', await P.locator('.note-pin').count());
    await P.locator('.note-pin').first().click();
    console.log(name, 'reopened text:', await P.locator('#nt-x').inputValue());
    await P.getByRole('button', { name: 'Delete' }).click(); await P.waitForTimeout(300);
    console.log(name, 'pins after delete', await P.locator('.note-pin').count());
    // empty note is dropped on close
    await P.locator('.note-btn:not(.tut-btn):not(.act-btn):not(.set-btn):not(.ping-btn):not(.giveup-btn)').click();
    if (touch) await P.touchscreen.tap(at.x, at.y); else await P.mouse.click(at.x, at.y);
    await P.locator('.note-card').waitFor(); await P.keyboard.press('Escape'); await P.waitForTimeout(300);
    console.log(name, 'pins after empty+escape', await P.locator('.note-pin').count());
    await P.close();
  }
  console.log('errors', errs); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
