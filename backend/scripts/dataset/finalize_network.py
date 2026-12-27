"""Fix, number and export the XMUM Navigate node/path network.
Usage: python3 finalize_network.py <nodes.gpkg> <paths.gpkg> <out_dir>
Writes out_dir/nodes.gpkg, paths.gpkg, nodes.geojson, paths.geojson and prints a log.
"""
import sys, os, math
import geopandas as gpd, pandas as pd
from shapely.geometry import Point, LineString
from shapely.ops import substring
from pyproj import Geod

nodes_fp, paths_fp, out = sys.argv[1:4]
UTM = 32647
SNAP_END = 3.0      # m: a path end this close to a node is moved onto it
ON_PATH = 0.5       # m: a node this close to a path's interior splits the path
geod = Geod(ellps="WGS84")
log = []

n = gpd.read_file(nodes_fp)
p = gpd.read_file(paths_fp)
bad_n = n.geometry.isna() | n.geometry.is_empty
bad_p = p.geometry.isna() | p.geometry.is_empty
log.append(f"deleted {int(bad_n.sum())} nodes and {int(bad_p.sum())} paths with no geometry")
n = n[~bad_n].to_crs(UTM).reset_index(drop=True)
p = p[~bad_p].to_crs(UTM).reset_index(drop=True)

# 1. new nodes where two paths cross with no node
new_pts = []
geoms = list(p.geometry)
for i in range(len(geoms)):
    for j in range(i + 1, len(geoms)):
        x = geoms[i].intersection(geoms[j])
        if x.is_empty:
            continue
        for pt in getattr(x, "geoms", [x]):
            if pt.geom_type == "Point" and n.geometry.distance(pt).min() > 1.0 \
                    and all(pt.distance(q) > 1.0 for q in new_pts):
                new_pts.append(pt)
if new_pts:
    n = pd.concat([n, gpd.GeoDataFrame({"node_id": [None] * len(new_pts)}, geometry=new_pts, crs=UTM)],
                  ignore_index=True)
log.append(f"added {len(new_pts)} nodes at crossings that had none")

# 2. snap path ends onto nearby nodes
snapped = 0
def snap_end(c):
    global snapped
    d = n.geometry.distance(Point(c)); i = d.idxmin()
    if 0.05 < d[i] <= SNAP_END:
        snapped += 1
        return (n.geometry[i].x, n.geometry[i].y)
    return c
geoms = []
for g in p.geometry:
    cs = list(g.coords)
    cs[0], cs[-1] = snap_end(cs[0]), snap_end(cs[-1])
    geoms.append(LineString(cs))
p = p.set_geometry(geoms, crs=UTM)
log.append(f"snapped {snapped} path ends onto nodes")

# 3. split paths at every node lying on their interior
rows, splits = [], 0
for r in p.itertuples(index=False):
    g = r.geometry
    cuts = []
    for k, q in enumerate(n.geometry):
        if g.distance(q) <= ON_PATH:
            s = g.project(q)
            if ON_PATH < s < g.length - ON_PATH:
                cuts.append((s, q))
    attrs = r._asdict(); attrs.pop("geometry")
    if not cuts:
        rows.append({**attrs, "geometry": g}); continue
    cuts.sort(key=lambda t: t[0])
    marks = [(0.0, Point(g.coords[0]))] + cuts + [(g.length, Point(g.coords[-1]))]
    for (s0, q0), (s1, q1) in zip(marks, marks[1:]):
        mid = list(substring(g, s0, s1).coords)[1:-1]
        rows.append({**attrs, "geometry": LineString([(q0.x, q0.y)] + mid + [(q1.x, q1.y)])})
    splits += len(cuts)
p = gpd.GeoDataFrame(rows, crs=UTM)
log.append(f"split paths at {splits} nodes they ran over")

# 3b. drop paths drawn twice on top of each other (same end nodes, < 2 m apart)
def end_ids(g):
    return tuple(sorted(int(n.geometry.distance(Point(c)).idxmin()) for c in (g.coords[0], g.coords[-1])))
keep, seen = [], {}
for i, g in enumerate(p.geometry):
    k = end_ids(g)
    if any(g.hausdorff_distance(p.geometry[j]) < 2.0 for j in seen.get(k, [])):
        continue
    seen.setdefault(k, []).append(i); keep.append(i)
log.append(f"removed {len(p) - len(keep)} paths drawn twice on top of another")
p = p.iloc[keep].reset_index(drop=True)

# 4. number blank node ids after the highest existing one (keep existing ids)
def num(s):
    try: return int(str(s)[1:])
    except Exception: return 0
nxt = max([num(x) for x in n.node_id if isinstance(x, str)] + [0]) + 1
blank = [i for i in n.index if not (isinstance(n.node_id[i], str) and n.node_id[i])]
for i in blank:
    n.at[i, "node_id"] = f"N{nxt:03d}"; nxt += 1
log.append(f"numbered {len(blank)} blank nodes (up to N{nxt-1:03d}); existing ids kept")

# 5. renumber all paths in order, fill source/target nodes and lengths
p["path_id"] = [f"P{i:03d}" for i in range(1, len(p) + 1)]
src, tgt, far = [], [], 0
for g in p.geometry:
    e = []
    for c in (g.coords[0], g.coords[-1]):
        d = n.geometry.distance(Point(c)); i = d.idxmin()
        far += d[i] > 0.05
        e.append(n.node_id[i])
    src.append(e[0]); tgt.append(e[1])
p["source_node"], p["target_node"] = src, tgt
ll = p.to_crs(4326)
p["length_m"] = [round(geod.geometry_length(g), 1) for g in ll.geometry]
for col, default in [("type", "walkway"), ("covered", "false"), ("accessible", "true"),
                     ("is_closed", False), ("source", "gps")]:
    if col in p:
        p[col] = p[col].where(p[col].notna(), default)
log.append(f"paths renumbered P001-P{len(p):03d}; source/target filled ({far} ends not on a node); length_m filled")

# 6. write
os.makedirs(out, exist_ok=True)
n4, p4 = n.to_crs(4326), p.to_crs(4326)
cols = ["path_id", "type", "covered", "width", "length_m", "source_node", "target_node",
        "accessible", "is_closed", "source", "geometry"]
p4 = p4[[c for c in cols if c in p4.columns]]
n4 = n4[["node_id", "geometry"]]
n4.to_file(os.path.join(out, "nodes.gpkg"), layer="nodes", driver="GPKG")
p4.to_file(os.path.join(out, "paths.gpkg"), layer="paths", driver="GPKG")
n4.to_file(os.path.join(out, "nodes.geojson"), driver="GeoJSON", COORDINATE_PRECISION=7, RFC7946="YES")
p4.to_file(os.path.join(out, "paths.geojson"), driver="GeoJSON", COORDINATE_PRECISION=7, RFC7946="YES")
log.append(f"wrote {len(n4)} nodes and {len(p4)} paths")
print("\n".join(log))
