// A* vs Dijkstra benchmark for XMUM Navigate (thesis Section 3.8.4).
// Times only the search itself: the graph is built once before timing.
// Usage (from the backend folder):
//   node bench/benchmark.js                          -> current campus data, all node pairs
//   node bench/benchmark.js --data path/to/campus.json --routes bench/test-routes.json
// Options: --pairs-repeats 10  --route-repeats 101  --warmup 200  --out bench/results
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { astar, dijkstra, buildGraph, nodeCoords } from '../src/routing.js'

const here = dirname(fileURLToPath(import.meta.url))
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? acc.concat([[v.slice(2), a[i + 1]]]) : acc), []))
const dataPath = resolve(args.data || join(here, '../data/campus.sample.json'))
const routesPath = args.routes ? resolve(args.routes) : null
const PAIR_REPEATS = Number(args['pairs-repeats'] || 10)
const ROUTE_REPEATS = Number(args['route-repeats'] || 101)
const WARMUP = Number(args.warmup || 200)
const outDir = resolve(args.out || join(here, 'results'))
mkdirSync(outDir, { recursive: true })

const data = JSON.parse(readFileSync(dataPath, 'utf8'))
const coords = nodeCoords(data)
const graph = buildGraph(data, coords)
const nodes = [...graph.keys()]
const ALG = { dijkstra, astar }

const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const timeOnce = (name, from, to) => {
  const t0 = process.hrtime.bigint()
  const r = ALG[name](graph, from, to, coords)
  return { ms: Number(process.hrtime.bigint() - t0) / 1e6, r }
}
// Runs both algorithms in alternating order so neither always gets the warmer cache.
function measure(from, to, repeats) {
  const times = { dijkstra: [], astar: [] }
  let res = {}
  for (let i = 0; i < repeats; i++) {
    for (const name of i % 2 ? ['astar', 'dijkstra'] : ['dijkstra', 'astar']) {
      const { ms, r } = timeOnce(name, from, to)
      times[name].push(ms); res[name] = r
    }
  }
  const d = res.dijkstra, a = res.astar
  return {
    found: !!d, sameCost: (!d && !a) || (d && a && Math.abs(d.cost - a.cost) < 1e-6),
    cost_m: d ? d.cost : null,
    dijkstra_ms: median(times.dijkstra), astar_ms: median(times.astar),
    dijkstra_expanded: d ? d.visited : null, astar_expanded: a ? a.visited : null,
  }
}

// Warm-up so the JIT compiler has optimized the search before timing.
for (let i = 0; i < WARMUP; i++) { const f = nodes[i % nodes.length], t = nodes[(i * 7 + 3) % nodes.length]; dijkstra(graph, f, t); astar(graph, f, t, coords) }

const machine = {
  date: new Date().toISOString(), node: process.version, platform: `${os.type()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0]?.model, cores: os.cpus().length, ram_gb: Math.round(os.totalmem() / 2 ** 30),
  data: dataPath, nodes: nodes.length, paths: data.paths.features.length,
  pair_repeats: PAIR_REPEATS, route_repeats: ROUTE_REPEATS, warmup: WARMUP,
}

// 1) Every ordered pair of distinct nodes.
const pairRows = []
for (const from of nodes) for (const to of nodes) if (from !== to) pairRows.push({ from, to, ...measure(from, to, PAIR_REPEATS) })

// 2) Named test routes (optional). Each entry: { id, from, to } with node ids or place ids.
const placeNode = id => coords.has(id) ? id : (data.places || []).find(p => p.id === id || p.name === id)?.node
const routeRows = []
if (routesPath && existsSync(routesPath)) {
  for (const r of JSON.parse(readFileSync(routesPath, 'utf8'))) {
    const from = placeNode(r.from), to = placeNode(r.to)
    if (!from || !to) { routeRows.push({ id: r.id, from: r.from, to: r.to, error: 'unknown place or node' }); continue }
    routeRows.push({ id: r.id, from: r.from, to: r.to, ...measure(from, to, ROUTE_REPEATS) })
  }
}

const found = pairRows.filter(r => r.found)
const summary = {
  pairs: pairRows.length, pairs_with_route: found.length, cost_mismatches: pairRows.filter(r => !r.sameCost).length,
  median_of_medians_ms: { dijkstra: median(found.map(r => r.dijkstra_ms)), astar: median(found.map(r => r.astar_ms)) },
  mean_expanded: { dijkstra: mean(found.map(r => r.dijkstra_expanded)), astar: mean(found.map(r => r.astar_expanded)) },
  astar_fewer_or_equal_expanded_pct: 100 * found.filter(r => r.astar_expanded <= r.dijkstra_expanded).length / found.length,
}

const toCsv = rows => rows.length ? [Object.keys(rows[0]).join(','), ...rows.map(r => Object.values(r).map(v => typeof v === 'number' ? +v.toFixed(5) : v).join(','))].join('\n') : ''
writeFileSync(join(outDir, 'pairs.csv'), toCsv(pairRows))
if (routeRows.length) writeFileSync(join(outDir, 'test-routes.csv'), toCsv(routeRows))
writeFileSync(join(outDir, 'summary.json'), JSON.stringify({ machine, summary }, null, 2))

console.log(JSON.stringify({ machine, summary }, null, 2))
if (routeRows.length) console.table(routeRows)
console.log(`Results saved in ${outDir}`)
