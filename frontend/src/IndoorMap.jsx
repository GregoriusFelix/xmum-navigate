import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { loadLeaflet } from './CampusMap.jsx';

// Floor plans are in metres with y growing downwards; Leaflet's flat CRS has lat growing upwards.
const ll = ([x, y]) => [-y, x];
const SERVICE_ICONS = {
  lift: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9.5 3-3 3 3M9 14.5l3 3 3-3"/></svg>',
  stairs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h5v-5h5v-5h6V5"/></svg>',
  toilet: '<span>WC</span>',
};
// A label that would be cut off is hidden until the plan is zoomed in far enough to fit it.
const ruler = document.createElement('canvas').getContext('2d');
function hideClipped(element) {
  for (const label of element.querySelectorAll('.indoor-label')) {
    label.classList.remove('is-clipped');
    if (!label.clientWidth) continue;
    ruler.font = getComputedStyle(label).font;
    const widest = Math.max(...label.textContent.split(' ').map(word => ruler.measureText(word).width));
    if (widest > label.clientWidth || label.scrollHeight > label.clientHeight + 1) label.classList.add('is-clipped');
  }
}
const escape = text => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Space the panels cover, so fitted views keep the route clear of them.
function padding(element) {
  const box = element.getBoundingClientRect();
  const page = element.closest('.indoor-page') || element.parentElement;
  const sheet = page.querySelector('.indoor-sheet')?.getBoundingClientRect();
  const top = page.querySelector('.indoor-top')?.getBoundingClientRect();
  const side = sheet && window.matchMedia('(min-width: 1000px)').matches;
  return {
    paddingTopLeft: [side ? sheet.right - box.left + 24 : 24, (top ? top.bottom - box.top : 0) + 24],
    paddingBottomRight: [side ? 88 : page.querySelector('.indoor-pill.is-connector') ? 112 : 72, side || !sheet ? 24 : Math.max(24, box.bottom - sheet.top + 24)],
  };
}

