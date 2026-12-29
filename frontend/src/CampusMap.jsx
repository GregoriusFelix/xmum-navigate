import { useEffect, useRef, useState } from 'react';
import { Compass, Info, Minus, Plus } from 'lucide-react';
import { headingFrom } from './ARGuide.jsx';

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z"/></svg>';

let leafletPromise;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) leafletPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => reject(new Error('Map loading timed out')), 12000);
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
    script.onload = () => { clearTimeout(timeout); resolve(window.L); };
    script.onerror = () => { clearTimeout(timeout); reject(new Error('Map unavailable')); };
    document.head.appendChild(script);
  });
  return leafletPromise;
}

// Draws each corner of the route as a short curve (at most 4 m), so the line reads as a walk rather than a zig-zag.
// Only the drawing changes: the start, the end and the route itself stay exactly the same.
export function roundCorners(points, radius = 4) {
  if (points.length < 3) return points;
  const m = 111320, kx = Math.cos(points[0][0] * Math.PI / 180);
  const dist = (a, b) => Math.hypot((b[0] - a[0]) * m, (b[1] - a[1]) * m * kx);
  const toward = (a, b, d) => { const t = d / dist(a, b); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [prev, at, next] = [points[i - 1], points[i], points[i + 1]];
    const d1 = dist(prev, at), d2 = dist(at, next);
    if (d1 < 0.05 || d2 < 0.05) { out.push(at); continue; }
    const r = Math.min(radius, d1 * 0.4, d2 * 0.4);
    const a = toward(at, prev, r), b = toward(at, next, r);
    for (let s = 0; s <= 4; s++) {
      const t = s / 4, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * at[0] + t * t * b[0], u * u * a[1] + 2 * u * t * at[1] + t * t * b[1]]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export default function CampusMap({ campus, selected, route, position, accuracy, testStart, spotId, onMap, onSelect, onSpot, onPick, children }) {
  const element = useRef(null);
  const mapRef = useRef(null);
  const layers = useRef({});
  const markersRef = useRef([]);
  const handlers = useRef({});
  handlers.current = { onSelect, onSpot, onPick };
  const [status, setStatus] = useState('loading');
  const [zoom, setZoom] = useState(16);
  // Pad by what the sheet covers: the bottom on phones, the left side where it is a side panel on desktop.
  const fit = points => {
    const sheet = element.current.parentElement.querySelector('.route-sheet')?.getBoundingClientRect();
    const side = sheet && window.matchMedia('(min-width: 1000px)').matches;
    const left = side ? sheet.right - element.current.getBoundingClientRect().left + 24 : 24;
    const covered = sheet && !side ? window.innerHeight - sheet.top : 0;
    mapRef.current.fitBounds(points, { paddingTopLeft: [left, side ? 80 : 180], paddingBottomRight: [64, Math.max(48, covered + 24)], maxZoom: 17, animate: false });
  };
  const fitCampus = () => fit(campus.places.map(place => place.coords));

  useEffect(() => {
    let cancelled = false;
    let observer;
    loadLeaflet().then(L => {
      if (cancelled) return;
      // zoomSnap 0.25 lets a pinch stop where the fingers stop instead of jumping to the next whole level.
      const map = L.map(element.current, { zoomControl: false, attributionControl: false, zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 15, maxZoom: 19, maxBounds: L.latLngBounds(campus.boundary).pad(1.5), maxBoundsViscosity: 1, scrollWheelZoom: false });
      mapRef.current = map;
      onMap?.(map);
      fitCampus();
      setZoom(map.getZoom());
      map.on('zoomend', () => setZoom(map.getZoom()));
      // A pinch zoom on some phones leaves the route clipped to the old view; redrawing after each move fixes it.
      map.on('zoomend', () => layers.current.route?.eachLayer(line => line.redraw()));
      map.on('click', event => handlers.current.onPick?.([event.latlng.lat, event.latlng.lng]));
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 });
      tiles.on('tileerror', () => { if (!cancelled) setStatus('tiles-error'); });
      tiles.on('load', () => { if (!cancelled) setStatus(tiles._tiles && Object.values(tiles._tiles).some(t => t.el.naturalWidth) ? 'ready' : 'tiles-error'); });
      tiles.addTo(map);

      const tokens = getComputedStyle(document.documentElement);
      // The campus walkways come from the student's GPS-recorded dataset and are drawn over the basemap, because
      // the footpaths printed on the OpenStreetMap tiles are incomplete and sometimes in the wrong place.
      const walkways = campus.paths.features.filter(feature => feature.properties.type === 'walkway' && !feature.properties.is_closed)
        .map(feature => feature.geometry.coordinates.map(([lng, lat]) => [lat, lng]));
      L.polyline(walkways, { className: 'walkway-casing', weight: 7, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(map);
      L.polyline(walkways, { className: 'walkway-line', weight: 3.5, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(map);
      // Closed paths are marked with a dashed line.
      campus.paths.features.filter(feature => feature.properties.is_closed).forEach(feature => {
        const line = feature.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        L.polyline(line, { color: tokens.getPropertyValue('--map-route').trim(), weight: 5, dashArray: '2 10', lineCap: 'round', interactive: false }).addTo(map);
      });
      campus.places.forEach((place, i) => {
        // Dorm blocks stand about 50 m apart, so their pins are smaller to stay clear of each other.
        const small = place.type === 'Residence';
        const size = small ? 36 : 48;
        const marker = L.marker(place.coords, { keyboard: false, icon: L.divIcon({ className: 'campus-marker', html: `<button type="button" class="map-pin${small ? ' is-small' : ''}">${place.code || String.fromCharCode(65 + i)}</button><span class="pin-label"></span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }) }).addTo(map);
        const button = marker.getElement().querySelector('button');
        button.setAttribute('aria-label', `Route to ${place.name}`);
        marker.getElement().querySelector('.pin-label').textContent = place.name;
        button.addEventListener('click', event => { event.stopPropagation(); handlers.current.onSelect({ ...place, kind: 'place', place }); });
        markersRef.current.push({ marker, id: place.id });
      });
      campus.spots.forEach(spot => {
        const marker = L.marker([spot.lat, spot.lng], { keyboard: false, zIndexOffset: 500, icon: L.divIcon({ className: 'spot-marker', html: `<button type="button" class="spot-pin">${STAR}</button>`, iconSize: [40, 40], iconAnchor: [20, 20] }) }).addTo(map);
        const button = marker.getElement().querySelector('button');
        button.setAttribute('aria-label', `Scenic spot ${spot.name}: photos and directions`);
        button.addEventListener('click', event => { event.stopPropagation(); handlers.current.onSpot(spot.id); });
        markersRef.current.push({ marker, id: spot.id });
      });
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(element.current);
      setStatus('ready');
    }).catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; observer?.disconnect(); mapRef.current?.remove(); mapRef.current = null; markersRef.current = []; layers.current = {}; };
  }, []);

  useEffect(() => {
    markersRef.current.forEach(({ marker, id }) => marker.getElement()?.classList.toggle('is-selected', id === selected?.place.id || id === spotId));
  }, [selected, spotId, status]);

  // Each overlay is rebuilt from its prop, so the map never shows a stale route or dot.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !window.L) return;
    const L = window.L;
    const tokens = getComputedStyle(document.documentElement);
    const dot = (className, html, size) => L.divIcon({ className, html, iconSize: size, iconAnchor: [size[1] / 2, size[1] / 2] });
    ['route', 'testStart', 'doors'].forEach(key => { layers.current[key]?.remove(); delete layers.current[key]; });
    if (route) {
      const line = roundCorners(route.points);
      layers.current.route = L.layerGroup([
        L.polyline(line, { color: tokens.getPropertyValue('--map-route-casing').trim(), weight: 9, lineCap: 'round', lineJoin: 'round', interactive: false, noClip: true, smoothFactor: 0.5 }),
        L.polyline(line, { color: tokens.getPropertyValue('--map-route').trim(), weight: 4, lineCap: 'round', lineJoin: 'round', interactive: false, noClip: true, smoothFactor: 0.5 }),
      ]).addTo(map);
    }
    if (testStart) layers.current.testStart = L.marker(testStart, { interactive: false, keyboard: false, icon: dot('sample-start', '<span>S</span><strong>Test start</strong>', [120, 36]) }).addTo(map);
    // The chosen building's doors, so users can see which side the route ends on.
    const doors = selected?.place?.entrances || [];
    if (doors.length) layers.current.doors = L.layerGroup(doors.map(door => L.marker(door.coords, { interactive: false, keyboard: false, icon: dot('door-dot', '', [14, 14]) }))).addTo(map);
  }, [route, testStart?.join(), selected?.place?.id, status]);

  // The position dot is moved, not rebuilt, so a GPS update every second does not redraw the route.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !window.L) return;
    const L = window.L;
    if (!position) {
      layers.current.position?.remove(); layers.current.accuracy?.remove();
      delete layers.current.position; delete layers.current.accuracy;
      return;
    }
    // A faint circle shows how far off the GPS fix may be (capped so a poor fix does not cover the campus).
    const radius = Math.min(accuracy || 0, 100);
    if (layers.current.accuracy) layers.current.accuracy.setLatLng(position).setRadius(radius);
    else if (radius) layers.current.accuracy = L.circle(position, { radius, interactive: false, className: 'you-accuracy', weight: 1 }).addTo(map);
    if (layers.current.position) layers.current.position.setLatLng(position);
    else layers.current.position = L.marker(position, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'you-marker', html: '<span class="you-cone"></span><span class="you-dot"></span>', iconSize: [120, 120], iconAnchor: [60, 60] }) }).addTo(map);
  }, [position?.join(), accuracy, status]);

  // The faded cone shows which way the phone faces, from its compass. It stays hidden until the compass reports.
  useEffect(() => {
    const kind = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    let frame = 0;
    let last = null;
    const onTurn = event => {
      const heading = headingFrom(event);
      if (heading == null) return;
      last = heading;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const marker = layers.current.position?.getElement();
        if (!marker) return;
        marker.style.setProperty('--heading', `${last}deg`);
        marker.classList.add('has-heading');
      });
    };
    window.addEventListener(kind, onTurn);
    return () => { window.removeEventListener(kind, onTurn); cancelAnimationFrame(frame); };
  }, []);

  // Fit the map once per asked-for route; later updates of the same route (new start while walking) leave the view alone.
  const fitted = useRef(null);
  useEffect(() => {
    if (!route || !mapRef.current) { if (!route) fitted.current = null; return; }
    if (route.key && route.key === fitted.current) return;
    fitted.current = route.key || null;
    fit(route.points);
  }, [route]);
  // Pins shrink as the map zooms out, like common map apps: small dots when far, labelled circles when near.
  useEffect(() => { if (element.current) element.current.dataset.zoomTier = zoom < 15.75 ? 'far' : zoom < 17 ? 'mid' : 'near'; }, [zoom]);

  const enabled = status === 'ready' || status === 'tiles-error';
  return <div className="map-stage" id="campus-map" role="region" aria-label="Campus map">
    <div className="map-canvas" ref={element} />
    {status !== 'ready' && <div className="map-status" role="status"><Info size={16} aria-hidden="true" /><span>{status === 'loading' ? 'Loading the campus map…' : 'The map could not load. Check your connection and reload.'}</span></div>}
    <div className="map-controls"><button className="icon-button" aria-label="Reset map view" disabled={!enabled} onClick={fitCampus}><Compass size={20} aria-hidden="true" /></button><div className="zoom-controls"><button className="icon-button" disabled={!enabled || zoom >= 19} aria-label="Zoom in" onClick={() => mapRef.current.zoomIn()}><Plus size={20} aria-hidden="true" /></button><button className="icon-button" disabled={!enabled || zoom <= 15} aria-label="Zoom out" onClick={() => mapRef.current.zoomOut()}><Minus size={20} aria-hidden="true" /></button></div></div>
    {children}
  </div>;
}
