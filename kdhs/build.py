#!/usr/bin/env python3
"""Build the static KDHS county explorer into ./site.

    python build.py

Reads  data/KDHS_county_indicators_1989_2026.xlsx   (indicator sheets + Index)
       data/kenya_counties_raw.geojson              (county boundaries)
Writes site/index.html, site/plotly.min.js, site/.nojekyll
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import shapely
from openpyxl import load_workbook
from plotly.offline import get_plotlyjs
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

import config

ROOT = Path(__file__).parent
XLSX = ROOT / "data" / "KDHS_county_indicators_1989_2026.xlsx"
GEO = ROOT / "data" / "kenya_counties_raw.geojson"
TEMPLATE = ROOT / "templates" / "index.html"
OUT = ROOT / "site"

YELLOW = "FFFFFF00"          # fill used in the workbook for province/region aggregates
SIMPLIFY_TOLERANCE = 0.008   # degrees (~900 m): keeps the page small, shapes recognisable


# --------------------------------------------------------------------------- data
def clean(v):
    """Return (value, status). status: '' ok, 'NS' not surveyed, 'NA' not available."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v), ""
    if isinstance(v, str) and v.strip().upper() == "NS":
        return None, "NS"
    return None, "NA"


def unit_info(measure: str):
    m = measure.strip()
    if m.startswith("%"):
        return "%", "Percent"
    base = re.split(r"\s*\(", m)[0]
    short = "per 1,000" if base.startswith("deaths per 1,000") else base
    return short, base[:1].upper() + base[1:]


def decimals(values):
    d = 0
    for v in values:
        s = f"{v:.2f}".rstrip("0").rstrip(".")
        if "." in s:
            d = max(d, len(s.split(".")[1]))
    return min(d, 2)


def read_workbook():
    wb = load_workbook(XLSX)  # full load: we need cell fills
    index = wb["Index"]
    idx_rows = list(index.iter_rows(min_row=2, values_only=True))
    round_labels = [str(c.value) for c in wb["Indicator1"][1][3:11]]
    missing = [r for r in round_labels if r not in config.ROUND_T]
    if missing:
        sys.exit(f"Add these survey rounds to config.ROUND_T: {missing}")

    counties = []
    for r in wb["Indicator1"].iter_rows(min_row=2, max_row=48, values_only=True):
        counties.append({"code": int(r[1]), "name": r[2], "province": r[0]})
    assert len(counties) == 47, f"expected 47 counties, found {len(counties)}"

    theme_of, order = {}, {}
    for t_i, (title, ids) in enumerate(config.THEMES):
        for pos, i in enumerate(ids):
            theme_of[i], order[i] = (t_i, title), pos

    indicators, warnings = [], []
    for row in idx_rows:
        sheet, name, measure = row[0], row[1], row[2]
        num = int(sheet.replace("Indicator", ""))
        ws = wb[sheet]

        # Level of each round according to the Index sheet (source of truth for "aggregate").
        levels = []
        for r_i in range(len(round_labels)):
            text = str(row[3 + r_i] or "")
            table, _, level = text.rpartition("·")
            levels.append({"table": table.strip() if table else text.strip(), "level": level.strip() if table else ""})
        is_agg = [l["level"].startswith(("Province", "Region")) for l in levels]

        values, aggs, status, fills = [], [], [], []
        for r_i, r in enumerate(ws.iter_rows(min_row=2, max_row=48, min_col=1, max_col=11)):
            c = counties[r_i]
            assert r[1].value == c["code"], f"{sheet}: county order differs at row {r_i + 2}"
            vrow, arow, srow, frow = [], [], [], []
            for k, cell in enumerate(r[3:11]):
                v, s = clean(cell.value)
                fill = cell.fill.fgColor.rgb if cell.fill and cell.fill.fill_type else None
                vrow.append(v)
                arow.append(1 if (v is not None and is_agg[k]) else 0)
                srow.append(s)
                frow.append(v is not None and fill == YELLOW)
            values.append(vrow)
            aggs.append(arow)
            status.append(srow)
            fills.append(frow)

        # Cross-check: yellow fill should agree with the Index level.
        for k, lab in enumerate(round_labels):
            for r_i, c in enumerate(counties):
                if fills[r_i][k] != bool(aggs[r_i][k]):
                    warnings.append(f"{sheet} {lab} {c['name']}: yellow fill = {fills[r_i][k]} but Index level is "
                                    f"'{levels[k]['level']}' (Index used)")

        flat = [v for rw in values for v in rw if v is not None]
        unit, axis = unit_info(measure)
        indicators.append({
            "id": num,
            "name": name,
            "measure": measure,
            "unit": unit,
            "axis": axis,
            "dec": decimals(flat),
            "theme": theme_of[num][0],
            "themeTitle": theme_of[num][1],
            "order": order[num],
            "polarity": config.POLARITY[num],
            "notes": config.NOTES.get(num, []),
            "levels": levels,
            "v": values,
            "a": aggs,
            "s": [[{"": 0, "NS": 1, "NA": 2}[s] for s in rw] for rw in status],
        })
    indicators.sort(key=lambda i: (i["theme"], i["order"]))
    return round_labels, counties, indicators, warnings