export default function IndoorMap({ building, floor, route, startId, roomId, focus, onRoom }) {
  const element = useRef(null);
  const mapRef = useRef(null);
  const layers = useRef({});
  const handlers = useRef({});
  handlers.current = { onRoom };
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false, observer;
    loadLeaflet().then(L => {
      if (cancelled) return;
      const map = L.map(element.current, { crs: L.CRS.Simple, zoomControl: false, attributionControl: false, minZoom: 1, maxZoom: 6, zoomSnap: 0.25, scrollWheelZoom: true });
      mapRef.current = map;
      // Labels size themselves in metres: --ppm is pixels per metre at the current zoom.
      const scale = () => {
        const ppm = 2 ** map.getZoom();
        element.current.style.setProperty('--ppm', ppm);
        element.current.classList.toggle('labels-hidden', ppm < 3.5);
        element.current.classList.toggle('labels-tight', ppm < 7);
        hideClipped(element.current);
      };
      map.on('zoomend moveend', scale);
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(element.current);
      setStatus('ready');
      scale();
      // Label widths are measured in the web font, so measure again once it has loaded.
      document.fonts?.ready.then(() => { if (!cancelled) hideClipped(element.current); });
    }).catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; observer?.disconnect(); mapRef.current?.remove(); mapRef.current = null; };
  }, []);

  // The floor itself: building outline, rooms and their labels.
  useEffect(() => {
    const map = mapRef.current, L = window.L;
    if (!map || !building) return;
    layers.current.floor?.remove();
    const [w, h] = building.size;
    const group = L.layerGroup();
    L.polygon([[0, 0], [w, 0], [w, h], [0, h]].map(ll), { className: 'indoor-shell', interactive: false }).addTo(group);
    for (const room of building.rooms.filter(r => r.floor === floor)) {
      const service = ['toilet', 'lift', 'stairs'].includes(room.kind);
      const shape = L.polygon(room.poly.map(ll), { className: `indoor-room is-${room.kind}${room.id === roomId ? ' is-selected' : ''}`, interactive: room.kind !== 'lobby' }).addTo(group);
      if (room.kind !== 'lobby') shape.on('click', () => handlers.current.onRoom?.(room.id));
      const xs = room.poly.map(p => p[0]), ys = room.poly.map(p => p[1]);
      const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      const html = service
        ? `<span class="indoor-service is-${room.kind}" title="${escape(room.name)}">${SERVICE_ICONS[room.kind]}</span>`
        : `<span class="indoor-label${room.id === roomId ? ' is-selected' : ''}${Math.max(...xs) - Math.min(...xs) < 9 ? ' is-narrow' : ''}" style="--w:${Math.max(...xs) - Math.min(...xs)}">${escape(room.name)}</span>`;
      L.marker(ll(centre), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'indoor-label-anchor', html, iconSize: [0, 0] }) }).addTo(group);
    }
    group.addTo(map);
    layers.current.floor = group;
    hideClipped(element.current);
  }, [building, floor, roomId, status]);

  // The route on this floor: a dotted line, where it starts and ends, and where it changes floor.
  useEffect(() => {
    const map = mapRef.current, L = window.L;
    if (!map || !building) return;
    layers.current.route?.remove();
    if (!route) return;
    const group = L.layerGroup();
    const nodeAt = (f, at) => building.nodes.find(n => n.floor === f && n.at[0] === at[0] && n.at[1] === at[1]);
    const floorName = id => building.floors.find(f => f.id === id)?.name;
    route.legs.forEach((leg, i) => {
      if (leg.floor !== floor) return;
      const line = leg.points.map(ll);
      L.polyline(line, { className: 'indoor-route-base', interactive: false }).addTo(group);
      L.polyline(line, { className: 'indoor-route-dots', interactive: false }).addTo(group);
      const next = route.legs[i + 1];
      if (next) {
        const via = nodeAt(leg.floor, leg.points.at(-1))?.connector || 'lift';
        L.marker(line.at(-1), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'indoor-label-anchor', html: `<span class="indoor-pill is-connector">${via === 'lift' ? 'Lift' : 'Stairs'} to ${escape(floorName(next.floor))}</span>`, iconSize: [0, 0] }) }).addTo(group);
      } else {
        const middle = leg.points[Math.floor((leg.points.length - 1) / 2)];
        L.marker(ll(middle), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'indoor-label-anchor', html: `<span class="indoor-pill">${route.minutes} min (${route.distance} m)</span>`, iconSize: [0, 0] }) }).addTo(group);
        L.marker(line.at(-1), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'indoor-end', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 28] }) }).addTo(group);
      }
    });
    const start = building.nodes.find(n => n.id === startId);
    if (start?.floor === floor) L.marker(ll(start.at), { interactive: false, keyboard: false, icon: L.divIcon({ className: 'indoor-start', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(group);
    group.addTo(map);
    layers.current.route = group;
  }, [building, floor, route, startId, status]);

  // Camera: the given points when there are some, otherwise the whole floor.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !building) return;
    const [w, h] = building.size;
    const points = focus?.length ? focus : [[0, 0], [w, h]];
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const bounds = [ll([Math.min(...xs) - 3, Math.max(...ys) + 3]), ll([Math.max(...xs) + 3, Math.min(...ys) - 3])];
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(bounds, { ...padding(element.current), maxZoom: 4, animate: !reduce });
  }, [building, floor, JSON.stringify(focus), status]);

  return <div className="indoor-stage">
    <div className="indoor-canvas" ref={element} role="img" aria-label={`Floor plan of ${building?.name}, ${building?.floors.find(f => f.id === floor)?.name}`} />
    {status !== 'ready' && <div className="map-status indoor-status" role="status"><Info size={16} aria-hidden="true" /><span>{status === 'loading' ? 'Loading the floor plan…' : 'The floor plan could not load. Check your connection and reload.'}</span></div>}
  </div>;
}
