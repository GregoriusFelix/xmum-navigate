"""Put the GPS-based campus graph into the app and keep the OSM graph for RQ1.
Usage: python3 load_custom_graph.py <backend/data dir> <nodes.geojson> <paths.geojson>
- backend/data/osm_graph.json      <- the old OSM nodes, paths and place->node links (RQ1 baseline)
- backend/data/campus.sample.json  <- nodes/paths replaced by the custom graph; each place linked to
                                      its nearest custom node
"""
import json, math, sys, os

data_dir, nodes_fp, paths_fp = sys.argv[1:4]
camp_fp = os.path.join(data_dir, "campus.sample.json")
camp = json.load(open(camp_fp, encoding="utf-8"))
nodes = json.load(open(nodes_fp, encoding="utf-8"))
paths = json.load(open(paths_fp, encoding="utf-8"))

def hav(a, b):  # [lat, lng]
    r = math.radians
    h = math.sin(r(b[0]-a[0])/2)**2 + math.cos(r(a[0]))*math.cos(r(b[0]))*math.sin(r(b[1]-a[1])/2)**2
    return 2*6371000*math.asin(math.sqrt(h))

# 1. keep the OSM graph for the RQ1 comparison
osm = {"note": "OpenStreetMap-derived walkway graph (© OpenStreetMap contributors, ODbL). "
               "Kept as the RQ1 baseline after the GPS-based graph replaced it in campus.sample.json.",
       "nodes": camp["nodes"], "paths": camp["paths"],
       "placeNodes": {p["id"]: p["node"] for p in camp["places"]}}
json.dump(osm, open(os.path.join(data_dir, "osm_graph.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)

# 2. clean the custom features into the app's schema
def b(v):
    return v if isinstance(v, bool) else str(v).strip().lower() == "true"
for f in nodes["features"]:
    f["properties"] = {"node_id": f["properties"]["node_id"]}
changed = 0
for f in paths["features"]:
    p = f["properties"]
    # Length with the app's own haversine along the line, rounded UP to 0.1 m, so the A* straight-line
    # heuristic can never exceed a path's stored length (keeps A* admissible).
    pts = [(lat, lng) for lng, lat in f["geometry"]["coordinates"]]
    exact = sum(hav(a, c) for a, c in zip(pts, pts[1:]))
    new_len = math.ceil(exact * 10 - 1e-9) / 10
    changed += abs(new_len - p["length_m"]) > 1e-9
    p["length_m"] = new_len
    f["properties"] = {
        "path_id": p["path_id"], "type": p.get("type") or "walkway",
        "covered": b(p.get("covered")), "accessible": b(p.get("accessible", True)),
        "width": p.get("width"), "length_m": p["length_m"],
        "source_node": p["source_node"], "target_node": p["target_node"],
        "is_closed": b(p.get("is_closed")), "source": p.get("source") or "gps",
    }
for fc in (nodes, paths):
    fc.pop("name", None); fc.pop("crs", None)
camp["nodes"], camp["paths"] = nodes, paths

# 3. link every place to its nearest custom node
coords = {f["properties"]["node_id"]: (f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0])
          for f in nodes["features"]}
report = []
for place in camp["places"]:
    nid, d = min(((k, hav(place["coords"], c)) for k, c in coords.items()), key=lambda t: t[1])
    report.append((place["id"], place["name"], place["node"], nid, round(d)))
    place["node"] = nid

camp["note"] = ("Walkways come from the student's GPS-based campus dataset (Strava walks digitized in QGIS, "
                "27/12/2026); the earlier OpenStreetMap walkway graph is kept in osm_graph.json for comparison. "
                "Buildings and the campus outline come from OpenStreetMap (© OpenStreetMap contributors, ODbL). "
                "Offices, venues, menus, hours and scenic scores are sample data. "
                "Indoor floor plans are made-up sample layouts.")
json.dump(camp, open(camp_fp, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print(f"custom graph: {len(nodes['features'])} nodes, {len(paths['features'])} paths "
      f"({changed} lengths re-measured with haversine, rounded up)")
print("place -> nearest custom node (old OSM node, distance m):")
for r in report:
    print(f"  {r[0]:4s} {r[1]:28s} {r[2]:>5s} -> {r[3]}  {r[4]} m")
