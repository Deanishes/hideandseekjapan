// Share card, today's board, hider personality and regional chimes, on a fixed date
// (6 Dec 2026, a day with a personality). The board uses the local relay only.
const { chromium } = require('playwright');
const mqtt = require(__dirname + '/../../web/node_modules/mqtt');
const fs = require('fs');
fs.mkdirSync(__dirname + '/shots', { recursive: true });
const OUT = __dirname + '/shots/';
const URL = 'http://localhost:4173/?broker=ws://localhost:8883';
const DATE = '2026-12-06';
const fail = (m) => { throw new Error(m); };
// close card pop-ups (curses, vetoes) and first-time explanations
async function clearPops(P) {
  for (let i = 0; i < 8; i++) {
    await P.waitForTimeout(400);
    const ok = P.locator('.pop-wrap .btn, .overlay .btn.block').first();
    if (!(await ok.count())) break;
    await ok.click().catch(() => {});
  }
}

function publishRetained(entries) {
  return new Promise((res, rej) => {
    const c = mqtt.connect('ws://localhost:8883');
    c.on('error', rej);
    c.on('connect', async () => {
      for (const [id, body] of entries) await new Promise((r) => c.publish(`hide-and-seek-japan/v1/board/${DATE}/${id}`, body, { qos: 1, retain: true }, r));
      c.end(false, {}, res);
    });
  });
}

