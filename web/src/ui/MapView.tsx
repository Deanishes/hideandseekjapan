import { useEffect, useRef } from 'react';
import { useTheme } from '../theme';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { GameData } from '../engine/data';

export interface Circle {
  lat: number;
  lon: number;
  km: number;
  inside: boolean;
}

interface Props {
  data: GameData;
  candidates: Set<number>;
  here: number;
  selected: number | null;
  reveal: number | null;
  route: number[] | null;
  circles: Circle[];
  onSelect: (id: number) => void;
  focus: { lat: number; lon: number; zoom?: number } | null;
  preview: Preview | null;
  /** 1v1 hider view: your hiding spot and the seeker's path so far */
  spot?: number | null;
  trail?: number[];
  /** play a ride along this path */
  anim?: RideAnim | null;
  /** sticky notes the player left on the map */
  notes?: MapNote[];
  /** the next tap on the map places a note */
  placing?: boolean;
  onPlace?: (lat: number, lon: number) => void;
  onNote?: (id: string) => void;
  /** the player's colour: the "you are here" dot and the moving train */
  youColor?: string;
  /** the hider's colour: the ring around their hiding spot */
  spotColor?: string;
  /** after the game: the way you travelled, station by station along the tracks */
  travelled?: number[] | null;
  /** group play: teammates' pings, and the stations teammates have picked */
  pings?: TeamPing[];
  teamSel?: TeamSel[];
}

/** how long a ping stays on the map */
export const PING_MS = 6000;
export interface TeamPing { id: string; key: string; lat: number; lon: number; color: string; name: string }
export interface TeamSel { by: string; station: number; color: string; name: string }

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface MapNote { id: string; lat: number; lon: number; text: string; at: number; by?: string; deleted?: boolean }

const NOTE_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v10l-6 6H4zM14 20v-6h6M8 9h8M8 13h4"/></svg>';

export interface RideAnim {
  path: number[];
  ms: number;
  /** changes for every new ride */
  key: number;
}

/** what a question is targeting, drawn in cyan while the player is choosing */
export interface Preview {
  yes: Set<number>;
  circle?: Circle;
  prefs?: number[];
  line?: [number, number][];
  points?: { lat: number; lon: number }[];
  /** named places to show while the question is previewed (airports, big cities) */
  labels?: { lat: number; lon: number; text: string; mine?: boolean }[];
}

const STYLE = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };

/** map colours for each theme: ink for possible stations and outlines, paper for halos, greys for ruled-out stations */
const PAL = {
  light: { ink: '#0c0a08', paper: '#ffffff', ash: '#6d6c6b', g1: '#8d8c8a', g2: '#a3a2a0', g3: '#b8b7b5', g4: '#c4c3c1' },
  dark: { ink: '#f2f0ec', paper: '#121110', ash: '#a09f9c', g1: '#8a8986', g2: '#5c5b58', g3: '#4c4b48', g4: '#42413e' },
};

/** keep the subject clear of the top HUD and the bottom dock */
function viewPadding() {
  const dock = Math.min(290, Math.max(200, window.innerHeight * 0.25));
  return { top: 90, left: 30, right: 30, bottom: Math.round(dock + 30) };
}
const BASE = import.meta.env.BASE_URL + 'data/';

function circlePoly(c: Circle) {
  const pts: [number, number][] = [];
  const latR = c.km / 111.32;
  const lonR = c.km / (111.32 * Math.cos((c.lat * Math.PI) / 180));
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * 2 * Math.PI;
    pts.push([c.lon + lonR * Math.cos(a), c.lat + latR * Math.sin(a)]);
  }
  return { type: 'Feature' as const, properties: { inside: c.inside ? 1 : 0 }, geometry: { type: 'LineString' as const, coordinates: pts } };
}

/** the map is rebuilt in the new colours when the player switches light / dark mode */
export default function MapView(p: Props) {
  const theme = useTheme();
  return <MapInner key={theme} theme={theme} {...p} />;
}

