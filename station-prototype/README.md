# Station Hubs: prototype (v2)

A standalone demo of playing Daily Ticket's hide-and-seek from a station platform. It lives in
its own folder and changes nothing in the main game. It reads a copy of the main game's
station data that `tools/build_data.py` makes; the main game's `data/` folder is not changed.

## Run it

ES modules need a web server (opening `index.html` from disk won't work):

```bash
cd station-prototype && python3 -m http.server 8000
```

Then open http://localhost:8000 on a desktop browser. WASD to walk, Shift to run, mouse to look
(click the view, or drag), E to use, Tab for your answers, 1–6 to play a card.

## The game

- A hider is at a random station somewhere in Japan (any of the 8,971, at least 40 km away).
  You start at **北小谷 Kita-Otari** (Nagano) on the JR Ōito Line.
- **Post box**: the red 〒 box takes postcards to the hider. The questions, costs and answers
  are ported from Daily Ticket: Radar, Thermometer (after a ride), Same as mine?, Closer than me?,
  Transit and Station name. Every answer rules stations out, and game time goes up by the cost.
- **Power cards** are hidden around each station (under benches, by the vending machine, in the
  bike shelter…). It's the seeker deck from Daily Ticket, without Shield and Cleanse, because there
  are no curses here. Keep up to 6, or play one at once.
- **Route map**: the board in the waiting room (or shelter) opens a map of Japan with the
  stations still possible. Pick 平岩 Hiraiwa (or back to 北小谷) to ride: wait time, ride time and
  arrival are shown. Other stations show their status but aren't built in this demo.
- **Ride**: the train pulls in (crossing bells at Hiraiwa), the doors open, you step aboard, it
  leaves with you, and the view changes to a map of Japan that flies down to the line while the
  train moves along it. Then you step off at the next station and the train goes on.
- You can't leave the station grounds: fences, hedges and a locked gate.
- Game ends when one station is left, or when you open the answers (Tab) and reveal the hider.

## Files

| File | What it does |
| --- | --- |
| `tools/build_data.py` | Packs `../data/*` into `data/japan.json` (stations, lines, prefecture shapes, rail) |
| `src/hs.js` | Hide-and-seek rules: questions, answers, costs, powers, game state |
| `src/demo.js` | The two built stations (real layout details) and the Ōito Line |
| `src/station.js` | Station builder: platform, building/shelter, props, enclosure, valley scenery |
| `src/textures.js` | Canvas-drawn surfaces, 駅名標 signs, timetable, posters, card faces |
| `src/train.js` | The 2-car local train: body, doors, interior |
| `src/japanmap.js` | Canvas map of Japan used by the route map, replies and the ride |
| `src/game.js` | Renderer and post-processing, player, interactions, UI, the ride sequence |
| `lib/` | three.js r170 and addons (MIT, see `lib/three-LICENSE`) |

"Quality" (top right) turns ambient occlusion and the large shadow map on or off.
`window.__proto` exposes state for poking at from the console.
