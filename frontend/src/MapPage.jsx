import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, BedDouble, CircleHelp, Briefcase, Building2, CornerUpLeft, CornerUpRight, Flag, Footprints, Layers, LocateFixed, Navigation, RotateCcw, Star, Users, Utensils, X } from 'lucide-react';
import CampusMap from './CampusMap.jsx';
import { requestCompass } from './ARGuide.jsx';
import MapSearch from './MapSearch.jsx';
import { adminToken, api, destinationDetail, insideCampus } from './api.js';
import { ViewToggle } from './FeaturePages.jsx';
import { directions, metres } from './geo.js';
import Tour, { tourSeen } from './Tour.jsx';
import { floorLabel } from './IndoorPage.jsx';

const MODES = [['shortest', 'Shortest'], ['scenic', 'Scenic'], ['combined', 'Scenic stop']];
const CATEGORIES = [['place', 'Buildings', Building2], ['residence', 'Residences', BedDouble], ['office', 'Offices', Briefcase], ['venue', 'Venues', Users], ['stall', 'Food', Utensils]];
const STEP_ICONS = { start: ArrowUp, left: CornerUpLeft, right: CornerUpRight, arrive: Flag };
const LOCATION_MESSAGES = {
  locating: 'Finding your location…',
  denied: 'Routing needs your location. Allow location for this site in your browser settings (the icon beside the address), then reload the page.',
  unavailable: 'Your location is unavailable, and routing needs it. Check that GPS is switched on.',
  'off-campus': 'Routing works only on campus. You can still search and browse places; walking routes start once you are on campus.',
};
const ROUTE_ERRORS = {
  no_route: 'No open path reaches this destination right now.',
  off_campus: LOCATION_MESSAGES['off-campus'],
  unauthorized: 'Your admin session ended. Log in again to use a test start.',
};

