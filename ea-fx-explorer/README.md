# East Africa FX Explorer

Animated, filterable trendlines of Kenya, Tanzania and Uganda currencies against the US dollar and the euro (Jun 2000 to Dec 2026, daily).

**Stack:** Python (pandas, openpyxl, Jinja2) reads the Excel file and builds a static site in `docs/`; D3 (bundled, no CDN) draws the charts. GitHub Actions builds and publishes to GitHub Pages.

## Views
- **Trendlines**: animated, with play/pause/scrub, direct end labels and event annotations.
- **Race**: animated ranking of currency change since the start of the period.
- **Map**: animated bubbles at country centres (add `data/boundaries.geojson` to draw borders).
- **Monthly heatmap**: year x month change for any country.
- **Data**: table and CSV download of the selection.

## Filters
Countries (add or remove to compare), against USD / EUR / both, measure (strength index, change since start, exchange rate, year on year, 90-day volatility, drawdown), period presets, episodes, drag-to-select range, frequency (daily to yearly), average or end-of-period, log scale.

## Leaders
`data/leaders.csv` lists each head of state (country, name, short name, start, end, photo). Square portraits live in `static/img/leaders/`. On the Trendlines view a portrait rides the head of each line; when a term ends a divider is drawn, the portrait stays in that term's section, and the average of the selected measure over the term is drawn as a dotted line. A scorecard below the chart lists completed terms. Leave `end` blank for a leader still in office. To add a leader or swap a photo, edit the CSV and the image folder, then rebuild.

## Run locally
```bash
pip install -r requirements.txt
python build.py
python -m http.server -d docs 8000
```

## Publish
Push to GitHub (branch `main`), then Settings > Pages > Source: **GitHub Actions**.

## Add a country
Add two sheets to `data/Dollar_rates_EA.xlsx` named `<Country>_USD` and `<Country>_EUR` (same layout: date, open, close "1 USD = x CODE"). Optionally add its lon/lat to `COUNTRIES` in `build.py` for the map. Rebuild.

## Data notes
- Sheets are sorted by date on load (some were partly in reverse order).
- Euro rates equal dollar rates times one common EUR/USD series, so they are not an independent source.
- Tanzania and Uganda daily series contain isolated spikes above 5% that mostly reverse; they are left as supplied and listed on the page.