(async () => {
  const b = await chromium.launch();
  const errs = [];
  // clear the board for the day, then put other players (and junk) on it
  const others = [
    ['p_other01', JSON.stringify({ id: 'p_other01', name: 'Aki', color: '#3fa9f5', final: 200, asks: 6, rides: 3, at: 1 })],
    ['p_other02', JSON.stringify({ id: 'p_other02', name: 'Ben', color: '#2fd18b', final: 4000, asks: 30, rides: 20, at: 2 })],
    ['p_other03', JSON.stringify({ id: 'p_other03', name: 'Cat', color: '#ff7ac6', final: 3999, asks: 28, rides: 18, at: 3 })],
    // junk: too fast, wrong id, bad JSON, a bidi-override name that is far too long
    ['p_junk001', JSON.stringify({ id: 'p_junk001', name: 'Speedy', final: 3, asks: 1, rides: 1, at: 4 })],
    ['p_junk002', JSON.stringify({ id: 'p_someone', name: 'Imposter', final: 500, asks: 1, rides: 1, at: 5 })],
    ['p_junk003', '{not json'],
    ['p_junk004', JSON.stringify({ id: 'p_junk004', name: '‮evil<b>name</b> that goes on and on and on', color: 'url(x)', final: 3000, asks: 9, rides: 4, at: 6 })],
  ];
  // and an owner's removal marker: Cat's post is hidden
  others.push(['p_other03', JSON.stringify({ id: 'p_other03', gone: true, at: 10 })]);
  await publishRetained([['p_tester1', ''], ...others.map(([id]) => [id, '']), ...others]);

  for (const [name, vp] of [['mob', { width: 390, height: 844 }], ['desk', { width: 1440, height: 900 }]]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:4173' });
    await ctx.clock.setFixedTime(new Date(DATE + 'T03:00:00Z'));
    // the phone has no name yet (its entry goes on as "Unknown"); the desktop already has one
    await ctx.addInitScript((nm) => {
      try {
        localStorage.setItem('hsj:tutorial:hidden', '1');
        if (!localStorage.getItem('hsj:me')) localStorage.setItem('hsj:me', JSON.stringify({ id: 'p_tester1', name: nm, color: '#ff6b4a' }));
      } catch {}
      // count the notes of every chime
      window.__notes = [];
      const C = window.AudioContext;
      const orig = C.prototype.createOscillator;
      C.prototype.createOscillator = function () {
        const o = orig.call(this);
        const set = o.frequency.setValueAtTime.bind(o.frequency);
        o.frequency.setValueAtTime = (v, t) => { window.__notes.push(Math.round(v)); return set(v, t); };
        return o;
      };
    }, name === 'mob' ? '' : 'Tester');
    // the station photo at the end: Wikidata and Commons answered locally, with a picture made here
    const jpeg = await (async () => {
      const t = await ctx.newPage();
      await t.setViewportSize({ width: 960, height: 540 });
      await t.setContent('<body style="margin:0;background:linear-gradient(135deg,#2a6f97,#e4f222)"><h1 style="font:400 90px sans-serif;color:#fff;margin:180px 60px">TEST STATION</h1></body>');
      const b = await t.screenshot({ type: 'jpeg' });
      await t.close();
      return b;
    })();
    let photoAsked = 0;
    await ctx.route('https://query.wikidata.org/**', (r) => { photoAsked++; r.fulfill({ contentType: 'application/sparql-results+json', body: JSON.stringify({ results: { bindings: [{ img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Test%20station.jpg' }, label: { value: 'x' } }] } }) }); });
    await ctx.route('https://commons.wikimedia.org/w/api.php**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ query: { pages: { 1: { title: 'File:Test station.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/test-station.jpg', url: 'https://upload.wikimedia.org/test-station.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test_station.jpg', mime: 'image/jpeg', width: 960, height: 540, extmetadata: { Artist: { value: 'Test Author' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] } } } }) }));
    await ctx.route('https://upload.wikimedia.org/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: jpeg }));
    const P = await ctx.newPage();
    P.on('pageerror', (e) => errs.push(name + ' ' + e.message));
    P.on('console', (m) => m.type() === 'error' && !/WebSocket|ERR_/.test(m.text()) && errs.push(name + ' ' + m.text()));
    await P.goto(URL, { waitUntil: 'networkidle' });
    // home: today's hider on the ticket
    const pl = await P.locator('.t-persona').innerText();
    console.log(name, 'ticket:', pl.replace(/\n/g, ' '));
    if (!/Today’s hider: The /.test(pl)) fail('no personality on the ticket');
    await P.locator('.ticket.main').screenshot({ path: `${OUT}feat-ticket-${name}.png` });
    await P.screenshot({ path: `${OUT}feat-home-${name}.png` });

    // the leaderboard on the home page is locked until today's game is over
    await P.getByRole('button', { name: /^Leaderboard$/ }).click();
    const locked = await P.locator('.home-board').innerText();
    if (!/Complete today’s game to see today’s leaderboard/.test(locked) || (await P.locator('.lb-list').count())) fail('home leaderboard not locked');
    await P.waitForTimeout(500);
    await P.screenshot({ path: `${OUT}feat-home-locked-${name}.png` });
    await P.getByRole('button', { name: /^OK$/ }).click();
    if (await P.locator('.home-board').count()) fail('locked pop-up did not close');

    // play today's game
    await P.getByRole('button', { name: /Today’s Game/ }).click();
    await P.locator('.cd').waitFor();
    await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 });
    // the personality chip opens its clue
    await P.locator('.fx.persona').click();
    await P.locator('.persona-clue').waitFor();
    await P.screenshot({ path: `${OUT}feat-clue-${name}.png` });
    await P.locator('.persona-clue .x').click();
    // two questions (for the squares on the ticket)
    for (let q = 0; q < 2; q++) {
      // any question that can be asked now (a curse may lock a category)
      for (let c = 0; c < 6 && !(await P.locator('.strip .tile:not(.dim)').count()); c++) await P.locator('.cat').nth(c).click();
      await P.locator('.strip .tile:not(.dim)').first().click();
      await P.getByRole('button', { name: /^Ask ·/ }).click();
      await P.locator('.answer-a').waitFor();
      await clearPops(P);
      if (await P.locator('.focus .x').count()) await P.locator('.focus .x').first().click();
    }
    // ride somewhere else first: a regional chime, and no trivia card
    const g = await P.evaluate((d) => JSON.parse(localStorage.getItem('hsj:game:daily:' + d)), DATE);
    if (!g.persona) fail('no personality in the saved game');
    const stations = await P.evaluate(async () => (await (await fetch('data/stations.json')).json()).map((s) => ({ id: s.id, en: s.en, ja: s.ja })));
    const hideSt = stations.find((s) => s.id === g.hide);
    console.log(name, 'persona', g.persona, 'hide', hideSt.en);
    await clearPops(P);
    await P.getByRole('tab', { name: 'Ride' }).click();
    let first = P.locator('.tile.dest').first();
    if ((await first.innerText()).includes(hideSt.en)) first = P.locator('.tile.dest').nth(1);
    await first.click();
    await P.evaluate(() => { window.__notes = []; });
    await P.getByRole('button', { name: /^Ride ·/ }).click();
    await P.waitForFunction(() => window.__notes.length >= 10, null, { timeout: 25000 });
    await P.waitForTimeout(1500);
    if (await P.locator('.arrive').count()) fail('trivia card still shown on arrival');
    await P.screenshot({ path: `${OUT}feat-arrive-${name}.png` });
    const notes1 = await P.evaluate(() => window.__notes.slice());
    console.log(name, 'chime notes', notes1.length, notes1.slice(0, 8).join(' '));
    if (notes1.length < 10) fail('regional chime did not play');
    // ride to the hiding spot (cheat for the test)
    await P.getByRole('tab', { name: 'Ride' }).click();
    await P.locator('.search').fill(hideSt.en);
    await P.locator('.tile.dest', { hasText: hideSt.en }).first().click();
    await P.getByRole('button', { name: /^Ride ·/ }).click();
    await P.locator('#end-title').waitFor({ timeout: 30000 });
    await P.waitForTimeout(800);
    // the station's photo above its name, with its credit
    await P.locator('.end-photo.in img').waitFor({ timeout: 10000 });
    const cap = await P.locator('.end-photo figcaption').innerText();
    if (!/Test Author · CC BY-SA 4.0/.test(cap)) fail('photo credit missing: ' + cap);
    // the card: photo beside the result on desktop, above it on a phone; the time, medal steps and the nudge
    const lay = await P.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); const ph = r('.eh-photo'), inn = r('.eh-in'), m = r('.modal.end-card'); return { w: Math.round(m.width), side: ph.right <= inn.left + 1, above: ph.bottom <= inn.top + 1 }; });
    console.log(name, 'end card', JSON.stringify(lay), 'photo lookups', photoAsked);
    if (name === 'desk' && (!lay.side || lay.w < 780)) fail('desktop end card layout');
    if (name === 'mob' && !lay.above) fail('phone end card layout');
    const steps = await P.locator('.eh-steps li').allInnerTexts();
    if (steps.length !== 4 || (await P.locator('.eh-steps li.on').count()) !== 1) fail('medal steps');
    const nudge = await P.locator('.eh-nudge').innerText();
    console.log(name, 'nudge:', nudge);
    if (!/(off (Conductor|Gold|Silver)\.|Conductor: as good as it gets\.)/.test(nudge) || !/hunt starts in [A-Z]/.test(nudge)) fail('nudge line: ' + nudge);
    // the result went on the board by itself: "Unknown" without a name, else the saved name
    await P.locator('.eb-sum b').waitFor({ timeout: 15000 });
    const sum = await P.locator('.eb-sum').innerText();
    console.log(name, 'board line:', sum);
    if (!/^\d+(st|nd|rd|th) of \d+ on (today’s|this day’s) board/.test(sum)) fail('board line: ' + sum);
    await P.locator('.eb-sum').click();
    const autoRows = await P.locator('.eb .lb-list li').allInnerTexts();
    const mine = autoRows.find((r) => /\(you\)/.test(r)) || '';
    console.log(name, 'auto entry:', mine.replace(/\s+/g, ' '));
    if (name === 'mob' ? !/Unknown \(you\)/.test(mine) : !/Tester \(you\)/.test(mine)) fail('automatic board entry: ' + mine);
    if ((await P.locator('#lb-name').inputValue()) !== (name === 'mob' ? '' : 'Tester')) fail('name field does not show the saved name');
    await P.waitForTimeout(3500);
    const end = await P.locator('.modal').innerText();
    if (/stamp/i.test(end)) fail('stamp text still on the end card');
    await P.screenshot({ path: `${OUT}feat-end-${name}.png` });
    // copy text: emoji summary with the link, no hiding station
    await P.getByRole('button', { name: /Copy text/ }).click();
    const txt = await P.evaluate(() => navigator.clipboard.readText());
    console.log(name, 'copied:\n' + txt);
    if (!txt.includes('hideandseekjapan.com') || txt.includes(hideSt.en) || txt.includes(hideSt.ja)) fail('bad share text');
    if (!/🟨|⬛/.test(txt) || !txt.includes('🚃')) fail('share text has no squares or rides');
    // share: a menu with Download and Copy under the button
    await P.getByRole('button', { name: /^Share$/ }).click();
    const menu = P.getByRole('menu', { name: 'Share your ticket' });
    await menu.waitFor();
    const opts = await menu.getByRole('menuitem').allInnerTexts();
    if (opts.join() !== 'Download,Copy') fail('share menu: ' + opts);
    const mb = await menu.boundingBox(), sb = await P.getByRole('button', { name: /^Share$/ }).boundingBox();
    if (mb.y < sb.y + sb.height - 1) fail('share menu is not under the button');
    await P.screenshot({ path: `${OUT}feat-share-menu-${name}.png` });
    // Escape closes it; Download saves a PNG
    await P.keyboard.press('Escape');
    if (await menu.count()) fail('Escape did not close the share menu');
    if (!(await P.locator('.modal.end-card').count())) fail('Escape closed the end card too');
    await P.getByRole('button', { name: /^Share$/ }).click();
    const [dl] = await Promise.all([P.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Download' }).click()]);
    await dl.saveAs(`${OUT}feat-share-download-${name}.png`);
    console.log(name, 'downloaded', dl.suggestedFilename(), fs.statSync(`${OUT}feat-share-download-${name}.png`).size, 'bytes');
    if (!/\.png$/.test(dl.suggestedFilename())) fail('download name');
    await P.locator('.tip', { hasText: 'Image saved' }).waitFor({ timeout: 10000 });
    await P.locator('.tip').waitFor({ state: 'detached', timeout: 5000 });
    // Copy: the ticket image goes on the clipboard, with a tooltip
    await P.getByRole('button', { name: /^Share$/ }).click();
    await menu.getByRole('menuitem', { name: 'Copy' }).click();
    await P.locator('.tip', { hasText: 'Copied to Clipboard' }).waitFor({ timeout: 10000 });
    await P.screenshot({ path: `${OUT}feat-share-tip-${name}.png` });
    const png = await P.evaluate(async () => {
      const items = await navigator.clipboard.read();
      const b = await items[0].getType('image/png');
      return Array.from(new Uint8Array(await b.arrayBuffer()));
    });
    fs.writeFileSync(`${OUT}feat-share-ticket-${name}.png`, Buffer.from(png));
    console.log(name, 'ticket png on the clipboard', png.length, 'bytes');
    if (png.length < 20000) fail('ticket image too small');
    await P.locator('.tip').waitFor({ state: 'detached', timeout: 5000 });

    // giving a name changes the entry (the bidi override is stripped)
    if (name === 'mob') {
      await P.locator('#lb-name').fill('  Tester‮  ');
      await P.locator('.lb-name-form').getByRole('button', { name: /^Save$/ }).click();
      await P.locator('.lb-name-form').getByRole('button', { name: /Saved/ }).waitFor();
      await P.screenshot({ path: `${OUT}feat-end-named-${name}.png` });
    }
    await P.waitForTimeout(2500);
    const rows = await P.locator('.eb .lb-list li').allInnerTexts();
    console.log(name, 'board:', rows.map((r) => r.replace(/\s+/g, ' ')));
    if (rows.some((r) => /Unknown \(you\)/.test(r))) fail('still Unknown after naming');
    if (rows.some((r) => /Speedy|Imposter/.test(r))) fail('junk entry shown');
    if (!rows.some((r) => /Tester \(you\)/.test(r))) fail('own entry missing');
    if (!rows.some((r) => /evil<b>name/.test(r))) fail('long name entry missing (should be cleaned, not dropped)');
    if (rows.some((r) => /‮/.test(r))) fail('bidi override not stripped');
    if (rows.some((r) => /Cat/.test(r))) fail('removed entry shown');
    await P.locator('.eb').scrollIntoViewIfNeeded();
    await P.screenshot({ path: `${OUT}feat-board-${name}.png` });
    await P.locator('.modal').screenshot({ path: `${OUT}feat-endcard-${name}.png` });

    // the stamp book is gone from home
    await P.getByRole('button', { name: /^Home$/ }).click();
    await P.locator('.ticket.main').waitFor();
    if (await P.getByText(/stamp/i).count()) fail('stamp book still on the home page');
    // now the home leaderboard opens the board
    await P.getByRole('button', { name: /^Leaderboard$/ }).click();
    await P.locator('.home-board .lb-list li').first().waitFor({ timeout: 15000 });
    await P.waitForTimeout(2000);
    const homeRows = await P.locator('.home-board .lb-list li').allInnerTexts();
    console.log(name, 'home board:', homeRows.map((r) => r.replace(/\s+/g, ' ')));
    if (!homeRows.some((r) => /Tester \(you\)/.test(r))) fail('home board misses own entry');
    const pct = await P.locator('.home-board .lb-pct').innerText().catch(() => '');
    if (!/You beat \d+%/.test(pct)) fail('no percentage on the home board');
    await P.screenshot({ path: `${OUT}feat-home-board-${name}.png` });
    await P.keyboard.press('Escape');
    if (await P.locator('.home-board').count()) fail('home board did not close');
    const ov = await P.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    if (ov) fail('home overflows');
    await P.screenshot({ path: `${OUT}feat-home-after-${name}.png`, fullPage: true });
    await ctx.close();
  }
  // a different region plays a different melody
  console.log('errors', errs);
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