function MapInner(p: Props & { theme: 'light' | 'dark' }) {
  const C = PAL[p.theme];
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const latest = useRef(p);
  latest.current = p;

  const stationsFC = () => {
    const { data, candidates, here, selected, reveal, preview: pv } = latest.current;
    return {
      type: 'FeatureCollection' as const,
      features: data.playable.map((id) => {
        const s = data.stations[id];
        return {
          type: 'Feature' as const,
          id,
          properties: { id, c: candidates.has(id) ? 1 : 0, p: pv ? (pv.yes.has(id) ? 1 : candidates.has(id) ? 0 : -1) : -1, h: id === here ? 1 : 0, s: id === selected ? 1 : 0, r: id === reveal || id === latest.current.spot ? 1 : 0, n: s.en, ja: s.ja },
          geometry: { type: 'Point' as const, coordinates: [s.lon, s.lat] },
        };
      }),
    };
  };
  const routeFC = () => {
    const { data, route } = latest.current;
    const coords = (route ?? []).map((id) => [data.stations[id].lon, data.stations[id].lat]);
    return { type: 'FeatureCollection' as const, features: coords.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } }] : [] };
  };
  const travelFC = () => {
    const { data, travelled } = latest.current;
    const coords = (travelled ?? []).map((id) => [data.stations[id].lon, data.stations[id].lat]);
    return { type: 'FeatureCollection' as const, features: coords.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } }] : [] };
  };
  const trailFC = () => {
    const { data, trail } = latest.current;
    const coords = (trail ?? []).map((id) => [data.stations[id].lon, data.stations[id].lat]);
    return { type: 'FeatureCollection' as const, features: coords.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } }] : [] };
  };
  const circlesFC = () => ({ type: 'FeatureCollection' as const, features: latest.current.circles.map(circlePoly) });
  const previewFC = () => {
    const pv = latest.current.preview;
    const f: GeoJSON.Feature[] = [];
    if (pv?.circle) f.push(circlePoly(pv.circle));
    if (pv?.line) f.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pv.line } });
    for (const pt of pv?.points ?? []) f.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] } });
    for (const l of pv?.labels ?? []) f.push({ type: 'Feature', properties: { label: l.text, mine: l.mine ? 1 : 0 }, geometry: { type: 'Point', coordinates: [l.lon, l.lat] } });
    return { type: 'FeatureCollection' as const, features: f };
  };
  const prefFilter = (): maplibregl.FilterSpecification => ['in', ['get', 'p'], ['literal', latest.current.preview?.prefs ?? [-1]]];

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current,
      style: STYLE[p.theme],
      bounds: [[128.6, 30.8], [146.2, 45.6]],
      fitBoundsOptions: { padding: viewPadding() },
      attributionControl: { compact: true, customAttribution: 'Rail & stations: MLIT 国土数値情報 (CC BY 4.0)' },
      maxZoom: 15,
      minZoom: 3.5,
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.current = m;
    m.on('load', () => {
      m.addSource('prefs', { type: 'geojson', data: BASE + 'prefs.geojson' });
      m.addLayer({ id: 'prefs', type: 'line', source: 'prefs', paint: { 'line-color': C.ash, 'line-width': 0.8, 'line-dasharray': [3, 2], 'line-opacity': 0.55 } });
      m.addLayer({ id: 'pref-hl', type: 'fill', source: 'prefs', filter: prefFilter(), paint: { 'fill-color': '#e4f222', 'fill-opacity': 0.28 } });
      m.addLayer({ id: 'pref-hl-line', type: 'line', source: 'prefs', filter: prefFilter(), paint: { 'line-color': C.ink, 'line-width': 1.4, 'line-opacity': 0.8 } });
      m.addSource('rail', { type: 'geojson', data: BASE + 'rail.geojson' });
      m.addLayer({
        id: 'rail', type: 'line', source: 'rail',
        paint: {
          'line-color': ['match', ['get', 'm'], 'shinkansen', C.ink, 'jr', C.ash, 'subway', C.g2, 'tram', C.g3, 'monorail', C.g3, C.g1],
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'm'], 'shinkansen', 2, 0.6], 10, ['match', ['get', 'm'], 'shinkansen', 4, 2]],
          'line-opacity': ['match', ['get', 'm'], 'shinkansen', 0.75, 0.45],
        },
      });
      m.addSource('circles', { type: 'geojson', data: circlesFC() });
      m.addLayer({ id: 'circles', type: 'line', source: 'circles', paint: { 'line-color': C.ink, 'line-width': 1.4, 'line-dasharray': [2, 1.5], 'line-opacity': 0.7 } });
      m.addSource('preview', { type: 'geojson', data: previewFC() });
      m.addLayer({ id: 'preview-line', type: 'line', source: 'preview', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': C.ink, 'line-width': 2.2, 'line-opacity': 0.95 } });
      m.addLayer({ id: 'preview-glow', type: 'line', source: 'preview', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#e4f222', 'line-width': 7, 'line-opacity': 0.55 } });
      m.addLayer({ id: 'preview-pt', type: 'circle', source: 'preview', filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'label']]], paint: { 'circle-radius': 7, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': C.ink, 'circle-stroke-width': 2 } });
      m.moveLayer('preview-glow', 'preview-line');
      m.addLayer({
        id: 'preview-label-dot', type: 'circle', source: 'preview', filter: ['has', 'label'],
        paint: { 'circle-radius': ['case', ['==', ['get', 'mine'], 1], 6, 4], 'circle-color': ['case', ['==', ['get', 'mine'], 1], '#e4f222', C.paper], 'circle-stroke-color': C.ink, 'circle-stroke-width': 1.6 },
      });
      m.addSource('anim', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'anim-casing', type: 'line', source: 'anim', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#e4f222', 'line-width': 10 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addLayer({ id: 'anim-line', type: 'line', source: 'anim', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': C.ink, 'line-width': 4 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addSource('trail', { type: 'geojson', data: trailFC() });
      m.addLayer({ id: 'trail', type: 'line', source: 'trail', paint: { 'line-color': C.ink, 'line-width': 2, 'line-dasharray': [1, 1.2], 'line-opacity': 0.8 }, layout: { 'line-cap': 'round' } });
      m.addSource('travel', { type: 'geojson', data: travelFC() });
      m.addLayer({ id: 'travel-casing', type: 'line', source: 'travel', paint: { 'line-color': C.ink, 'line-width': 7.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addLayer({ id: 'travel', type: 'line', source: 'travel', paint: { 'line-color': '#e4f222', 'line-width': 4 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addSource('route', { type: 'geojson', data: routeFC() });
      m.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#e4f222', 'line-width': 9 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': C.ink, 'line-width': 3.5 }, layout: { 'line-cap': 'round', 'line-join': 'round' } });
      m.addSource('st', { type: 'geojson', data: stationsFC() });
      m.addLayer({
        id: 'st-out', type: 'circle', source: 'st', filter: ['==', ['get', 'c'], 0],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 9, 2.2, 13, 4], 'circle-color': C.g4, 'circle-opacity': 0.8 },
      });
      m.addLayer({
        id: 'st-in', type: 'circle', source: 'st', filter: ['==', ['get', 'c'], 1],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1.6, 9, 4, 13, 7],
          'circle-color': ['case', ['==', ['get', 'p'], 1], '#e4f222', ['==', ['get', 'p'], 0], C.g1, C.ink],
          'circle-stroke-color': ['case', ['==', ['get', 'p'], 1], C.ink, C.paper],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, ['case', ['==', ['get', 'p'], 1], 0.8, 0], 9, ['case', ['==', ['get', 'p'], 1], 1.2, 1]],
        },
      });
      // the station you picked to go to, in your colour (a soft glow, then a filled ring)
      m.addLayer({
        id: 'st-sel-glow', type: 'circle', source: 'st', filter: ['==', ['get', 's'], 1],
        paint: { 'circle-radius': 18, 'circle-color': '#e4f222', 'circle-opacity': 0.35, 'circle-blur': 0.35 },
      });
      m.addLayer({
        id: 'st-sel', type: 'circle', source: 'st', filter: ['==', ['get', 's'], 1],
        paint: { 'circle-radius': 10, 'circle-color': '#e4f222', 'circle-stroke-color': C.ink, 'circle-stroke-width': 3 },
      });
      m.addLayer({
        id: 'st-here', type: 'circle', source: 'st', filter: ['==', ['get', 'h'], 1],
        paint: { 'circle-radius': 9, 'circle-color': '#e4f222', 'circle-stroke-color': C.ink, 'circle-stroke-width': 3 },
      });
      m.addLayer({
        id: 'st-reveal', type: 'circle', source: 'st', filter: ['==', ['get', 'r'], 1],
        paint: { 'circle-radius': 12, 'circle-color': C.ink, 'circle-stroke-color': '#e4f222', 'circle-stroke-width': 5 },
      });
      m.addLayer({
        id: 'st-label', type: 'symbol', source: 'st', minzoom: 9,
        filter: ['any', ['==', ['get', 'c'], 1], ['==', ['get', 'h'], 1], ['==', ['get', 's'], 1]],
        layout: { 'text-field': ['get', 'n'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'], 'text-optional': true },
        paint: { 'text-color': C.ink, 'text-halo-color': C.paper, 'text-halo-width': 1.6 },
      });
      m.addLayer({
        id: 'anim-train', type: 'circle', source: 'anim', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 7, 'circle-color': C.ink, 'circle-stroke-color': '#e4f222', 'circle-stroke-width': 4 },
      });
      m.addLayer({
        id: 'preview-label', type: 'symbol', source: 'preview', filter: ['has', 'label'],
        layout: {
          'text-field': ['get', 'label'], 'text-size': ['case', ['==', ['get', 'mine'], 1], 13, 11.5], 'text-font': ['Noto Sans Regular'],
          'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'], 'text-radial-offset': 0.7, 'text-justify': 'auto',
          'text-padding': 1, 'text-allow-overlap': false, 'symbol-sort-key': ['-', 1, ['get', 'mine']],
        },
        paint: { 'text-color': C.ink, 'text-halo-color': ['case', ['==', ['get', 'mine'], 1], '#e4f222', C.paper], 'text-halo-width': 2.2 },
      });
      m.moveLayer('anim-casing', 'st-sel-glow');
      m.moveLayer('anim-line', 'st-sel-glow');
      // route above the station dots, below the selection / you-are-here markers
      m.moveLayer('travel-casing', 'st-sel-glow');
      m.moveLayer('travel', 'st-sel-glow');
      m.moveLayer('route-casing', 'st-sel-glow');
      m.moveLayer('route', 'st-sel-glow');
      const pick = (e: maplibregl.MapMouseEvent) => {
        const L = latest.current;
        if (L.placing && L.onPlace) { L.onPlace(e.lngLat.lat, e.lngLat.lng); return; }
        const r = 10;
        const fs = m.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['st-in', 'st-out', 'st-here'] });
        if (!fs.length) return;
        let best = fs[0], bd = Infinity;
        for (const f of fs) {
          const pt = m.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
          const d = Math.hypot(pt.x - e.point.x, pt.y - e.point.y) - (f.properties!.c ? 3 : 0);
          if (d < bd) { bd = d; best = f; }
        }
        latest.current.onSelect(best.properties!.id as number);
      };
      m.on('click', pick);
      for (const l of ['st-in', 'st-out']) {
        m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer'));
        m.on('mouseleave', l, () => (m.getCanvas().style.cursor = ''));
      }
      ready.current = true;
      paintColors();
    });
    return () => {
      ready.current = false;
      m.remove();
    };
  }, []);

  function paintColors() {
    const m = map.current;
    if (!m) return;
    const you = latest.current.youColor ?? '#e4f222', spot = latest.current.spotColor ?? '#e4f222';
    if (m.getLayer('st-here')) m.setPaintProperty('st-here', 'circle-color', you);
    if (m.getLayer('st-sel')) m.setPaintProperty('st-sel', 'circle-color', you);
    if (m.getLayer('st-sel-glow')) m.setPaintProperty('st-sel-glow', 'circle-color', you);
    // the route to the picked station and the train riding it, in your colour too
    if (m.getLayer('route-casing')) m.setPaintProperty('route-casing', 'line-color', you);
    if (m.getLayer('travel')) m.setPaintProperty('travel', 'line-color', you);
    if (m.getLayer('anim-casing')) m.setPaintProperty('anim-casing', 'line-color', you);
    if (m.getLayer('anim-train')) m.setPaintProperty('anim-train', 'circle-stroke-color', you);
    if (m.getLayer('st-reveal')) m.setPaintProperty('st-reveal', 'circle-stroke-color', spot);
  }
  useEffect(() => { if (ready.current) paintColors(); }, [p.youColor, p.spotColor]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('st') as GeoJSONSource)?.setData(stationsFC());
  }, [p.candidates, p.here, p.selected, p.reveal, p.preview, p.spot]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('trail') as GeoJSONSource)?.setData(trailFC());
  }, [p.trail]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('travel') as GeoJSONSource)?.setData(travelFC());
  }, [p.travelled]);  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('preview') as GeoJSONSource)?.setData(previewFC());
    m.setFilter('pref-hl', prefFilter());
    m.setFilter('pref-hl-line', prefFilter());
  }, [p.preview]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('route') as GeoJSONSource)?.setData(routeFC());
  }, [p.route]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    (m.getSource('circles') as GeoJSONSource)?.setData(circlesFC());
  }, [p.circles]);

  // ride animation: draw the line and move a train along it, by distance
  useEffect(() => {
    const m = map.current;
    const a = p.anim;
    if (!m || !ready.current || !a || a.path.length < 2) return;
    const src = m.getSource('anim') as GeoJSONSource | undefined;
    if (!src) return;
    const pts = a.path.map((id) => [p.data.stations[id].lon, p.data.stations[id].lat] as [number, number]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1] || 1;
    let raf = 0;
    let clearT: ReturnType<typeof setTimeout> | undefined;
    const t0 = performance.now();
    const frame = (now: number) => {
      const k = Math.min(1, (now - t0) / a.ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // ease in and out, like a train
      const d = e * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      const pos: [number, number] = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
      const line = [...pts.slice(0, i), pos];
      src.setData({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } },
          ...(k < 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: pos } }] : []),
        ],
      });
      if (k < 1) raf = requestAnimationFrame(frame);
      else clearT = setTimeout(() => src.setData({ type: 'FeatureCollection', features: [] }), 1500);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); clearTimeout(clearT); };
  }, [p.anim?.key]);  // eslint-disable-line react-hooks/exhaustive-deps

  // sticky notes: one DOM marker each
  const markers = useRef<maplibregl.Marker[]>([]);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    for (const mk of markers.current) mk.remove();
    markers.current = (p.notes ?? []).map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'note-pin' + (n.text.trim() ? '' : ' empty');
      b.innerHTML = NOTE_SVG;
      const label = n.text.trim() ? (n.by ? n.by + ': ' : '') + n.text.trim().slice(0, 80) : 'Empty note';
      b.title = label;
      b.setAttribute('aria-label', 'Note: ' + label);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); latest.current.onNote?.(n.id); });
      return new maplibregl.Marker({ element: b, anchor: 'bottom-left', offset: [-4, 4] }).setLngLat([n.lon, n.lat]).addTo(m);
    });
  }, [p.notes]);
  useEffect(() => () => { for (const mk of markers.current) mk.remove(); }, []);

  // group play: pings (animated, they fade on their own) and teammates' picked stations
  const pingMk = useRef(new Map<string, maplibregl.Marker>());
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const want = new Map((p.pings ?? []).map((x) => [x.id, x]));
    for (const [id, mk] of pingMk.current) if (!want.has(id)) { mk.remove(); pingMk.current.delete(id); }
    for (const [id, x] of want) {
      if (pingMk.current.has(id)) continue;
      const d = document.createElement('div');
      d.className = 'ping';
      d.style.setProperty('--pc', x.color);
      d.style.setProperty('--pms', PING_MS + 'ms');
      d.innerHTML = `<i class="ping-wave"></i><i class="ping-wave w2"></i><i class="ping-dot"></i><span class="ping-name">${esc(x.name)}</span>`;
      pingMk.current.set(id, new maplibregl.Marker({ element: d }).setLngLat([x.lon, x.lat]).addTo(m));
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', `${x.name} pinged here`);  // after the marker sets its own label
    }
  }, [p.pings]);
  const selMk = useRef<maplibregl.Marker[]>([]);
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    for (const mk of selMk.current) mk.remove();
    selMk.current = (p.teamSel ?? []).map((x) => {
      const s = latest.current.data.stations[x.station];
      const d = document.createElement('div');
      d.className = 'team-sel';
      d.style.setProperty('--pc', x.color);
      d.innerHTML = `<i class="ts-ring"></i><span class="ts-name">${esc(x.name)}</span>`;
      const mk = new maplibregl.Marker({ element: d }).setLngLat([s.lon, s.lat]).addTo(m);
      d.setAttribute('role', 'img');
      d.setAttribute('aria-label', `${x.name} picked ${s?.en ?? 'a station'}`);
      return mk;
    });
  }, [p.teamSel]);
  useEffect(() => () => { for (const mk of pingMk.current.values()) mk.remove(); for (const mk of selMk.current) mk.remove(); }, []);

  useEffect(() => {
    const c = map.current?.getCanvas();
    if (c) c.style.cursor = p.placing ? 'crosshair' : '';
  }, [p.placing]);

  useEffect(() => {
    const m = map.current;
    if (!m || !p.focus) return;
    m.easeTo({ center: [p.focus.lon, p.focus.lat], zoom: p.focus.zoom ?? Math.max(m.getZoom(), 8), duration: 700, padding: viewPadding() });
  }, [p.focus]);

  return <div ref={el} className="map" />;
}