# ------------------------------------------------------------------------ geometry
def round_coords(obj, nd=3):
    if isinstance(obj, (int, float)):
        return round(obj, nd)
    return [round_coords(o, nd) for o in obj]


def line_arrays(geom):
    """Boundary of a (multi)polygon as lon/lat lists with None separators."""
    b = geom.boundary
    parts = [b] if b.geom_type == "LineString" else list(b.geoms)
    lon, lat = [], []
    for p in parts:
        xs, ys = p.xy
        lon += [round(x, 3) for x in xs] + [None]
        lat += [round(y, 3) for y in ys] + [None]
    return lon, lat


def read_geometry(counties):
    raw = json.loads(GEO.read_text())
    by_code = {}
    for f in raw["features"]:
        code = f["properties"].get("COUNTY_COD")
        if code and f["properties"].get("COUNTY_NAM"):
            by_code[int(code)] = shape(f["geometry"])
    codes = [c["code"] for c in counties]
    assert set(codes) == set(by_code), f"county codes differ: {set(codes) ^ set(by_code)}"

    geoms = [by_code[c] for c in codes]
    if hasattr(shapely, "coverage_simplify"):          # keeps shared borders aligned
        geoms = list(shapely.coverage_simplify(geoms, SIMPLIFY_TOLERANCE))
    else:
        geoms = [g.simplify(SIMPLIFY_TOLERANCE, preserve_topology=True) for g in geoms]

    features = []
    for c, g in zip(counties, geoms):
        geo = mapping(g)
        features.append({
            "type": "Feature",
            "properties": {"code": c["code"], "name": c["name"], "province": c["province"]},
            "geometry": {"type": geo["type"], "coordinates": round_coords(geo["coordinates"])},
        })

    prov_lines = {"lon": [], "lat": []}
    county_lines = {}
    for c, g in zip(counties, geoms):
        lon, lat = line_arrays(g)
        county_lines[c["code"]] = {"lon": lon, "lat": lat}
    for p in dict.fromkeys(c["province"] for c in counties):
        merged = unary_union([g for c, g in zip(counties, geoms) if c["province"] == p])
        lon, lat = line_arrays(merged)
        prov_lines["lon"] += lon
        prov_lines["lat"] += lat
    return {"type": "FeatureCollection", "features": features}, prov_lines, county_lines


# ---------------------------------------------------------------------------- main
def main():
    round_labels, counties, indicators, warnings = read_workbook()
    geojson, prov_lines, county_lines = read_geometry(counties)
    provinces = list(dict.fromkeys(c["province"] for c in counties))

    data = {
        "rounds": [{"label": r, "t": config.ROUND_T[r]} for r in round_labels],
        "provinces": provinces,
        "provinceColors": config.PROVINCE_COLORS,
        "themes": [t for t, _ in config.THEMES],
        "counties": counties,
        "indicators": indicators,
        "generalNotes": config.GENERAL_NOTES,
        "geo": geojson,
        "provinceLines": prov_lines,
        "countyLines": county_lines,
    }
    payload = json.dumps(data, separators=(",", ":"), ensure_ascii=False).replace("</", "<\\/")

    OUT.mkdir(exist_ok=True)
    (OUT / "index.html").write_text(TEMPLATE.read_text().replace("__DATA__", payload), encoding="utf-8")
    (OUT / "plotly.min.js").write_text(get_plotlyjs(), encoding="utf-8")
    (OUT / ".nojekyll").write_text("")

    kb = (OUT / "index.html").stat().st_size / 1024
    print(f"Built {len(indicators)} indicators x {len(counties)} counties x {len(round_labels)} rounds")
    print(f"site/index.html {kb:,.0f} KB, geometry {len(json.dumps(geojson)) / 1024:,.0f} KB")
    for w in warnings:
        print("warning:", w)


if __name__ == "__main__":
    main()
