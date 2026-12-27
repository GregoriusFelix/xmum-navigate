"""Check a node/path network in GeoPackages.
Usage: python3 check_network.py <nodes.gpkg> <paths.gpkg>
"""
import sys, collections
from itertools import combinations
import geopandas as gpd
from shapely.geometry import Point

n = gpd.read_file(sys.argv[1]).to_crs(32647)
_empty = n[n.geometry.isna() | n.geometry.is_empty]
print(f"nodes with NO location (empty geometry): {len(_empty)}", list(_empty.node_id))
n = n[~(n.geometry.isna() | n.geometry.is_empty)].reset_index(drop=True)
p = gpd.read_file(sys.argv[2]).to_crs(32647)
_pe = p[p.geometry.isna() | p.geometry.is_empty]
print(f"paths with NO geometry: {len(_pe)}", list(_pe.path_id))
p = p[~(p.geometry.isna() | p.geometry.is_empty)].reset_index(drop=True)
n["label"] = [x if isinstance(x, str) and x else f"(blank #{i})" for i, x in enumerate(n.node_id)]
p["label"] = [x if isinstance(x, str) and x else f"(blank #{i})" for i, x in enumerate(p.path_id)]

ids = [x for x in n.node_id if isinstance(x, str) and x]
print(f"nodes {len(n)} (blank id: {len(n)-len(ids)}), duplicate ids: {sorted(i for i in set(ids) if ids.count(i) > 1)}")
print(f"paths {len(p)}")

# duplicate node locations
close = [(n.label[i], n.label[j], round(n.geometry[i].distance(n.geometry[j]), 2))
         for i, j in combinations(n.index, 2) if n.geometry[i].distance(n.geometry[j]) < 2]
print("nodes closer than 2 m to each other:", close)

deg, edges, gaps, loops, tiny = {}, [], [], [], []
for r in p.itertuples():
    g = r.geometry
    if g is None or g.is_empty:
        print("EMPTY geometry", r.label); continue
    cs = list(g.coords); e = []
    for c in (cs[0], cs[-1]):
        d = n.geometry.distance(Point(c)); i = d.idxmin()
        e.append(i); deg[i] = deg.get(i, 0) + 1
        if d[i] > 0.05:
            gaps.append((r.label, f"end {round(d[i],1)} m from nearest node {n.label[i]}"))
    if e[0] == e[1]: loops.append(r.label)
    if g.length < 1: tiny.append(r.label)
    edges.append((r.label, *e))
print("path ends NOT on a node:", gaps)
print("paths starting and ending on same node:", loops, " shorter than 1 m:", tiny)
pairs = collections.Counter(tuple(sorted(e[1:])) for e in edges)
print("node pairs joined twice:", [(n.label[a], n.label[b]) for (a, b), v in pairs.items() if v > 1])
print("unused nodes:", [n.label[i] for i in n.index if i not in deg])

bad = []
for a, b in combinations(p.itertuples(), 2):
    x = a.geometry.intersection(b.geometry)
    if x.is_empty: continue
    for pt in getattr(x, "geoms", [x]):
        if pt.geom_type != "Point":
            bad.append((a.label, b.label, f"overlap {round(pt.length,1)} m"))
        elif n.geometry.distance(pt).min() > 1:
            bad.append((a.label, b.label, "cross with no node"))
print("crossings/overlaps:", bad)
# path passing over a node without ending there
mid = [(r.label, n.label[i]) for r in p.itertuples() for i in n.index
       if r.geometry.distance(n.geometry[i]) < 0.5 and
       min(Point(c).distance(n.geometry[i]) for c in (r.geometry.coords[0], r.geometry.coords[-1])) > 0.5]
print("paths passing a node without stopping:", mid)

adj = collections.defaultdict(set)
for _, a, b in edges: adj[a].add(b); adj[b].add(a)
seen, comps = set(), []
for s in adj:
    if s in seen: continue
    c, st = set(), [s]
    while st:
        v = st.pop()
        if v not in c: c.add(v); st += adj[v]
    seen |= c; comps.append(c)
comps.sort(key=len, reverse=True)
print(f"connected pieces: {len(comps)} sizes {[len(c) for c in comps]}")
for c in comps[1:]:
    print("  island:", sorted(n.label[i] for i in c))
