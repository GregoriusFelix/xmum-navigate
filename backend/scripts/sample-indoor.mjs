// Writes made-up indoor floor plans for A1 and A2 into data/campus.sample.json (key "indoor").
// They are NOT the real XMUM layouts: they exist so the indoor map can be built and tested
// before real floor plans are traced. Run: node scripts/sample-indoor.mjs
//
// Format, in metres from the building's top-left corner (x to the right, y down):
//   { placeId, name, sample, size: [w, h], floors: [{ id, name }],
//     rooms: [{ id, floor, name, kind, poly: [[x, y]...], door: nodeId, officeId?, venueId? }],
//     nodes: [{ id, floor, at: [x, y], connector?: 'lift' | 'stairs', entrance?: name }],
//     edges: [[nodeId, nodeId]] }   (same-floor walkways; lifts and stairs join floors by connector)
// kind: office | room | toilet | lift | stairs | facility | lobby
import { readFileSync, writeFileSync } from 'node:fs'

const FILE = new URL('../data/campus.sample.json', import.meta.url)
const W = 64, H = 22, HALL = [9, 13]

const rect = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

function building(placeId, name, floorIds, special) {
  const floors = floorIds.map(id => ({ id, name: id === 'G' ? 'Ground floor' : `Floor ${id}` }))
  const rooms = [], nodes = [], edges = []
  for (const { id: f } of floors) {
    const node = (key, at, extra) => { nodes.push({ id: `${f}:${key}`, floor: f, at, ...extra }); return `${f}:${key}` }
    const north = [[0, 8, 'toilet', 'Toilets'], [8, 20], [20, 32], [32, 44], [44, 56], [56, 64, 'stairs', 'Stairs']]
    const south = [[0, 8, 'lift', 'Lift'], [8, 20], [20, 26], f === 'G' ? [26, 38, 'lobby', 'Entrance lobby'] : [26, 38, 'facility', 'Study area'], [38, 50], [50, 64]]
    const hallX = new Set()
    let n = 1
    const add = (side, [x1, x2, kind = 'room', label]) => {
      const cx = (x1 + x2) / 2
      const y = side === 'n' ? HALL[0] : HALL[1]
      const key = `${side}${x1}`
      const pick = special[`${f}:${key}`]
      const roomName = pick?.name || label || `Room ${f}.${String(n++).padStart(2, '0')}`
      const door = kind === 'lift' || kind === 'stairs' ? node(kind, [cx, y], { connector: kind }) : node(key, [cx, y])
      hallX.add(cx)
      edges.push([door, `${f}:h${cx}`])
      rooms.push({ id: `${placeId}-${f}-${key}`, floor: f, name: roomName, kind: pick?.kind || kind, poly: side === 'n' ? rect(x1, 0, x2, HALL[0]) : rect(x1, HALL[1], x2, H), door, ...(pick?.officeId && { officeId: pick.officeId }), ...(pick?.venueId && { venueId: pick.venueId }) })
    }
    north.forEach(bay => add('n', bay))
    south.forEach(bay => add('s', bay))
    const xs = [...hallX].sort((a, b) => a - b)
    xs.forEach(x => node(`h${x}`, [x, (HALL[0] + HALL[1]) / 2]))
    xs.slice(1).forEach((x, i) => edges.push([`${f}:h${xs[i]}`, `${f}:h${x}`]))
    if (f === 'G') edges.push([node('entrance', [32, H], { entrance: 'Main entrance' }), `${f}:s26`])
  }
  return { placeId, name, sample: true, size: [W, H], floors, rooms, nodes, edges }
}

const data = JSON.parse(readFileSync(FILE, 'utf8'))
const named = (id, kind = 'office') => ({ ...data.offices.find(o => o.id === id), kind, officeId: id })
data.indoor = [
  building('a', 'A1', ['G', '1', '2'], {
    'G:n20': { name: data.venues.find(v => v.id === 'v2').name, kind: 'room', venueId: 'v2' },
    '1:n32': named('o2'),
    '2:n44': named('o1'),
  }),
  building('b', 'A2', ['G', '1', '2', '3'], {
    '2:s50': named('o3'),
    '3:n44': named('o4'),
  }),
]
data.note = data.note.replace(/( Indoor floor plans are made-up sample layouts\.)?$/, ' Indoor floor plans are made-up sample layouts.')
writeFileSync(FILE, JSON.stringify(data, null, 1) + '\n')
console.log(`Wrote sample indoor plans for ${data.indoor.map(b => b.name).join(', ')}.`)
