import { dijkstra } from './routing.js'

const WALK_SPEED_MS = 1.3 // usual outdoor walking speed (Murtagh et al., 2021)
// Changing floor costs time, not walking distance, so each floor by lift or stairs carries a cost
// in metre-equivalents (seconds at walking pace). Placeholder values until timed on campus.
const CONNECTOR_COST = { lift: 8, stairs: 10 }
const TURN_DEG = 35
const LANDMARK_M = 4

const dist = ([x1, y1], [x2, y2]) => Math.hypot(x2 - x1, y2 - y1)

export function indoorGraph(building) {
  const nodes = new Map(building.nodes.map(n => [n.id, n]))
  const floorIndex = new Map(building.floors.map((f, i) => [f.id, i]))
  const graph = new Map()
  const add = (from, to, cost, length) => {
    if (!graph.has(from)) graph.set(from, [])
    graph.get(from).push({ from, to, cost, length })
  }
  for (const [a, b] of building.edges) {
    const length = dist(nodes.get(a).at, nodes.get(b).at)
    add(a, b, length, length)
    add(b, a, length, length)
  }
  // Lift and stair nodes on neighbouring floors are linked. A building with several stairways or lifts
  // names each one with a shaft id, so only nodes of the same shaft are linked.
  const byConnector = new Map()
  for (const n of building.nodes) if (n.connector) {
    const key = `${n.connector}:${n.shaft ?? ''}`
    byConnector.set(key, [...(byConnector.get(key) || []), n])
  }
  for (const [key, list] of byConnector) {
    const kind = key.split(':')[0]
    list.sort((p, q) => floorIndex.get(p.floor) - floorIndex.get(q.floor))
    for (let i = 1; i < list.length; i++) {
      const cost = CONNECTOR_COST[kind]
      add(list[i - 1].id, list[i].id, cost, 0)
      add(list[i].id, list[i - 1].id, cost, 0)
    }
  }
  return { graph, nodes, floorIndex }
}

// The room or connector whose door is nearest a point, used to name turns ("near Toilets").
function landmark(building, node, exclude) {
  let best = null
  for (const room of building.rooms) {
    if (room.floor !== node.floor || room.door === exclude || room.kind === 'lobby') continue
    const door = building.nodes.find(n => n.id === room.door)
    const d = dist(door.at, node.at)
    if (d <= LANDMARK_M && (!best || d < best.d)) best = { d, name: room.name }
  }
  return best?.name
}

// Positive cross product means a right turn, because y grows downwards on floor plans.
const turnOf = (a, b, c) => {
  const [ux, uy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]]
  const [vx, vy] = [c.at[0] - b.at[0], c.at[1] - b.at[1]]
  const angle = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180 / Math.PI
  return Math.abs(angle) < TURN_DEG ? null : { side: angle > 0 ? 'right' : 'left', sharp: Math.abs(angle) > 135 }
}

function describe(building, path, room, floorName) {
  const steps = []
  let run = { from: 0, metres: 0 }
  const flush = (to, kind, text) => {
    steps.push({ kind, text, metres: Math.round(run.metres), floor: path[to].floor, points: path.slice(run.from, to + 1).map(n => n.at) })
    run = { from: to, metres: 0 }
  }
  for (let i = 1; i < path.length; i++) {
    const prev = path[i - 1], here = path[i]
    if (prev.floor !== here.floor) {
      if (run.metres >= 1) flush(i - 1, 'straight', `Walk ${Math.round(run.metres)} m to the ${here.connector}`)
      let j = i
      while (j + 1 < path.length && path[j + 1].floor !== path[j].floor) j++
      const up = building.floors.findIndex(f => f.id === path[j].floor) > building.floors.findIndex(f => f.id === prev.floor)
      const verb = here.connector === 'lift' ? 'Take the lift' : `Take the stairs ${up ? 'up' : 'down'}`
      steps.push({ kind: here.connector, text: `${verb} to ${floorName(path[j].floor)}`, metres: 0, floor: path[j].floor, points: [path[j].at] })
      run = { from: j, metres: 0 }
      i = j
      continue
    }
    run.metres += dist(prev.at, here.at)
    // The turn into the room's own door is told as "on your left/right" at the end instead,
    // and the turn into a lift or stairway is covered by "Walk ... to the lift".
    const next = path[i + 1]
    if (i >= path.length - 2 || next.floor !== here.floor || (next.connector && path[i + 2]?.floor !== next.floor)) continue
    const turn = turnOf(prev, here, next)
    if (!turn) continue
    const turnWords = `${turn.sharp ? 'make a sharp' : 'turn'} ${turn.side}`
    const leaving = path[run.from].connector
    let text
    if (leaving && run.metres < 4) text = `Leave the ${leaving} and ${turnWords}`
    else {
      const near = landmark(building, here, room.door)
      const words = `${turnWords}${near ? ` near ${near}` : ''}`
      text = run.metres >= 1 ? `Walk ${Math.round(run.metres)} m, then ${words}` : words[0].toUpperCase() + words.slice(1)
    }
    flush(i, turn.side, text)
  }
  const [a, b, c] = path.length >= 3 ? path.slice(-3) : []
  const side = c && a.floor === c.floor && b.floor === c.floor ? turnOf(a, b, c)?.side : null
  const where = side ? `is on your ${side}` : 'is ahead'
  flush(path.length - 1, 'arrive', run.metres >= 1 ? `Walk ${Math.round(run.metres)} m. ${room.name} ${where}` : `${room.name} ${where}`)
  return steps
}

// From a start node (an entrance or a lift) to a room. Returns null when no route exists.
export function indoorRoute(building, fromId, roomId) {
  const room = building.rooms.find(r => r.id === roomId)
  const { graph, nodes } = indoorGraph(building)
  if (!room || !nodes.has(fromId)) return null
  const found = fromId === room.door ? { edges: [] } : dijkstra(graph, fromId, room.door)
  if (!found) return null
  const path = [nodes.get(fromId), ...found.edges.map(e => nodes.get(e.to))]
  const floorName = id => building.floors.find(f => f.id === id).name
  const distance = Math.round(found.edges.reduce((sum, e) => sum + e.length, 0))
  const seconds = found.edges.reduce((sum, e) => sum + (e.length ? e.length / WALK_SPEED_MS : e.cost), 0)
  // One line per floor visited, in walking order.
  const legs = []
  for (const n of path) {
    const last = legs[legs.length - 1]
    if (last && last.floor === n.floor) last.points.push(n.at)
    else legs.push({ floor: n.floor, points: [n.at] })
  }
  return { from: fromId, to: roomId, distance, minutes: Math.max(1, Math.round(seconds / 60)), legs, steps: describe(building, path, room, floorName) }
}
