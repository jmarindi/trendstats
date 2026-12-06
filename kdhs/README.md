# Kenya county health trends

Interactive, animated trend lines and county maps for 28 Kenya Demographic and
Health Survey (KDHS) indicators, 47 counties, 1989 to 2026. Hosted free on GitHub Pages.

## How it works

```
data/*.xlsx  ─┐
data/*.geojson ┴─> build.py (Python: openpyxl, shapely, plotly)
                      └─> site/index.html + site/plotly.min.js   (static, no server)
```

* `build.py` reads the workbook, flags which values are provincial/regional aggregates
  (from the Index sheet, cross-checked against the yellow cell fill), simplifies the county
  boundaries, and embeds everything in one static page.
* `templates/index.html` is the page (Plotly.js, which is the rendering engine behind Python's Plotly).
* `config.py` holds what is not in the workbook: themes, colour direction, caveats, survey-round positions.
* Nothing is fetched at runtime except the fonts (with system fallbacks). Maps are drawn as polygons, so no tiles or CDN assets.

## Run locally

```bash
pip install -r requirements.txt
python build.py
python -m http.server -d site 8000   # open http://localhost:8000
```

## Publish on GitHub Pages

1. Push this repo to GitHub (branch `main`).
2. Settings > Pages > Build and deployment > Source: **GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` builds and deploys on every push.

## Update the data

Replace `data/KDHS_county_indicators_1989_2026.xlsx` keeping the same layout (an `Index` sheet and
`Indicator1..N` sheets, 47 county rows, one column per round; yellow fill marks aggregates). If you add an
indicator or round, add it to `THEMES`/`POLARITY` (and `ROUND_T`) in `config.py`, then push.

## Reading the charts

* Open markers and the grey band: provincial (or 2014 regional) figures repeated for every county in the province.
  Genuine county estimates mostly start in 2014.
* The dashed line is the unweighted median of the counties shown. It is not a national estimate.
* Lines break where a round has no value. NS = not surveyed, n/a = not available.
* Map colours: blue-green = higher is better, orange = higher is worse, purple = no clear direction.
  The scale is fixed across rounds so years are comparable.
* Share a view with the URL: it stores the indicator, tab, round, highlighted counties and province filter.

## Data notes

County sample sizes are small, so county values carry wide sampling errors. See the in-page notes panel and
the workbook's `Notes` sheet. County boundaries: `mikelmaron/kenya-election-data` (check its licence before redistributing).
