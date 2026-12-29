import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { astar, buildGraph, destinationGoals, dijkstra, findRoute, insidePolygon, nodeCoords, routeToNearestGoal, WALK_SPEED_MS, snapToPath, haversine } from '../src/routing.js'
import { recommendVenues } from '../src/venues.js'

const load = () => JSON.parse(readFileSync(new URL('../data/campus.sample.json', import.meta.url), 'utf8'))
const START = [2.8308, 101.7032]

test('A* and Dijkstra agree on cost for every pair of nodes, on both graphs', () => {
  const data = load()
  const coords = nodeCoords(data)
  for (const graph of [buildGraph(data, coords), buildGraph(data, coords, true)]) {
    for (const from of coords.keys()) for (const to of coords.keys()) {
      if (from === to) continue
      const a = astar(graph, from, to, coords)
      const d = dijkstra(graph, from, to)
      assert.ok(a && d, `${from} -> ${to} is reachable`)
      assert.ok(Math.abs(a.cost - d.cost) < 1e-6, `${from} -> ${to}: ${a.cost} vs ${d.cost}`)
    }
  }
})

test('scenic and combined routes are never shorter than the shortest route', () => {
  const data = load()
  for (const place of data.places) {
    const shortest = findRoute(data, { start: START, goalNode: place.node })
    const scenic = findRoute(data, { start: START, goalNode: place.node, mode: 'scenic' })
    const combined = findRoute(data, { start: START, goalNode: place.node, mode: 'combined', spotId: 'k1' })
    assert.equal(shortest.extra, 0)
    assert.ok(scenic.extra >= 0 && combined.extra >= 0)
    assert.equal(scenic.minutes, Math.max(1, Math.round(scenic.distance / WALK_SPEED_MS / 60)))
  }
})

test('a closed path is avoided, and a cut-off destination gives no route', () => {
  const data = load()
  const goal = data.places.find(p => p.id === 'a').node
  const touching = data.paths.features.filter(f => [f.properties.source_node, f.properties.target_node].includes(goal))
  const before = findRoute(data, { start: START, goalNode: goal })
  touching[0].properties.is_closed = true
  const after = findRoute(data, { start: START, goalNode: goal })
  assert.ok(after.distance >= before.distance)
  touching.forEach(f => { f.properties.is_closed = true })
  for (const mode of ['shortest', 'scenic', 'combined']) assert.equal(findRoute(data, { start: START, goalNode: goal, mode, spotId: 'k1' }), null)
})

test('the campus boundary separates on-campus from off-campus points', () => {
  const { boundary } = load()
  assert.equal(insidePolygon(START, boundary), true)
  assert.equal(insidePolygon([3.139, 101.6869], boundary), false)
})

test('venue ranking returns three venues and drops ones that are too small to the bottom', () => {
  const { venues, settings } = load()
  const results = recommendVenues(venues, { participants: 100, eventType: 'Presentation', facilities: ['Projector'], setting: 'indoor' }, settings.weights.literature)
  assert.equal(results.length, 3)
  assert.equal(results[0].venue.name, 'Sample Main Hall')
  assert.ok(results[0].score > results[1].score)
})

test('a building with entrances routes to its nearest door and ends at that door', () => {
  const data = load()
  const place = data.places.find(p => p.id === 'a')
  const coords = nodeCoords(data)
  // Test-only doors: one on the building's own path node, one on the node farthest from the start.
  const far = [...coords.entries()].sort((x, y) => Math.hypot(y[1][0] - START[0], y[1][1] - START[1]) - Math.hypot(x[1][0] - START[0], x[1][1] - START[1]))[0][1]
  place.entrances = [{ id: 'a-far', name: 'Far door', coords: far }, { id: 'a-near', name: 'Near door', coords: coords.get(place.node) }]
  const goals = destinationGoals(data, 'a')
  assert.equal(goals.length, 2)
  const best = routeToNearestGoal(data, { start: START }, goals)
  assert.deepEqual(best.goal.end, coords.get(place.node))
  assert.deepEqual(best.route.points.at(-1), coords.get(place.node))
  // Asking for one door routes there even when another is closer.
  const farOnly = routeToNearestGoal(data, { start: START }, destinationGoals(data, 'a-far'))
  assert.deepEqual(farOnly.route.points.at(-1), far)
  assert.ok(farOnly.route.distance >= best.route.distance)
  // Offices inside the building use the same doors; a building without entrances keeps its node.
  const office = data.offices.find(o => o.placeId === 'a')
  if (office) assert.equal(destinationGoals(data, office.id).length, 2)
  assert.deepEqual(destinationGoals(data, 'b'), [{ node: data.places.find(p => p.id === 'b').node }])
})

test('route distances are whole metres', () => {
  const data = load()
  const place = data.places.find(p => p.id === 'a')
  for (const mode of ['shortest', 'scenic']) {
    const r = findRoute(data, { start: START, goalNode: place.node, mode })
    assert.ok(Number.isInteger(r.distance) && Number.isInteger(r.extra))
  }
})

test('a scenic spot can be a destination, and the route ends at the spot', () => {
  const data = load()
  const spot = data.spots[0]
  const goals = destinationGoals(data, spot.id)
  assert.equal(goals.length, 1)
  assert.deepEqual(goals[0].end, [spot.lat, spot.lng])
  const best = routeToNearestGoal(data, { start: START }, goals)
  assert.ok(best && best.route.distance > 0)
})

test('a start beside a path joins that path instead of walking back to a junction', () => {
  const data = load()
  const feature = data.paths.features.find(f => f.properties.type === 'walkway' && f.geometry.coordinates.length >= 2)
  const [[lng1, lat1], [lng2, lat2]] = feature.geometry.coordinates
  const start = [(lat1 + lat2) / 2, (lng1 + lng2) / 2]
  const snap = snapToPath(data, start)
  assert.ok(snap.d < 1)
  const route = findRoute(data, { start, goalNode: data.places[0].node })
  assert.ok(route)
  assert.ok(haversine(route.points[0], route.points[1]) < 25)
})
