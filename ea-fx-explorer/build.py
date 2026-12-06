#!/usr/bin/env python3
"""Build the East Africa FX explorer (static site for GitHub Pages).

    python build.py                 # writes ./docs
    python -m http.server -d docs   # preview

Reads data/Dollar_rates_EA.xlsx. Every sheet named <Country>_USD or <Country>_EUR(O)
is picked up automatically, so adding a country means adding two sheets (and,
optionally, its map position in COUNTRIES below).
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
from jinja2 import Environment, FileSystemLoader, select_autoescape

ROOT = Path(__file__).parent
XLSX = ROOT / "data" / "Dollar_rates_EA.xlsx"
LEADERS_CSV = ROOT / "data" / "leaders.csv"  # country,name,short,start,end,photo (end blank = in office)
GEOJSON = ROOT / "data" / "boundaries.geojson"  # optional: drawn under the map bubbles
OUT = ROOT / "docs"

# Map position (centroid) per country. Unknown countries still chart; they just
# are not placed on the map until a lon/lat is added here.
COUNTRIES = {
    "Kenya": {"iso": "KE", "lon": 37.9, "lat": 0.2},
    "Tanzania": {"iso": "TZ", "lon": 34.9, "lat": -6.4},
    "Uganda": {"iso": "UG", "lon": 32.3, "lat": 1.4},
    "Rwanda": {"iso": "RW", "lon": 29.9, "lat": -2.0},
    "Burundi": {"iso": "BI", "lon": 29.9, "lat": -3.4},
    "Ethiopia": {"iso": "ET", "lon": 39.6, "lat": 8.6},
}
SHEET_RE = re.compile(r"^(?P<country>.+?)_(?P<base>usd|euro|eur)$", re.I)
EPOCH = pd.Timestamp("1970-01-01")


def read_sheet(xl: pd.ExcelFile, sheet: str) -> tuple[pd.Series, str]:
    """One sheet -> (daily rate series indexed by date, currency code)."""
    raw = pd.read_excel(xl, sheet, header=None)
    if str(raw.iloc[0, 0]).strip().lower() == "date":  # some sheets have no header row
        raw = raw.iloc[1:]
    raw = raw.iloc[:, :3]
    raw.columns = ["date", "open", "close"]
    parsed = raw["close"].astype(str).str.extract(r"1\s+(?P<base>[A-Z]{3})\s*=\s*(?P<rate>[\d.,]+)\s*(?P<code>[A-Z]{3})")
    dates = pd.to_datetime(raw["date"], format="%a %d %b %Y", errors="coerce")
    rate = pd.to_numeric(parsed["rate"].str.replace(",", ""), errors="coerce")
    if dates.isna().any() or rate.isna().any():
        raise ValueError(f"{sheet}: unreadable rows ({dates.isna().sum()} dates, {rate.isna().sum()} rates)")
    s = pd.Series(rate.values, index=dates.values).sort_index()
    s = s[~s.index.duplicated(keep="last")]  # sheets are partly in reverse order: always sort
    return s, parsed["code"].iloc[0]


def load() -> tuple[pd.DataFrame, dict[str, str]]:
    xl = pd.ExcelFile(XLSX)
    cols, codes = {}, {}
    for sheet in xl.sheet_names:
        m = SHEET_RE.match(sheet.strip())
        if not m:
            print(f"skip sheet {sheet!r} (name is not <Country>_USD / <Country>_EUR)")
            continue
        country = m["country"].replace("_", " ").title()
        base = "USD" if m["base"].lower() == "usd" else "EUR"
        s, code = read_sheet(xl, sheet)
        cols[(country, base)] = s
        codes[country] = code
    df = pd.DataFrame(cols).sort_index()
    return df, codes


def checks(df: pd.DataFrame) -> list[str]:
    notes = []
    if df.isna().any().any():
        n = int(df.isna().sum().sum())
        notes.append(f"{n} missing values after aligning sheets; forward-filled")
        df.ffill(inplace=True)
    gaps = df.index.to_series().diff().dt.days
    notes.append(f"largest gap between observations: {int(gaps.max())} days")
    countries = sorted({c for c, _ in df.columns})
    cross = {c: df[(c, "EUR")] / df[(c, "USD")] for c in countries if (c, "EUR") in df and (c, "USD") in df}
    if len(cross) > 1:
        ref = next(iter(cross.values()))
        spread = max(float((v / ref - 1).abs().max()) for v in cross.values())
        notes.append(f"implied EUR/USD identical across countries (max spread {spread:.1e}); range "
                     f"{ref.min():.3f}-{ref.max():.3f}")
    return notes


def spikes(df: pd.DataFrame, codes: dict[str, str]) -> list[dict]:
    """Single-day moves above 5% that mostly reverse: likely feed noise, reported not removed."""
    out = []
    for c in sorted({c for c, _ in df.columns}):
        s = df[(c, "USD")] if (c, "USD") in df else df[(c, "EUR")]
        ret = s.pct_change()
        big = ret[ret.abs() > 0.05]
        rev = 0
        for dt in big.index:
            i = s.index.get_loc(dt)
            pre = s.iloc[i - 1]
            if ((s.iloc[i + 1:i + 31] - pre).abs() / pre < 0.03).any():
                rev += 1
        if len(big):
            out.append({"country": c, "n": int(len(big)), "reversed": rev,
                        "largest": f"{big.abs().idxmax():%d %b %Y} ({big[big.abs().idxmax()]:+.1%})"})
    return out


def events(df: pd.DataFrame, codes: dict[str, str]) -> list[dict]:
    ev = [
        {"d": "2008-09-15", "label": "Lehman Brothers collapses",
         "text": "Peak of the global financial crisis; the dollar and euro both swing sharply.", "scope": None},
        {"d": "2020-03-11", "label": "COVID-19 declared a pandemic",
         "text": "WHO declares COVID-19 a pandemic; risk-off move out of emerging-market currencies.", "scope": None},
        {"d": "2022-02-24", "label": "Russia invades Ukraine",
         "text": "Start of a strong-dollar phase and higher global food and fuel prices.", "scope": None},
    ]
    if ("Kenya", "USD") in df:
        k = df[("Kenya", "USD")]
        a = k["2011-08-01":"2011-12-31"]
        b = k["2023-10-01":"2024-06-30"]
        ev.append({"d": f"{a.idxmax():%Y-%m-%d}", "label": "Kenya shilling slump, 2011",
                   "text": f"KES reaches {a.max():.1f} per USD ({a.idxmax():%d %b %Y}), then recovers to about "
                           f"{a.iloc[-1]:.0f} by year-end.", "scope": ["KE"]})
        ev.append({"d": f"{b.idxmax():%Y-%m-%d}", "label": "Kenya shilling peak weakness, 2024",
                   "text": f"KES touches {b.max():.1f} per USD ({b.idxmax():%d %b %Y}), its weakest in this data, "
                           f"then rallies to about {b.min():.0f} by {b.idxmin():%b %Y}.", "scope": ["KE"]})
    if ("Tanzania", "USD") in df:
        t = df[("Tanzania", "USD")]
        ev.append({"d": "2015-06-30", "label": "Possible data glitch (TZS, Jun-Jul 2015)",
                   "text": f"TZS/USD drops from {t['2015-06-29']:.0f} to {t['2015-06-30']:.0f} in a day and "
                           f"jumps back to {t['2015-07-08']:.0f} on 8 Jul. Looks like feed noise; left as supplied.",
                   "scope": ["TZ"]})
    ev.sort(key=lambda e: e["d"])
    return ev


def leaders(iso_of: dict[str, str]) -> list[dict]:
    """Heads of state per country (data/leaders.csv); photos live in static/img/leaders/."""
    if not LEADERS_CSV.exists():
        return []
    df = pd.read_csv(LEADERS_CSV, dtype=str).fillna("")
    out = []
    for r in df.itertuples():
        if r.country not in iso_of:
            print(f"leaders: skip {r.name} ({r.country} not in the FX data)")
            continue
        photo = r.photo if (ROOT / "static" / "img" / "leaders" / r.photo).exists() else ""
        if not photo:
            print(f"leaders: no photo for {r.name} ({r.photo!r}); an initial will be shown instead")
        out.append({"iso": iso_of[r.country], "name": r.name, "short": r.short or r.name.split()[-1],
                    "start": r.start, "end": r.end or None, "photo": photo})
    return out


def main() -> None:
    df, codes = load()
    notes = checks(df)
    dates = df.index
    days = ((dates - EPOCH).days).astype(int).tolist()

    countries = []
    for name in sorted({c for c, _ in df.columns}):
        meta = COUNTRIES.get(name, {"iso": name[:2].upper(), "lon": None, "lat": None})
        countries.append({"name": name, "iso": meta["iso"], "code": codes[name],
                          "lon": meta["lon"], "lat": meta["lat"]})
    iso_of = {c["name"]: c["iso"] for c in countries}
    series = {f"{iso_of[c]}_{b}": [round(float(v), 4) for v in df[(c, b)].values] for c, b in df.columns}

    eurusd = (df[(countries[0]["name"], "EUR")] / df[(countries[0]["name"], "USD")])
    payload = {
        "days": days,
        "series": series,
        "countries": countries,
        "eurusd": [round(float(v), 5) for v in eurusd.values],
        "events": events(df, codes),
        "spikes": spikes(df, codes),
        "notes": notes,
        "leaders": leaders(iso_of),
        "geo": json.loads(GEOJSON.read_text()) if GEOJSON.exists() else None,
    }
    blob = json.dumps(payload, separators=(",", ":")).replace("</", "<\\/")

    OUT.mkdir(exist_ok=True)
    shutil.copytree(ROOT / "static", OUT, dirs_exist_ok=True)
    (OUT / ".nojekyll").touch()
    (OUT / "data").mkdir(exist_ok=True)
    wide = pd.DataFrame({f"{iso_of[c]}_{codes[c]}_per_{b}": df[(c, b)] for c, b in df.columns})
    wide.index.name = "date"
    wide.round(4).to_csv(OUT / "data" / "fx_daily.csv")

    env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=select_autoescape(["html", "j2"]))
    html = env.get_template("index.html.j2").render(
        blob=blob, first=f"{dates[0]:%B %Y}", last=f"{dates[-1]:%d %B %Y}", n=len(dates),
        names=", ".join(c["name"] for c in countries), ncountries=len(countries))
    (OUT / "index.html").write_text(html, encoding="utf-8")
    for n in notes:
        print("check:", n)
    for s in payload["spikes"]:
        print(f"spikes: {s['country']}: {s['n']} single-day moves >5% ({s['reversed']} reversed)")
    print(f"Built {OUT / 'index.html'} ({len(dates)} days x {len(series)} series, {len(blob) / 1e3:.0f} KB data)")


if __name__ == "__main__":
    main()
