"""Check every site's lat/lon in a plan.json against a geocoder.

    py -3.11 templates\\live\\geocheck.py trips\\<trip-name>\\plan.json [--km 3]

Hand-typed coordinates drift: on the Calgary trip the Highwood Pass site sat 25 km down the
valley, so Navigate dropped the car on a random stretch of Hwy 40 with no signal, and the
"pass" forecast was for the wrong elevation. This geocodes each site's `name` (OpenStreetMap
Nominatim, 1 request/s, no key) and flags any site more than --km away from the hit.

Advisory, not a gate: a big municipality geocodes to its centroid and a trail name can hit
the wrong end. Read each flag, then either fix the coordinates or confirm them by eye on a map.
"""
import argparse
import json
import math
import time
import urllib.parse
import urllib.request


def km(a, b, c, d):
    r = math.radians
    x = math.sin(r(c - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(r(d - b) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


def geocode(q, box):
    # box = (west, north, east, south): search only near the trip, or a bare name like
    # "Wedge Pond" happily resolves to Massachusetts
    u = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "json", "limit": 1, "viewbox": "%f,%f,%f,%f" % box, "bounded": 1})
    req = urllib.request.Request(u, headers={"User-Agent": "wayfinder-geocheck"})
    try:
        r = json.load(urllib.request.urlopen(req, timeout=15))
    except Exception:
        return None
    return r[0] if r else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("plan")
    ap.add_argument("--km", type=float, default=3.0)
    a = ap.parse_args()
    plan = json.load(open(a.plan, encoding="utf-8"))
    lats = sorted(s["lat"] for s in plan["sites"].values())
    lons = sorted(s["lon"] for s in plan["sites"].values())
    mlat, mlon = lats[len(lats) // 2], lons[len(lons) // 2]
    box = (mlon - 4, mlat + 3, mlon + 4, mlat - 3)   # ~300-450 km around the median site
    flagged = 0
    for key, s in plan["sites"].items():
        name = s["name"].split("(")[0].replace("/", " ").strip()
        hit = geocode(name, box)
        time.sleep(1.1)
        if not hit:
            print("  ??   %-18s no geocoder match for %r - confirm on a map" % (key, name))
            continue
        dist = km(s["lat"], s["lon"], float(hit["lat"]), float(hit["lon"]))
        mark = "OFF " if dist > a.km else "ok  "
        flagged += dist > a.km
        print("  %s %-18s %6.1f km  geocoder: %s,%s  %s" % (mark, key, dist, hit["lat"][:9], hit["lon"][:10], hit["display_name"][:60]))
    print("\n%d site(s) more than %.0f km from their geocoded name." % (flagged, a.km))


if __name__ == "__main__":
    main()
