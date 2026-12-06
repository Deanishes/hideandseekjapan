# Station Hubs — prototype

A standalone mock-up of the "walk around a station, then ride to the next one" idea.
It lives in its own folder and shares no code with the Daily Ticket game.

## Run it

ES modules need a web server (opening `index.html` from disk won't work):

```bash
cd station-prototype && python3 -m http.server 8000
```

Then open http://localhost:8000.

## What's in it

- **One station type, "rural halt"**, built from rules: side platform, ramp to a little forecourt,
  shelter, optional wooden station building, optional level crossing, 2 station-name signs,
  benches, lamps, vending machine, post box, bikes, bus stop, power lines, paddies/forest/village.
- **Everything that changes per station is generated** from the seed: name (kanji + kana + romaji,
  with rendaku), town and prefecture, station number, line colour, the 駅名標 sign with
  previous/next stations, the route map board, the timetable, layout mirroring and props.
- **The hide-and-seek layer**: a 12-station line, a hidden hider, clue stubs placed on rule-based
  "spots" at each station, cards from the vending machine (Lantern, Radar, Compass), a route map
  that crosses out ruled-out stations, real waits from the timetable, a deadline, and a hider
  crouched somewhere at their station.
- **The train ride**: the train pulls in (crossing bells if there is a crossing), a 5-second ride
  scene, then you arrive and watch it leave.
- **A second skin**: "Fantasy Forest" uses the same rules with different names, materials, props
  and signs, to show the system isn't tied to Japan.

## Files

| File | What it does |
| --- | --- |
| `src/world.js` | Themes, name generators, line + timetable generation, clue rules |
| `src/station.js` | The rural-halt builder: geometry, walkable zones, colliders, interactables, clue spots |
| `src/textures.js` | Canvas-drawn signs, route map, timetable, vending front and surfaces |
| `src/game.js` | Player controller, HUD, map/timetable panels, train ride, game loop |
| `lib/three.module.min.js` | three.js r170 (MIT, see `lib/three-LICENSE`) |

`G` (generator view) in-game lists the rules that produced the current station.
`window.__proto` exposes state for poking at from the console.
