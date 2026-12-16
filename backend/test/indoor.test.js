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
  for (const office of offices) {
    const building = indoor.find(b => b.placeId === office.placeId)
    const room = building.rooms.find(r => r.officeId === office.id)
    assert.equal(room.floor, String(office.floor), office.name)
    const route = indoorRoute(building, 'G:entrance', room.id)
    assert.deepEqual([route.legs[0].floor, route.legs.at(-1).floor], ['G', room.floor])
    assert.ok(route.steps.some(step => step.kind === 'lift' || step.kind === 'stairs'), `${office.name} needs a floor change`)
  }
})

test('turn and arrival sides follow the plan (y grows downwards)', () => {
  const a1 = indoor.find(b => b.placeId === 'a')
  // From the entrance on the south wall you walk north into the corridor; the stairs are east, so turn right.
  const toAdmissions = indoorRoute(a1, 'G:entrance', a1.rooms.find(r => r.officeId === 'o1').id)
  assert.match(toAdmissions.steps[0].text, /turn right/)
  // Walking west along the corridor, rooms on the north side are on your right.
  assert.match(toAdmissions.steps.at(-1).text, /on your right$/)
})

test('unknown rooms or start points give no route', () => {
  assert.equal(indoorRoute(indoor[0], 'G:entrance', 'nope'), null)
  assert.equal(indoorRoute(indoor[0], 'nope', indoor[0].rooms[0].id), null)
})
