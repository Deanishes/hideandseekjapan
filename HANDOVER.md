# Handover: Daily Ticket: Hide and Seek in Japan

Read this first in a new session. It covers where everything lives, how to build, test and deploy, how the game is put together, and the working agreements with the owner (Dean).

## Where things live

| What | Where |
|---|---|
| Source code | `github.com/Deanishes/hideandseekjapan`, branch **`source`** (this branch). Work and commit here. |
| Live site | Same repo, branch **`main`**: only the built site plus `CNAME` (`hideandseekjapan.com`) and `.nojekyll`. GitHub Pages deploys it. Never edit `main` by hand: `tools/deploy.sh` writes it. |
| Old mirror (retired) | `github.com/Deanishes/dcc-site` used to carry a copy in `hide-and-seek-japan/`; that folder was removed (history eb511c6) once hideandseekjapan.com worked. Don't publish there any more, and **never touch anything else in dcc-site** (for example `/kakurenbo/` and the rest of that site). |
| Licence | MIT, © 2026 Dean Cook (`LICENSE`, also copied into the built site). |

## Setting up a fresh session

```sh
git clone -b source https://github.com/Deanishes/hideandseekjapan
cd hideandseekjapan/web && npm ci && npm run build && npx vitest run
```

Chromium and Playwright are preinstalled in Claude Code cloud sessions (`require('playwright')` works anywhere). Don't install another Playwright.

## Build, test, deploy

1. **Type-check and build:** `cd web && npx tsc --noEmit -p . && npx vite build`. Vite's `base` is `./`, so the same build works at the domain root or in a subfolder.
2. **Unit tests:** `cd web && npx vitest run`. Expect 41 tests in 3 files, including a 12-game bot balance run. `features.test.ts` covers personalities (and that dailies before `PERSONA_EPOCH` keep their recorded hiding spots), the daily start cities, board validation, the share text and the chimes.
3. **Browser tests:** `tools/e2e/run-all.sh`. It starts `vite preview` on :4173 and the local MQTT relay on :8883 (`tools/relay`, run `npm ci` there once) if they aren't running, then drives the real app.
   - Coverage: home, Info, Feedback, notes, the countdown in normal and reduced motion, a 1v1 match (waiting lobby, colour change, Ready, Activity pop-up), who-hides-first in the lobby, a 3-player group match (confirm votes, keep-a-card, hand-full, card pop-ups, tutorial), shared group notes, and `features.cjs`.
   - `features.cjs` fixes the clock to 6 Dec 2026 (a personality day) and checks the personality on the ticket and in game, the regional chime on arrival (it counts oscillator notes; no card appears), Copy text (no hiding station), Share (reads the PNG back from the clipboard: look at `feat-share-ticket-*.png`), the station photo (Wikidata and Commons are answered by `page.route` with a generated JPEG), the train scene, the board open on the wide end card, Today's board against junk entries it publishes to the local relay, that no stamp book is left on the home page, the home Leaderboard pop-up (locked before playing, the board after) and a removal marker hiding an entry.
   - `mobile.cjs` goes through the home page into a game at 390×844, 375×667 and desktop: no tile row scrolls up and down or gets cut off (Ask and Ride), the tabs are equal widths, the zoom buttons are as wide as the side buttons with a gap above them, and the ride card is compact on phones with the journey behind "Show detailed journey" (always shown on desktop).
   - `start-cities.cjs`: the headline city loop (slow, every city, never stops; still with reduced motion), #3–#5 in the archive and #5 departing from Hiroshima, the streak pill, the practice exit pop-up and the About text.
   - `solo-timer.cjs` plays today's daily with `?turn=8`: countdown ticks, the turn clock in the top bar, the +1 h timeout (toast, `timeout` log entry, saved `hsj:turn:` key), the train on a ride and the clock restarting; a third run with Sound off checks that no audio node is created at all.
   - The script leaves `vite preview` and the relay running, so a `| tail` on it never returns: read `/tmp/hsj-e2e-<name>.log` instead.
   - The test browser has no route to Wikimedia, so photo questions can't be tested end to end there.
   - Screenshots land in `tools/e2e/shots/`, which is git-ignored. Look at them. Multiplayer tests use `?broker=ws://localhost:8883` so they never touch public relays.
