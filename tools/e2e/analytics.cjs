// Umami events: the real script is swapped for a stub that records calls, and nothing may reach Umami's servers.
// Checks the script only reports on the real domain, and the events for the home leaderboard, a daily start,
// a turn timeout (?turn=6) and giving up (through the Give up button and its pop-up), with no names or stations in the data.
const { chromium } = require('playwright');
const fail = (m) => { throw new Error(m); };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('hsj:tutorial:hidden', '1'); } catch {} });
  let sent = 0;
  await ctx.route('https://cloud.umami.is/script.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.__ev = []; window.umami = { track: (n, d) => window.__ev.push([n, d || {}]) };' }));
  await ctx.route('https://cloud.umami.is/api/**', (r) => { sent++; r.abort(); });
  await ctx.route('https://api-gateway.umami.dev/**', (r) => { sent++; r.abort(); });
  const P = await ctx.newPage();
  const errs = [];
  P.on('pageerror', (e) => errs.push(e.message));
  await P.goto('http://localhost:4173/?turn=6', { waitUntil: 'networkidle' });
  const tag = await P.evaluate(() => { const s = document.querySelector('script[src*="umami"]'); return s && { id: s.dataset.websiteId, domains: s.dataset.domains }; });
  console.log('script tag', tag);
  if (!tag || tag.domains !== 'hideandseekjapan.com' || !tag.id) fail('Umami script tag missing or not limited to the domain');

  await P.getByRole('button', { name: /^Leaderboard$/ }).click();
  await P.getByRole('button', { name: /^OK$/ }).click();
  await P.getByRole('button', { name: /Today’s Game/ }).click();
  await P.locator('.cd').waitFor({ state: 'detached', timeout: 15000 });
  await P.locator('.toast', { hasText: /Turn timer ran out/ }).waitFor({ timeout: 20000 });
  // give up from the side column: a pop-up first, Keep playing backs out
  await P.locator('.map-side .giveup-btn').click();
  const dlg = P.getByRole('alertdialog', { name: 'Give up?' });
  await dlg.waitFor();
  const txt = await dlg.innerText();
  if (!/without a medal/.test(txt) || !/one attempt at today’s daily/.test(txt)) fail('give up pop-up text: ' + txt);
  await P.waitForTimeout(400);
  await P.screenshot({ path: __dirname + '/shots/giveup-dialog.png' });
  await dlg.getByRole('button', { name: 'Keep playing' }).click();
  if (await dlg.count()) fail('Keep playing did not close the pop-up');
  if (await P.locator('#end-title').count()) fail('Keep playing ended the game');
  // the Activity panel's Give up opens the same pop-up
  await P.getByRole('button', { name: 'Activity' }).click();
  await P.locator('.act-tools').getByRole('button', { name: /Give up/ }).click();
  await dlg.waitFor();
  await dlg.getByRole('button', { name: /^Give up$/ }).click();
  await P.locator('#end-title').waitFor({ timeout: 15000 });
  if (await P.locator('.map-side .giveup-btn').count()) fail('Give up still offered after the game');
  await P.getByRole('button', { name: /Copy text/ }).click().catch(() => {});
  await P.waitForTimeout(500);

  const ev = await P.evaluate(() => window.__ev);
  console.log('events', JSON.stringify(ev));
  const get = (n) => ev.find((e) => e[0] === n);
  if (!get('home-leaderboard') || get('home-leaderboard')[1].unlocked !== false) fail('home-leaderboard event');
  if (!get('daily-start') || get('daily-start')[1].today !== true) fail('daily-start event');
  if (!get('turn-timeout')) fail('turn-timeout event');
  const end = get('daily-end');
  if (!end || end[1].result !== 'gave up' || end[1].first !== true || end[1].medal !== 'none') fail('daily-end event');
  if (!get('copy-text')) fail('copy-text event');
  // nothing personal or revealing in the data
  const flat = JSON.stringify(ev);
  const me = await P.evaluate(() => localStorage.getItem('hsj:me'));
  const hide = await P.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('hsj:game:daily:')); return k && JSON.parse(localStorage.getItem(k)).hide; });
  if (/"station"|"name"/.test(flat)) fail('event data has a name or station field');
  console.log('hide id', hide, 'me', me ? 'set' : 'none', 'sent to Umami', sent, 'errors', errs);
  if (sent) fail('the test sent data to Umami');
  if (errs.length) fail('page errors');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
