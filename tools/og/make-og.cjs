// Makes the link-preview image (web/public/og-image.jpg, 1200×630): the home page on a laptop and a phone,
// with the Daily Ticket logo, on the site's dark colours. Needs `vite preview` on :4173 (run-all.sh starts it).
//   node tools/og/make-og.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '../..');
const OUT = path.join(ROOT, 'web/public/og-image.jpg');
const URL = process.env.OG_URL || 'http://localhost:4173/';

(async () => {
  const b = await chromium.launch();
  const shot = async (vp, mobile) => {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.addInitScript(() => { try { localStorage.setItem('hsj:tutorial:hidden', '1'); localStorage.setItem('hsj:theme', 'light'); } catch {} });
    const p = await ctx.newPage();
    await p.goto(URL, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(800);
    const buf = await p.screenshot({ type: 'jpeg', quality: 92 });
    await ctx.close();
    return 'data:image/jpeg;base64,' + buf.toString('base64');
  };
  const desk = await shot({ width: 1440, height: 900 }, false);
  const phone = await shot({ width: 390, height: 844 }, true);
  const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'web/public/logo-daily-ticket-black.png')).toString('base64');

  const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body { position: relative; background: #141312; color: #f2f0ec; font-family: Inter, system-ui, sans-serif; font-weight: 400; }
  .copy { position: absolute; left: 64px; top: 64px; width: 470px; }
  /* the black logo turned into a yellow ticket with dark letters */
  .logo { width: 300px; height: auto; display: block; filter: url(#ticket); }
  h1 { margin: 40px 0 0; font-size: 58px; line-height: 1.04; letter-spacing: -0.03em; font-weight: 400; }
  p { margin: 20px 0 0; font-size: 21px; line-height: 1.45; color: #b9b7b3; }
  .url { position: absolute; left: 64px; bottom: 56px; font-size: 20px; color: #e4f222; letter-spacing: 0.01em; }
  .laptop { position: absolute; left: 540px; top: 118px; width: 640px; }
  .lid { background: #2a2927; border: 1px solid #3a3937; border-radius: 16px 16px 4px 4px; padding: 14px 14px 18px; }
  .lid img { display: block; width: 100%; border-radius: 4px; }
  .base { height: 16px; margin: 0 -34px; background: #3a3937; border-radius: 0 0 14px 14px; position: relative; }
  .base::after { content: ''; position: absolute; left: 50%; top: 0; width: 110px; height: 6px; margin-left: -55px; background: #2a2927; border-radius: 0 0 6px 6px; }
  .phone { position: absolute; left: 1010px; top: 196px; width: 168px; padding: 7px; background: #0c0a08; border: 2px solid #3a3937; border-radius: 26px; }
  .phone img { display: block; width: 100%; border-radius: 20px; }
</style></head><body>
<svg width="0" height="0" style="position:absolute"><filter id="ticket" color-interpolation-filters="sRGB">
  <feColorMatrix type="matrix" values="-0.816 0 0 0 0.894  -0.874 0 0 0 0.949  -0.062 0 0 0 0.133  0 0 0 1 0"/>
</filter></svg>
<div class="copy">
  <img class="logo" src="${logo}" alt="">
  <h1>Hide and Seek<br>in Japan</h1>
  <p>A new hider every day, somewhere on Japan’s railways. Ask questions, ride the network and find them.</p>
</div>
<div class="url">hideandseekjapan.com</div>
<div class="laptop"><div class="lid"><img src="${desk}" alt=""></div><div class="base"></div></div>
<div class="phone"><img src="${phone}" alt=""></div>
</body></html>`;
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  await p.screenshot({ path: OUT, type: 'jpeg', quality: 88 });
  console.log('wrote', OUT, fs.statSync(OUT).size, 'bytes');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