4. **Deploy:** `tools/deploy.sh "Plain summary of the change"`.
   - It commits and pushes `source`, then copies `web/dist` to `main` (keeping CNAME and .nojekyll).
   - `DRY_RUN=1` skips the pushes. `COMMIT_TRAILER` appends attribution lines.
   - Afterwards, wait for both Pages builds: run `gh run list -L 1` in each repo until it reads `completed success`.

## Working agreements with Dean

- **Don't push while Dean is mid-game.** Pushing redeploys the live site. When Dean says they're playing, build and test locally and deploy only when told.
- **Keep Dean's prompts out of the public repo.** No `.claude/` folder, no prompt text in files. Commit messages summarise the change and never quote the request.
- **Never put model names or identifiers in commits, code or files.**
- **No pull requests** unless asked.
- Keep the owner's email private.
- Dean playtests and sends numbered QA lists. Do every item, then report each one with any interpretation made, for example a number chosen.
- Dean likes to see the result. Check changes with screenshots at phone (390 px) and desktop width, and look at them before deploying.
- **Design system:** respect reduced motion and keep added weight small (no images or fonts for effects).
  - Colour tokens are in `web/src/styles.css`: `--hl` #e4f222 (signal yellow), `--ink` #0c0a08, `--obsidian` #1a1919, `--paper`, `--bone`, `--ash`, `--hairline`, `--line-strong`.
  - Type is Inter 400 only. There are no shadows.
- After a deploy, remind Dean that open tabs keep the old version until a hard refresh (Ctrl/Cmd+Shift+R). Every multiplayer player should refresh before the next match.

## Open items

- **Stamp book (eki stamps): removed on 4 Dec 2026** to be planned better. The first version (a stamp per station ridden to, found/hid marks, a Stamp book page from home, SVG ink stamps by region) is in the history at commit `08c13cd` if it's useful later.
- **Station trivia on arrival: removed on 4 Dec 2026.** The 47-prefecture fact list and the data-based station facts (`engine/trivia.ts`) are in the history at commit `f44dba2`. Players who tried it may still have an unused `hsj:stamps` key in localStorage; nothing reads it.

- **HTTPS on hideandseekjapan.com.**
  - DNS at Squarespace is correct: 4 GitHub A records, `www` CNAME to `deanishes.github.io`, no CAA.
  - On 3 Dec 2026 GitHub showed "DNS Check in Progress", with the certificate requested. Dean must tick **Enforce HTTPS** in the repo's Settings → Pages once it's available.
  - If it stays stuck, verify the domain at the account level (GitHub Settings → Pages → Add a domain → TXT record at Squarespace), then remove and re-add the custom domain.
  - The sandbox's network can't reach the domain or the Pages API. Ask Dean for screenshots.

## How the game works (code map)

`web/src/engine` holds the pure logic, all unit-tested. `web/src/ui` holds React 18, MapLibre GL and plain CSS.

- **`engine/game.ts`:** game state (`GameState`), `newGame`, `ask`, `ride`, `askPhoto`, `playPower`, `playSplit`, `giveUp`. The hider side is `drawCards`, `hiderPlay`, `hiderKeep` (index -1 keeps none), `hiderDiscard`, `cardBlock` and `powerBlock` (why a card can't be played right now; the UI greys those out). It also has `bonusMinutes` and `finalTime`, and `migrate` for old saves.
- **`engine/cards.ts`:** hider deck, seeker powers and their texts. Card texts are written in the third person ("the seeker", "the hider"), never "you".
- **Time bonus:** every question adds `ASK_BONUS` (5 min) per card it draws to `g.qBonus`. That total is added to the final time and shown as the **Added Time Bonus** tile pinned at the right of the hider's Cards row. There are no bonus cards in the deck any more; `bonus5/10/20/15/30/60` remain only so old saves load.
- **Drawing:** a question draws 1–3 cards (`q.draws`); one more comes each game hour in multiplayer.
  - A human hider keeps one card of a multi-card draw (`g.picks` queue, "Pick a card to keep", or "Don't keep any of these").
  - The hand limit is 6. Over the limit, a "use or discard" modal appears.
  - The computer hider (daily and practice) keeps the best card itself.
- **`engine/questions.ts`:** question catalogue. The station-name questions cost 60 min (`NAME_COST`).
- **`engine/city.ts`:** the City batch, only inside Tokyo's 23 wards and the 20 designated cities: "Also in <city>?", "nearest hospital / library / museum / park / university / police station the same as mine?" (15 min, 2 cards) and **Ride along: <line>** (a question with `spot: true`: every station of that line inside the city is checked from the window; if the hider is on one, the answer names it and only that station is left; 2 per game, 20–60 min by the line's in-city riding time). Data: `web/public/data/city.json`, made by `pipeline/build_city.py` from Wikidata (CC0); loading is optional, so the game runs without it.
- **`engine/versus.ts`:** multiplayer match state, `newMatch`, `joinMatch`, `updatePlayer`, `startMatch`, `nextRound`, `finishRound`, `maskGame` (the copy seekers see: no hiding spot, no hand contents) and `turnLabel`.
  - **Modes:** 1v1 (`duel`) and Group play (`group`, up to 8; seekers are one team and every move needs team confirmation within 10 s).
  - **Rounds:** chosen as 1–3 rounds, where every player hides once per round. Internally `rounds` counts single hides.
  - **Waiting Lobby:** every room (1v1 too) waits in the lobby; an invite link lands there and asks for a name. Players pick a colour there (colours are unique per room; taken ones are crossed out; a `profile` act carries a change to the host). The host picks who hides first (`firstPick`: a player index or `'random'`, seen by everyone) and presses **Ready** (`startMatch`). Older rooms keep their choice in `first` (`firstChoice`).
  - **Reach:** 3 h 30 from Tokyo in round 1, then 4 h 30 from each last hiding spot (`radiusFor`).
  - The next round auto-starts on the next hider's device after 8 s.
