// Daily start cities and the home page copy: the headline rolls through the cities and settles on today's
// (still with reduced motion), the ticket says where today starts, #5 starts in Hiroshima (countdown and map),
// the archive shows each day's city, the streak looks like the header buttons, practice has no Resume and
// asks before you leave a run, and the About text is the new copy.
const { chromium } = require('playwright');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const fail = (m) => { throw new Error(m); };
const jst = (off = 0) => new Date(Date.now() + 9 * 3600e3 + off * 86400e3).toISOString().slice(0, 10);

(async () => {
  const b = await chromium.launch();
  const errs = [];
  for (const [name, vp, reduced] of [['mob', { width: 390, height: 844 }, false], ['desk', { width: 1440, height: 900 }, false], ['still', { width: 390, height: 844 }, true]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await ctx.addInitScript(([t, y]) => {
      try {
        localStorage.setItem('hsj:tutorial:hidden', '1');
        // a two-day streak, so the pill shows
        if (!localStorage.getItem('hsj:daily')) localStorage.setItem('hsj:daily', JSON.stringify({ [t]: { found: true, final: 300, medal: 'bronze', asks: 3, rides: 2 }, [y]: { found: true, final: 280, medal: 'bronze', asks: 3, rides: 2 } }));
      } catch {}
    }, [jst(), jst(-1)]);
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    await P.goto('http://localhost:4173/', { waitUntil: 'networkidle' });

    // the headline starts on today's city, then keeps looping through every city, one every ~2 s
    // (the accessible name is always today's); with reduced motion it stays on today's
    const h1 = P.locator('#hx-c-title');
    const name0 = () => P.locator('.city-roll .cr-name').innerText();
    const todayCity = await P.locator('.city-roll .cr-label').innerText();
    const first = await name0();
    const ticketFrom = await P.locator('.ticket.main .stop:not(.to) .en').innerText();
    if (first !== todayCity) fail(`${name}: starts on ${first}, today is ${todayCity}`);
    const label = await h1.evaluate((e) => e.textContent.replace(/\s+/g, ' '));
    if (!label.startsWith('It’s time to seek, your ticket starts in ')) fail('headline text: ' + label);
    if (jst() === '2026-12-04' && (todayCity !== 'Tokyo' || ticketFrom !== 'Tokyo')) fail('#11 starts in Tokyo');
    const seq = [first];
    const t0 = Date.now();
    const wait = reduced ? 5000 : 26000;
    while (Date.now() - t0 < wait) { const n = await name0(); if (n !== seq.at(-1)) seq.push(n); await P.waitForTimeout(150); }
    const per = (Date.now() - t0) / Math.max(1, seq.length - 1);
    console.log(name, 'rolled', seq.join(' → '), '| ms per city', Math.round(per), '| ticket from', ticketFrom);
    if (reduced) { if (seq.length !== 1) fail('moves with reduced motion'); }
    else {
      if (per < 1800) fail(name + ': rolling too fast');
      if (new Set(seq).size < 11) fail(name + ': did not loop through every city');
      if (seq.length < 12 || seq.at(-1) === undefined) fail(name + ': stopped rolling');
    }
    // the headline does not move while it rolls
    const hb = await h1.boundingBox();
    await P.evaluate(() => new Promise((r) => setTimeout(r, 9200)));
    const hb2 = await h1.boundingBox();
    if (!reduced && (await name0()) === seq.at(-1) && (await P.waitForTimeout(2500), await name0()) === seq.at(-1)) fail(name + ': stopped rolling');
    if (Math.abs(hb.height - hb2.height) > 1) fail(name + ': headline height changes while rolling');

    // streak: as tall and as round as the buttons next to it, brand yellow, no border
    const pill = await P.evaluate(() => {
      const s = document.querySelector('.hx-streak'), btn = document.querySelector('.hx-top .row .btn');
      const a = getComputedStyle(s), c = getComputedStyle(btn);
      return { h: s.getBoundingClientRect().height, bh: btn.getBoundingClientRect().height, r: a.borderTopLeftRadius, br: c.borderTopLeftRadius, bg: a.backgroundColor, bw: a.borderTopWidth };
    });
    console.log(name, 'streak', JSON.stringify(pill));
    if (Math.abs(pill.h - pill.bh) > 1 || pill.r !== pill.br || pill.bg !== 'rgb(228, 242, 34)' || pill.bw !== '0px') fail('streak pill');
    await P.screenshot({ path: `${OUT}start-home-${name}.png` });

    // copy
    const more = await P.locator('.hx-c-more').innerText();
    if (!more.includes('Hide from your friend(s), taking it in turns to hide in locations across Japan. Win by hiding for the longest')) fail('multiplayer copy');
    if (!more.includes('Practice from a random starting location. Easy hides in big stations, where hard can be anywhere across Japan')) fail('practice copy');
    if (/Tokyo/.test(await P.locator('.hx-c-arch .arch-head').innerText())) fail('archive still says Tokyo');

    // archive: each day's city
    if (name !== 'still') {
      await P.getByRole('button', { name: /^Show \d+ more/ }).click().catch(() => {});
      const s5 = P.locator('.stub', { hasText: '#5' });
      const t5 = await s5.innerText();
      if (!/Hiroshima/.test(t5) || !/Osaka/.test(await P.locator('.stub', { hasText: '#3' }).innerText()) || !/Sendai/.test(await P.locator('.stub', { hasText: '#4' }).innerText())) fail('archive cities: ' + t5);
      if (!/Tokyo/.test(await P.locator('.stub', { hasText: '#6' }).innerText())) fail('#6 should say Tokyo');
      await P.screenshot({ path: `${OUT}start-archive-${name}.png`, fullPage: false });
      await s5.click();
      const cd = P.locator('.cd-from');
      await cd.waitFor();
      const cdt = await cd.innerText();
      console.log(name, '#5 countdown:', cdt);
      if (!/Hiroshima/.test(cdt) || !/広島/.test(cdt)) fail('#5 countdown does not depart from Hiroshima');
      await P.waitForTimeout(1200);
      await P.screenshot({ path: `${OUT}start-cd-${name}.png` });
      await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 });
      const g = await P.evaluate(() => JSON.parse(localStorage.getItem('hsj:game:daily:2026-11-28')));
      const here = await P.locator('.focus, .hud').first().innerText().catch(() => '');
      console.log(name, '#5 start id', g.start, 'here', g.here);
      if (g.start !== 7052 || g.here !== 7052) fail('#5 should start at Hiroshima (7052)');
      await P.waitForTimeout(800);
      await P.screenshot({ path: `${OUT}start-game5-${name}.png` });
      await P.getByRole('button', { name: 'Back to start' }).click();
      // a daily leaves straight away (it is saved)
      await P.locator('#hx-c-title').waitFor();
    }

    // practice: no Resume, and leaving a run asks first
    await P.getByRole('button', { name: /^Medium$/ }).click();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
    await P.locator('.strip .tile').first().waitFor();
    await P.getByRole('button', { name: 'Back to start' }).click();
    const dlg = P.getByRole('alertdialog', { name: 'Exit practice?' });
    await dlg.waitFor();
    if (!/Are you sure you want to exit the practice session\?/.test(await dlg.innerText())) fail('exit text');
    await P.waitForTimeout(300);
    await P.screenshot({ path: `${OUT}start-practice-exit-${name}.png` });
    await dlg.getByRole('button', { name: 'Keep playing' }).click();
    if (await dlg.count()) fail('Keep playing did not close');
    if (!(await P.locator('.strip .tile').count())) fail('Keep playing left the game');
    await P.getByRole('button', { name: 'Back to start' }).click();
    await dlg.getByRole('button', { name: 'Exit' }).click();
    await P.locator('#hx-c-title').waitFor();
    if (await P.locator('.hx-c-more').getByRole('button', { name: /Resume/ }).count()) fail('practice Resume still shown');
    if (await P.evaluate(() => localStorage.getItem('hsj:game:practice'))) fail('practice run still saved');

    // About
    await P.getByRole('button', { name: 'Info' }).click();
    const about = await P.locator('.hx-info[open]').innerText();
    for (const t of ['someone hides at one of near 9000 stations. You ask questions, ask for pictures, and ride trains to narrow it down',
      'inspired from over a decade of travelling around Japan and the game format within Jet Lag: The Game, adapted for one player against the clock, or up to eight friends online.',
      'Built by hand (Loljks). It’s with Claude Code, JTG Rule Inspiration, and personal graphic design.']) if (!about.includes(t)) fail('about text missing: ' + t);
    await P.screenshot({ path: `${OUT}start-about-${name}.png` });
    await ctx.close();
  }
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
