import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { indoorRoute } from '../src/indoor.js'

const { indoor, offices } = JSON.parse(readFileSync(new URL('../data/campus.sample.json', import.meta.url), 'utf8'))

test('every room in every indoor plan can be reached from every entrance', () => {
  for (const building of indoor) {
    const entrances = building.nodes.filter(n => n.entrance)
    assert.ok(entrances.length, `${building.name} has an entrance`)
    for (const entrance of entrances) for (const room of building.rooms) {
      const route = indoorRoute(building, entrance.id, room.id)
      assert.ok(route, `${building.name}: ${entrance.entrance} -> ${room.name} (${room.floor})`)
      assert.equal(route.steps.at(-1).kind, 'arrive')
      assert.deepEqual(route.legs.at(-1).points.at(-1), building.nodes.find(n => n.id === room.door).at)
    }
  }
})

test('each office sits on the floor its record gives, and the route there changes floor', () => {
  // Only offices that are linked to a room on an indoor floor plan are checked here.
  for (const office of offices) {
    const building = indoor.find(b => b.placeId === office.placeId)
    const room = building?.rooms.find(r => r.officeId === office.id)
    if (!room) continue
    assert.equal(room.floor, String(office.floor), office.name)
    // Start at the building's first ground-floor entrance (A1 and A2 name it G:entrance; B1 has several).
    const start = building.nodes.find(n => n.floor === 'G' && n.entrance).id
    const route = indoorRoute(building, start, room.id)
    assert.deepEqual([route.legs[0].floor, route.legs.at(-1).floor], ['G', room.floor])
    assert.ok(route.steps.some(step => step.kind === 'lift' || step.kind === 'stairs'), `${office.name} needs a floor change`)
  }
})

test('turn and arrival sides follow the plan (y grows downwards)', () => {
  const a1 = indoor.find(b => b.placeId === 'a')
  // From the entrance on the south wall you walk north into the corridor; the stairs are east, so turn right.
  const toAdmissions = indoorRoute(a1, 'G:entrance', 'a-2-n44')
  assert.match(toAdmissions.steps[0].text, /turn right/)
  // Walking west along the corridor, rooms on the north side are on your right.
  assert.match(toAdmissions.steps.at(-1).text, /on your right$/)
})

test('unknown rooms or start points give no route', () => {
  assert.equal(indoorRoute(indoor[0], 'G:entrance', 'nope'), null)
  assert.equal(indoorRoute(indoor[0], 'nope', indoor[0].rooms[0].id), null)
})

test('in a building with several stairways, each stairway only links to itself', () => {
  const b1 = indoor.find(b => b.placeId === 'e')
  if (!b1) return
  // From the ground floor to Floor 3 by the north-east stairs, the route never jumps to another stairway.
  const room = b1.rooms.find(r => r.floor === '3' && r.code === '3-S-NE')
  const route = indoorRoute(b1, 'G:G-S-NE', room.id)
  assert.ok(route)
  assert.equal(route.distance, 0)
  assert.deepEqual(route.legs.map(l => l.floor), ['G', '1', '2', '3'])
})