- **`net.ts`:** a room over public MQTT brokers via WSS (shiftr, EMQX, HiveMQ, Mosquitto). The `state` topic is retained; acts are de-duplicated by id. The hider's device is the referee and the only writer (`writerOf`).
- **UI**
  - `ui/Home.tsx`: the ticket home page, with Info and Feedback dialogs.
  - `ui/Game.tsx`: the seeker screen, used for solo play and multiplayer seeking.
  - `ui/Versus.tsx`: multiplayer setup, lobby, hider pick, the hider's live view (`HiderView`) and scores.
  - `ui/Settings.tsx` + `theme.ts`: the Settings pop-up (home header next to Info; in game under Activity; on the multiplayer waiting screens). Light/dark mode is `data-theme` on `<html>` (`hsj:theme`); dark tokens are at the end of `styles.css`, text on always-dark surfaces uses `--on-dark`, and the map switches to OpenFreeMap's dark style (`PAL` in MapView; the map is rebuilt on a switch). In multiplayer it lists the players; the host can remove one (`removePlayer` in `engine/versus.ts`, act `kick`; removed ids go in `kicked` and can't rejoin). Removing the hider ends the round without a score and the next player hides; one player left goes back to the lobby. If the quiet player is the room's writer (the hider), the host writes the change directly.
  - Team talk (group play, 2+ seekers, seekers only like notes): the **Ping** button on the map side, then a tap on the map, sends a `ping` act; every seeker sees an animated ping in the sender's colour with their name for `PING_MS` (6 s). The station a seeker has picked goes out as a `sel` act (null when they close it) and shows on teammates' maps as a ring in their colour with their name (`pings` / `teamSel` on MapView, DOM markers). The hider's device ignores both. Test: `tools/e2e/team.cjs`.
  - Turn timer (multiplayer): the seekers have `TURN_SECONDS` (300) of real time per move; `Match.turnAt` is set when the round starts and after every move. The hider's device enforces it: out of time runs `turnTimeout` (+`TURN_PENALTY` = 60 game minutes, a `timeout` log entry) and starts a new turn. It waits while a team vote is open. Other devices count from `turnAt`, or from when they first saw it if their clock disagrees. Browser tests shorten it with `?turn=8` (`testTurnSeconds()` in `engine/game.ts`), which only works on localhost. Test: `tools/e2e/timer.cjs`.
  - Turn timer (single player, daily and practice): `SOLO_TURN_SECONDS` (180) per move, out of time runs `turnTimeout(g, SOLO_TURN_PENALTY)` (+60 game minutes, same `timeout` entry; the log says "to your time") and a new turn starts. Any move (anything that adds to the log) restarts it. It lives in `Game.tsx` (`turnLeft`), waits while something covers the map (intro, countdown, card pop-ups, explanations, Final Approach intro, settings, tutorial, photo, spotted card), during the ride animation, and while the page is hidden, and is saved per slot in `hsj:turn:<slot>` (with the seed and log length, so a reload carries on but a new game starts fresh). Ticks in the last 10 s. Test: `tools/e2e/solo-timer.cjs`.
  - Single-player medals (`medalFor`, `perfectTime` in `engine/game.ts`): the perfect time is the fastest train ride from the start to the hiding spot. Final time (game time + bonus) up to ×2.1875 is Conductor, up to ×3.125 Gold, up to ×5 Silver, beyond that Bronze (25% more time than the first limits of ×1.75 / ×2.5 / ×4; medals already saved in daily results keep what they were, the board recomputes from the time); giving up gets none (`MEDAL_LIMITS`). Shown on the end screen with that hunt's limits, in the share text, and on the daily ticket and archive (saved as `medal` in the daily result).
  - After a game, the map shows the way travelled (`travelled` on MapView: every ride's path along the tracks, in the player's colour).
  - Veto is rare: 1 card in a 12-card deck.
  - The top bar shows "(+X Added Bonus)" after the game time (seekers: the question bonus; hider and practice: the full bonus).
  - Hider emotes: `HIDER_EMOTES` (4) in an emote bar next to the Cards tab, one every `EMOTE_COOLDOWN` (30 s); seekers get an animation (`EmoteFx`) and a sound (`playEmote`). The `emote` act carries `emo`; older devices show its text.
  - Cards: every question offers `cardsOffered(q.draws)` = 2 or 3 cards (photos 2); the hider keeps one or none. There is no hourly card any more (`hourlyDraws` is a no-op kept for old callers). The time bonus is unchanged (5 min × `q.draws`).
  - `ui/MapView.tsx`: MapLibre. `youColor` and `spotColor` are the player colours. `youColor` paints your marker, the station you picked (`st-sel` and its glow `st-sel-glow`), the route to it and the riding train. The game screens also set `--you` in CSS, so the picked destination tile's top bar takes your colour.
  - `ui/Notes.tsx`: map notes, shared between group seekers and wiped at round end.
  - `ui/Activity.tsx`: the Activity button under Tutorial on the map (seeker and hider), opening a scrollable pop-up with the log, large photos, Give up / emotes / sound.
  - `ui/Tutorial.tsx`: the how-to-play cards above the dock. "Hide tutorial" is stored in localStorage; the Tutorial button under Note replays them.
  - `ui/CardPop.tsx`: the animated card in the centre of the screen when a power, curse, block or veto is played.
  - `ui/Countdown.tsx`: the "Game starts in 5" departure-board intro (split-flap, shinkansen, line-art skyline). Pure CSS and SVG; a reduced-motion path is in `styles.css` under `.cd`.
  - `ui/sound.tsx`: synthesised Web Audio effects and the Sound on/off toggle (`hsj:sound`), which turns every one off (Settings says so). No audio files: the train (`playTrain(ms)`, low-passed brown noise plus soft rail-joint knocks, max 9 s, returns a stop function; plays on your rides and, for the hider, on the seekers' rides), the countdown (`playTick`, `playDepart` in `Countdown.tsx`), answers (`playAnswer` yes/no/veto/photo), cards earned (`playReward`), Final Approach (`playFinal`), found (`playFound`, in place of the chime), give up (`playGiveUp`), turn-timer ticks and timeout (`playTick`, `playTimeout`), card flick and emotes.
  - `ui/Colors.tsx`: the player colour palette.
- **Share card** (`ui/share.ts`): `marks(g)` turns the log into yes / no / veto / photo / ride marks; `shareText` is the emoji version (🟨 yes, ⬛ no, 🟥 veto, 📷 photo, 🚃 ride, plus the site link); `drawTicket` draws a 1200×630 ticket stub (×2) on a canvas in the site's colours with Inter. `shareImage` uses the Web Share API with the PNG when `canShare({files})` allows it, otherwise downloads it. Neither ever includes the hiding station. Buttons on the end card: **Share** and **Copy text** (falls back to a prompt if the clipboard is blocked).
- **Give up**: a flag button at the bottom of the map's side column (`.giveup-btn`, "Give up" label on desktop, icon on phones) and the one in Activity both open `GiveUpDialog` in `Game.tsx` (no browser `confirm()` any more): "Keep playing" is the default; the text says the daily attempt counts, or in multiplayer what the opponent gets. The solo turn timer waits while it is open. Tests that pick the Note button exclude `.giveup-btn` too.
- **Phone layout of the game** (end of `styles.css`): the Ask/Ride/Powers(/Final) tabs are an even grid with labels (icons dropped when there are 4 on a phone); tile rows only scroll sideways (`overflow-y: hidden; touch-action: pan-x`); on ≤700 px the MapLibre zoom buttons are 38 px (40 with the border, as wide as the side buttons) and `.map-side` starts at 170 px; the ride card folds its legs (`legsOpen` in `Game.tsx`, "Show detailed journey" / "Hide journey") and resets on a new destination. Watch out: `home.css` stays loaded after the home page, so its selectors must be scoped (a bare `.t-meta` there used to add a margin and a divider to every game tile; it is `dl.t-meta` now).
- **Daily start cities** (`engine/game.ts`): `START_CITIES` (Tokyo, Sendai, Nagoya, Osaka, Kyoto, Nara, Hiroshima, Fukuoka/Hakata, Kanazawa, Niigata, Kagoshima/Kagoshima-Chuo; stations found by their Japanese name, the busiest one if several), `dailyStartCity(date)` and `dailyStart(data, date)`. From `START_EPOCH` (2026-12-05, #12) each 11-day block visits every city once in a seeded order (`start:<block>`), never the same city two days running and never Tokyo first. Days before it start in Tokyo, except #3 Osaka, #4 Sendai and #5 Hiroshima (`START_OVERRIDES`, moved by request; nobody had results for them, so their hiding spots changed). `newGame` still draws `rng.pick(hubs)` first so every other day keeps its hiding spot. A saved, unfinished daily whose start no longer matches is thrown away when opened (`App.tsx`). Multiplayer still starts in Tokyo (`tokyoStation`).
  - Home: the headline "It’s time to seek, your ticket starts in <city>" uses `CityRoll` in `Home.tsx`: it starts on today's city, then keeps looping through every start city in order, one every 2.2 s (`ROLL_MS`), each name rolling up like a departure board; screen readers get today's city; all names sit invisibly in the same grid cell so the headline never changes width; reduced motion shows today's city still. The ticket's From is today's station; each archive stub shows its city under the date. Test: `tools/e2e/start-cities.cjs` (also the streak pill, practice exit and the About copy).
- **Practice** has no Resume any more: leaving a running practice game with the back button asks "Exit practice?" (`ConfirmDialog` in `Game.tsx`, shared with `GiveUpDialog`); Exit clears `hsj:game:practice`.
- **Streak pill** (`.hx-streak`, `home.css`): same height and radius as the header buttons, brand yellow, no border; on phones ≤480 px the "Hide and Seek in Japan" text next to the logo hides while it shows.
- **Analytics** (Umami Cloud, website id in `web/index.html`): the script has `data-domains="hideandseekjapan.com"`, so localhost and the tests report nothing. `track()` in `src/analytics.ts` is a no-op when Umami isn't loaded (ad blockers). Events: `daily-start` {today}, `daily-end` / `practice-end` {result, medal, hours, asks, rides, first | difficulty}, `practice-start` {difficulty}, `turn-timeout` {mode}, `share-image` / `copy-text` {mode}, `board-post` {medal}, `home-leaderboard` {unlocked}, `room-create` {mode, rounds}, `room-join`. Never put names, notes or stations in event data. Listed under Umami in the Info sources. Test: `tools/e2e/analytics.cjs` (stubs the script, fails if anything is sent).
- **Link previews** (`web/index.html`): Open Graph and Twitter card tags with the description and `og-image.jpg` (1200×630: the logo, made yellow by an SVG colour filter, and the home page on a laptop and a phone). Remake the image after visible home page changes with `node tools/og/make-og.cjs` (needs `vite preview` on :4173), then deploy. Chat apps cache previews for a while, so a change can take days to show where the link was already shared.
- **End of a hunt** (`EndCard` in `Game.tsx`): the countdown's skyline and shinkansen (`RailScene`, exported from `Countdown.tsx`) glide in small and faded behind the result; above the station sign, the hiding station's own photo (`stationPhoto()` in `engine/photo.ts`: the Wikidata station item within 400 m with an image (P18), else Commons files titled "<name>駅" near the station, building shots first, name boards last; credited and linked; nothing shown if none is found; cached per station for the session). For dailies the card is wide (960 px) with Today's board open on the right (stacked under the result on phones). **Share** copies the ticket PNG to the clipboard (`copyImage()` in `share.ts`, `ClipboardItem` with a promise so Safari allows it) and shows a "Copied to Clipboard" tooltip; where images can't go on the clipboard the PNG downloads. No Web Share sheet any more. **Copy text** is unchanged.
- **Today's board** (`board.ts`, `ui/Board.tsx`): no server. Each opted-in player publishes one retained MQTT message to `hide-and-seek-japan/v1/board/<date>/<player id>` on the same relays as multiplayer (`brokers()` from `net.ts`, so `?broker=` works for tests); readers subscribe to `…/<date>/+`. Everything read is untrusted: `cleanEntry` checks the id matches the topic, rejects times below the hunt's perfect time or above 72 h, needs ≥1 ride, clamps counts, strips control/zero-width/bidi characters, cuts names to 16 characters, forces palette colours, and recomputes the medal; one entry per id (latest `at` wins), at most 500 per day, payloads over 1 KB ignored. Only a found **first attempt** (`dailyResults()`) can be posted; `hsj:board:posted` remembers it. Shows "You beat X%" (share of other entries slower than you) and the top 10 (plus your row). The board shows no relay count or best-effort note; it only says "Connecting…" until a relay connects. Nothing connects until the player opens the board.
  - Removal marker: a retained `{ "id": "<player id>", "gone": true, "at": <ms> }` on a player's topic hides every post of theirs with an older `at`, whichever relay it came through (`removedAt()`; the latest `at` wins as for entries). Use `at` 3999999999999 to remove for good. This is how entries are taken off by hand: publish to the relays with a small mqtt script (from this sandbox only shiftr is reachable; the others' ports are blocked). Anyone could do the same, as with any entry.
  - Home page: a **Leaderboard** button under Today's Game opens today's board in a pop-up (`HomeBoard` in `Home.tsx`), only once today's daily is over (found or given up, from `dailyResults()`); before that the pop-up says "Complete today’s game to see today’s leaderboard." Posting works from there too for a found first attempt.
- **Hider personalities** (`engine/persona.ts`): Wanderer (quiet: under 6,000 passengers and over 40 km from a big city), Commuter (40,000+), Beachcomber (within 2 km of the coast), Mountaineer (200 m+), Trickster (any station; an extra Veto and Amnesia in its deck, keeps a Veto first, vetoes cuts of 50%+ or down to 8 stations). `personaPool` narrows the difficulty pool; under 25 matches it falls back to the best-scoring 3% (at least 25) of the pool. Dailies pick by date hash from **`PERSONA_EPOCH` = 2026-12-05** (JST); earlier dailies have none and keep their original hiding spot (same RNG use). Practice picks one from its seed; multiplayer has none. Shown on the home ticket ("Today's hider" + clue) and as a chip in the game's top bar that opens the clue. The clues are hints, not the rules.
- **Chimes** (`ui/sound.tsx`): `playArrive({ region, line })` plays a short departure-melody motif per region (`CHIMES`, 8 regions), shifted and paced by the line you arrived on (`chimeFor` in `Game.tsx`); low volume, off with the Sound toggle. With no argument it plays the old two-note chime (the Sound-on preview).
- **localStorage keys:**
  - `hsj:me`: the player's id, name and colour.
  - `hsj:vs:<code>` and `hsj:vs:<code>:priv:<round>`: multiplayer state.
  - `hsj:notes:<key>`: map notes.
  - `hsj:tutorial:hidden` and `hsj:tutorial:hider:hidden`: the "Hide tutorial" choice.
  - `hsj:sound`: sound on or off (all game sounds).
  - `hsj:turn:<slot>`: the single-player turn timer's seconds left, with the seed and log length it belongs to.
  - `hsj:board:posted`: dailies this device posted to the board.
- **Data:** `web/public/data/*` (stations, lines, rail, prefectures) is generated by `pipeline/` from MLIT open data (sources are listed in the Info dialog and README). It's already committed, so you don't need to rerun the pipeline.
  - `city.json` comes from `pipeline/build_city.py` (Wikidata; needs `cutlet`). The query service was rate-limited to one query a minute in Dec 2026, so the script caches every answer in `data-raw/cache/wikidata/` and waits between queries. Run only one copy at a time. Overpass (OpenStreetMap) would be more complete but its connection kept dropping from the sandbox.
