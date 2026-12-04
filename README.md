# Daily Ticket: Hide and Seek in Japan

A browser game of hide-and-seek on Japan's railways, played at https://hideandseekjapan.com.
Someone is hiding at one of **8,971 stations**. Start at Tokyo, ask questions, take pictures
and ride trains to narrow it down; every question and ride costs game time, and your score
is the game time used.

* **Daily hunt**: the same hider for everyone, keyed to the Japan date, with an archive of earlier days.
* **Practice**: random start and hiding spot (easy / medium / hard).
* **Multiplayer**: 1v1, or group play (up to 8) where the seekers are one team and confirm each other's moves; players take turns hiding from the spot just found. Relayed through public MQTT brokers.

Inspired by the Hide and Seek format of Jet Lag: The Game. Made by Dean from Australia,
built with Claude Code.

## Deploying

`main` holds the built site served by GitHub Pages (with the `CNAME` for the custom domain);
this `source` branch holds the code. Build with `npm run build` in `web/` and copy
`web/dist` to the root of `main`.

## Run it

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm test           # engine tests incl. a bot that plays 12 full games
npm run build      # static site in web/dist (deploy anywhere: Cloudflare Pages, GitHub Pages, Netlify)
```

The built site is fully static. Game data is ~4.5 MB of JSON in `web/public/data`
(about 0.7 MB gzipped). The base map is loaded from OpenFreeMap (free, no key).

## How it works

* **Travel times are modelled, not timetabled.** Japan has no open nationwide rail timetable,
  so each line gets a speed and dwell time by type (Shinkansen 265 km/h, JR lines with
  long station spacing at express speed, private railways, subways, trams), and a
  boarding wait derived from the line's passenger numbers. Same-operator line changes
  count as through-running (2 min, no new wait); Shinkansen→Shinkansen too.
  Checked against real journeys: Tokyo–Shin-Osaka 2h26 (real ~2h30), Tokyo–Hakata 4h59
  (~5h), Tokyo–Sendai 1h35 (1h35), Shinjuku–Matsumoto 2h50 (~2h40). Rural Shikoku and
  Hokkaido come out 30–40 min slow. See `pipeline/check_times.py`.
* **Station complexes**: stations of different operators are grouped with MLIT's station
  group code plus same-name stations within 500 m; stations of different names within
  400 m get walking transfers.
* **Questions** (`web/src/engine/questions.ts`): radar (2–350 km, each distance once), thermometer (3 uses), same region / prefecture / municipality / nearest airport / big city /
  prefectural capital / Shinkansen stop / major tourist attraction (`engine/places.ts`) / line,
  closer-than-me to the sea / an airport / the Shinkansen / a large lake / a capital,
  higher up, busier (daily passengers), transit-type questions, reachable within N
  minutes, and kanji-in-the-name questions (endgame, ≤200 stations left).
* **The hider** draws cards after each answer: time bonuses (added to your final time),
  curses (Cancelled train, Signal failure, Amnesia) and vetoes, played automatically.
* Riding to a station that isn't the hiding spot rules it out.

## Data pipeline

`pipeline/build_data.py` rebuilds `web/public/data` from raw downloads in `data-raw/`
(not committed, ~650 MB). It needs Python 3 with geopandas, shapely, pyogrio, cutlet +
fugashi + unidic-lite (romanisation).

| Data | Source | Licence |
|---|---|---|
| Rail lines + stations (N02, FY2024) | 国土数値情報 MLIT, nlftp.mlit.go.jp | CC BY 4.0 |
| Passengers per station (S12) | 国土数値情報 MLIT | per MLIT terms of use |
| Municipal / prefecture boundaries (N03, 2025) | 国土数値情報 MLIT | per MLIT terms of use |
| Airports (C28, 2021) | 国土数値情報 MLIT | per MLIT terms of use |
| Elevation | 国土地理院 GSI DEM tiles (z11) | GSI terms, attribution |
| Base map | OpenFreeMap / OpenMapTiles / OpenStreetMap | ODbL / attribution |

Download URLs:
```
https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-24/N02-24_GML.zip
https://nlftp.mlit.go.jp/ksj/gml/data/S12/S12-25/S12-25_GML.zip
https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-2025/N03-20250101_GML.zip
https://nlftp.mlit.go.jp/ksj/gml/data/C28/C28-21/C28-21_GML.zip
```
Unzip each into `data-raw/<zip name without .zip>/`, then `python3 pipeline/build_data.py`.

## Known limitations

* Station names are romanised automatically (cutlet + UniDic). Major names are right;
  some rarer readings are wrong (e.g. 大曲 → "Taikyoku", should be Omagari). The Japanese
  name is always shown alongside.
* Okinawa's monorail and a handful of isolated mountain funiculars are not playable
  (not connected to the main network).
* Daily results and streaks are stored in the browser only; there is no server leaderboard yet.
* Tourist attractions and large lakes are a fixed list with approximate coordinates (`engine/places.ts`).

## Licence

The code is released under the [MIT Licence](LICENSE), © 2026 Dean Cook. The rail, station and map data keep their own licences, listed in the table above.