export default function MapPage({ campus }) {
  const [selected, setSelected] = useState(() => campus.destinations.find(item => item.id === new URLSearchParams(window.location.search).get('destination')) || null);
  const [category, setCategory] = useState('place');
  const [mode, setMode] = useState('shortest');
  const [spotId, setSpotId] = useState(campus.spots[0]?.id);
  const [spotCard, setSpotCard] = useState(null);
  const [gps, setGps] = useState({ status: 'locating' });
  const [testStart, setTestStart] = useState(null);
  const [picking, setPicking] = useState(false);
  const [route, setRoute] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [expanded, setExpanded] = useState(true);
  // Phone bottom sheet: dragged by its handle or title row. collapseBy is how far it slides down to show only the title.
  const sheet = useRef(null);
  const sheetContent = useRef(null);
  const drag = useRef(null);
  const dragged = useRef(false);
  const [collapseBy, setCollapseBy] = useState(0);
  const [dragY, setDragY] = useState(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const map = useRef(null);

  // First visit: the tour starts once the map has drawn its building pins, so it can point at them.
  useEffect(() => {
    if (tourSeen()) return;
    const began = Date.now();
    const timer = setInterval(() => {
      if (document.querySelector('.map-pin') || Date.now() - began > 8000) { clearInterval(timer); setTourOpen(true); }
    }, 300);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) { setGps({ status: 'unavailable' }); return; }
    const watch = navigator.geolocation.watchPosition(
      at => setGps({ status: 'ok', coords: [at.coords.latitude, at.coords.longitude], accuracy: at.coords.accuracy }),
      error => setGps({ status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, []);

  const onCampus = gps.coords && insideCampus(gps.coords, campus.boundary);
  const start = testStart || (onCampus ? gps.coords : null);
  // Rounded to about 11 m so GPS jitter does not refetch the route.
  const startKey = start?.map(n => n.toFixed(4)).join();
  const via = mode === 'combined' ? spotId : undefined;

  // The route the user asked for: destination, mode and scenic stop. A new one clears the old line and refits the map;
  // a new start while walking only swaps the line in place, so the map does not jump or flicker as the GPS updates.
  const routeKey = selected && [selected.id, mode, via].join('|');
  const shownKey = useRef(null);
  useEffect(() => {
    if (routeKey !== shownKey.current) { setRoute(null); shownKey.current = routeKey; }
    setRouteError('');
    if (!selected || !start) return;
    let stale = false;
    api('/route', { method: 'POST', body: { start, destinationId: selected.id, mode, spotId: via, manualStart: Boolean(testStart) } })
      .then(found => { if (!stale) setRoute({ ...found, key: routeKey }); })
      .catch(error => { if (!stale) setRouteError(ROUTE_ERRORS[error.code] || 'The route could not load. Check your connection and try again.'); });
    return () => { stale = true; };
  }, [selected?.id, startKey, mode, via]);

  const setDestination = item => {
    // A new destination starts on the shortest route, so a scenic choice for the last place does not carry over.
    if (selected && item?.id !== selected.id) setMode('shortest');
    setSelected(item);
    setExpanded(true);
    const url = new URL(window.location.href);
    if (item) url.searchParams.set('destination', item.id); else url.searchParams.delete('destination');
    window.history.replaceState(null, '', url);
  };
  const locationMessage = start ? '' : LOCATION_MESSAGES[gps.status === 'ok' ? 'off-campus' : gps.status];
  const message = picking ? 'Tap the map where the test route should start.' : locationMessage || routeError || (!route && 'Finding your route…');
  const spot = campus.spots.find(item => item.id === spotId);
  const label = CATEGORIES.find(([kind]) => kind === category)[1];
  const steps = route && selected ? directions(route.points, campus.places, selected.name) : [];
  const browse = kind => { setCategory(kind); setDestination(null); };
  const categoryButtons = CATEGORIES.map(([kind, name, Icon]) => <button key={kind} data-kind={kind} aria-pressed={!selected && category === kind} onClick={() => browse(kind)}><span className="category-icon"><Icon size={18} strokeWidth={1.75} aria-hidden="true" /></span>{name}</button>);

  useLayoutEffect(() => {
    const element = sheet.current;
    if (!element) return;
    const measure = () => { if (sheetContent.current) setCollapseBy(Math.max(0, element.offsetHeight - sheetContent.current.offsetTop)); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const startDrag = event => {
    dragged.current = false;
    if (event.button !== 0 || !window.matchMedia('(max-width: 999px)').matches || event.target.closest('.route-sheet-top :is(button, a, select)')) return;
    const from = expanded ? 0 : collapseBy;
    drag.current = { startY: event.clientY, from, at: from, lastY: event.clientY, lastT: performance.now(), speed: 0, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = event => {
    const d = drag.current;
    if (!d) return;
    const delta = event.clientY - d.startY;
    if (!d.moved && Math.abs(delta) < 6) return;
    d.moved = true;
    const now = performance.now();
    d.speed = (event.clientY - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = event.clientY; d.lastT = now;
    d.at = Math.min(collapseBy, Math.max(0, d.from + delta));
    setDragY(d.at);
  };
  // Let go above halfway and it opens, below and it closes; a quick flick wins over position.
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    dragged.current = true;
    setExpanded(Math.abs(d.speed) > 0.35 ? d.speed < 0 : d.at < collapseBy / 2);
    setDragY(null);
  };
  const dragProps = { onPointerDown: startDrag, onPointerMove: moveDrag, onPointerUp: endDrag, onPointerCancel: endDrag };

  return <section className="map-section map-page" aria-label="Campus route planner">
    <h1 className="visually-hidden">XMUM campus map</h1>
    <div className="map-workspace">
      <MapSearch destinations={campus.destinations} selected={selected} position={start} onSelect={setDestination} onClear={() => setDestination(null)} />
      <div className="map-chips" role="group" aria-label="Browse by type">{categoryButtons}</div>
      <div className="map-layers">
        <button className="icon-button" aria-label="Outdoor or indoor map" aria-expanded={layersOpen} onClick={() => setLayersOpen(!layersOpen)}><Layers size={20} aria-hidden="true" /></button>
        {layersOpen && <ViewToggle officeId={selected?.kind === 'office' ? selected.id : undefined} />}
      </div>
      <div className="hero-map">
        <CampusMap campus={campus} selected={selected} route={route} position={gps.coords} accuracy={gps.accuracy} testStart={testStart} spotId={via}
          onMap={instance => { map.current = instance; }}
          onSelect={setDestination} onSpot={id => { setSpotCard(id); setExpanded(true); }}
          onPick={picking ? at => { setTestStart(at); setPicking(false); } : undefined}>
          <div ref={sheet} className={`route-sheet${dragY !== null ? ' is-dragging' : ''}`} style={{ '--sheet-y': `${dragY ?? (expanded ? 0 : collapseBy)}px` }}>
            <button className="locate-fab" aria-label="Show my location" disabled={!gps.coords} onClick={() => { requestCompass(); map.current?.setView(gps.coords, 18); }}><LocateFixed size={24} aria-hidden="true" /></button>
            <button className="sheet-handle" aria-label={expanded ? 'Collapse panel' : 'Expand panel'} aria-expanded={expanded} {...dragProps} onClick={() => { if (dragged.current) dragged.current = false; else setExpanded(!expanded); }}><span /></button>
            {spotCard ? <SpotCard key={spotCard} spot={campus.spots.find(item => item.id === spotCard)} canStop={Boolean(selected) && selected.kind !== 'spot'}
              onClose={() => setSpotCard(null)}
              onDirections={() => { setDestination(campus.destinations.find(item => item.id === spotCard)); setSpotCard(null); }}
              onStop={() => { setSpotId(spotCard); setMode('combined'); setSpotCard(null); }} /> : <>
            <div className="route-sheet-top" {...dragProps}>
              <div>{selected ? <><Footprints size={18} aria-hidden="true" /><strong>{selected.name}</strong></> : <h2 className="explore-title">Explore XMUM</h2>}</div>
              <div>
                {adminToken() && <button className="reset-button" aria-pressed={picking} onClick={() => setPicking(!picking)}><LocateFixed size={14} aria-hidden="true" /> Test start</button>}
                {!selected && <button className="reset-button" onClick={() => setTourOpen(true)}><CircleHelp size={14} aria-hidden="true" /> App tour</button>}
                {(selected || testStart) && <button className="reset-button" onClick={() => { setDestination(null); setTestStart(null); setPicking(false); }}><RotateCcw size={14} aria-hidden="true" /> Close</button>}
              </div>
            </div>
            <div ref={sheetContent} className="route-sheet-content" {...(expanded ? {} : { inert: '' })}>
              {selected ? <>
                <div className="route-modes" role="group" aria-label="Route type">
                  {MODES.map(([value, name]) => <button key={value} aria-pressed={mode === value} onClick={() => setMode(value)}>{name}</button>)}
                </div>
                {mode === 'combined' && <div className="spot-picker">
                  {spot?.photo && <img src={spot.photo} alt="" width="48" height="48" />}
                  <div><label htmlFor="spot-select">Stop at a scenic spot, or tap a star on the map</label>
                    <select id="spot-select" value={spotId} onChange={event => setSpotId(event.target.value)}>{campus.spots.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                </div>}
                <div aria-live="polite" aria-atomic="true">
                  {message ? <p className="empty-route">{message}</p> : <>
                    <div className="route-stats">
                      <div><strong>{route.minutes}<small> min</small></strong><span>Walking time</span></div>
                      <div><strong>{route.distance}<small> m</small></strong><span>{mode === 'shortest' ? 'Distance' : route.extra ? `+${route.extra} m vs shortest` : 'Same as shortest'}</span></div>
                      <span className="walking-label"><Footprints size={16} aria-hidden="true" /> {testStart ? 'Test start' : 'Your location'}</span>
                    </div>
                    {mode !== 'shortest' && !route.extra && <p className="route-office">{mode === 'scenic' ? 'The shortest route already passes the best-rated spots nearby, so the scenic route is the same.' : 'This stop is already on your shortest route, so it adds no extra walking.'}</p>}
                    {selected.kind === 'office' && <p className="route-office">{selected.place.name}, {floorLabel(selected.floor)}. <a href={`/offices?office=${encodeURIComponent(selected.id)}`}>See floor plan and directions</a></p>}
                  </>}
                </div>
                {!message && steps.length > 0 && <details className="route-steps">
                  <summary>Directions <small>{steps.length - 1} steps</small></summary>
                  <ol>{steps.map((step, i) => {
                    const Icon = STEP_ICONS[step.kind];
                    return <li key={i}><button onClick={() => map.current?.setView(step.point, 18)}>
                      <Icon size={18} strokeWidth={2} aria-hidden="true" /><span>{step.text}</span>{step.kind !== 'arrive' && <small>{metres(step.metres)}</small>}
                    </button></li>;
                  })}</ol>
                </details>}
              </> : <>
                {locationMessage && <p className="explore-note" role="status">{locationMessage}</p>}
                <div className="category-grid" role="group" aria-label="Browse by type">{categoryButtons}</div>
                <p className="explore-label">{label}</p>
                <div className="explore-cards">
                  {campus.destinations.filter(item => item.kind === category).map(item => <button key={item.id} onClick={() => setDestination(item)}>
                    <Navigation size={18} aria-hidden="true" /><strong>{item.name}</strong><small>{destinationDetail(item)}</small>
                  </button>)}
                </div>
              </>}
            </div></>}
          </div>
        </CampusMap>
      </div>
    </div>
    {tourOpen && <Tour onClose={() => setTourOpen(false)} />}
  </section>;
}

const TIMES = [['morning', 'Morning'], ['noon', 'Noon'], ['night', 'Night']];
const timeNow = () => { const h = new Date().getHours(); return h >= 6 && h < 11 ? 'morning' : h >= 11 && h < 19 ? 'noon' : 'night'; };

// Opens when a star is tapped: the spot's photos by time of day, its survey rating, a short description and the route buttons.
function SpotCard({ spot, canStop, onClose, onDirections, onStop }) {
  const photos = spot?.photos || {};
  const times = TIMES.filter(([key]) => photos[key]);
  const [time, setTime] = useState(() => (photos[timeNow()] ? timeNow() : times[0]?.[0]));
  if (!spot) return null;
  return <div className="spot-card" role="dialog" aria-label={spot.name}>
    <div className="spot-card-head">
      <h2>{spot.name}</h2>
      <button className="icon-button" aria-label="Close" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </div>
    <p className="spot-card-score"><Star size={16} aria-hidden="true" fill="currentColor" /> <strong>{spot.score.toFixed(2)}</strong> / 5 scenery rating{spot.respondents ? ` from ${spot.respondents} survey respondents` : ''}</p>
    <div className="spot-card-actions">
      <button className="button primary" onClick={onDirections}><Navigation size={18} aria-hidden="true" /> Directions</button>
      {canStop && <button className="button secondary" onClick={onStop}><Footprints size={18} aria-hidden="true" /> Stop here on the way</button>}
    </div>
    <div className="spot-card-photo">
      {photos[time] ? <img src={photos[time]} alt={`${spot.name} in the ${time === 'noon' ? 'afternoon' : time}`} /> : spot.photo && <img src={spot.photo} alt={spot.name} />}
    </div>
    {times.length > 1 && <div className="spot-card-times" role="group" aria-label="Time of day">
      {times.map(([key, name]) => <button key={key} aria-pressed={time === key} onClick={() => setTime(key)}>{name}</button>)}
    </div>}
    {spot.description && <p className="spot-card-text">{spot.description}</p>}
  </div>;
}
