# Naming Conventions

These rules apply to new code immediately. Existing code is migrated feature by
feature; do not perform repository-wide renames in one change.

## Domain Names

Use one canonical domain name:

| Avoid                                              | Use           |
| -------------------------------------------------- | ------------- |
| `sol`                                              | `solar`       |
| `electric`, `powermeter` for consumption analytics | `electricity` |
| `env`                                              | `environment` |
| `monthlyDaily`                                     | `monthDaily`  |
| `hourly` when specifically representing today      | `todayHourly` |

`powermeter` remains valid only for physical meter monitoring and meter-specific
operations.

## Electricity Domain Vocabulary

`electricity` is the canonical parent domain for all electrical energy data and
new electrical-energy features.

Use these names with strict meanings:

| Name          | Meaning                                                                 |
| ------------- | ----------------------------------------------------------------------- |
| `electricity` | Parent domain for electrical energy pages, APIs, services, and UI code. |
| `powermeter`  | IoT data from internal physical power meters only.                      |
| `evn`         | Data imported from the EVN website or EVN provider systems only.        |

Do not use `powermeter` or `evn` as the parent domain for new features. New
features related to electrical energy must live under `electricity`, even when
they combine internal meter data and EVN provider data.

Examples:

| Feature intent                         | Use                                      | Avoid                         |
| -------------------------------------- | ---------------------------------------- | ----------------------------- |
| Electricity dashboard page             | `electricity-dashboard`                  | `powermeter-dashboard`        |
| Electricity cost analytics page        | `electricity-cost-analytics`             | `powermeter-kpi-cost`         |
| Internal meter realtime feed           | `electricity-powermeter-realtime`        | `electricity-realtime`        |
| EVN bill/import data                   | `electricity-evn-bill`                   | `electricity-bill`            |
| Combined EVN and internal meter report | `electricity-consumption-report`         | `evn-report`, `meter-report`  |

Existing `powermeter` and `evn` files are legacy aliases unless they specifically
represent those data sources. Migrate them incrementally; do not rename routes,
views, browser scripts, models, and tests in one repository-wide change.

## Files and Folders

- Files and folders: `kebab-case`
- Page route files: `page.route.js` inside the domain folder
- API route files: `<domain>.route.js` inside `routes/api`
- API modules: `<feature>.api.js`
- Page controllers: `<feature>.page.js`
- Chart modules: `<feature>.charts.js`
- Stylesheets: `<feature>.css`

## JavaScript

- New browser modules use ES Modules and are loaded with `type="module"`.
- Shared browser modules live under `public/js/core` and `public/js/charts`.
- Feature browser modules live under `public/js/features/<feature>`.
- Variables and functions: `camelCase`
- Classes: `PascalCase`
- Constants: `UPPER_SNAKE_CASE` only for immutable configuration
- Boolean names: start with `is`, `has`, `can`, or `should`
- DOM IDs: `<feature>-<element>-<purpose>`

Avoid abbreviations unless they are established business terms such as `kWh`,
`EVN`, or `KPI`.

Feature API clients use the `<feature>-api-client.js` suffix to distinguish them
from backend API route files.

## CSS

All feature selectors must use a feature prefix:

```css
.solar-popup {
}
.solar-popup__chart {
}
.solar-popup__total {
}
```

Do not introduce unscoped selectors such as `.card`, `.btn-primary`, or
`.chart-title` in feature stylesheets.

## API

Target API naming:

```text
/api/<domain>/<resource>/<period>
```

Examples:

```text
/solar/api/generation/today
/solar/api/generation/month
/electricity/api/consumption/today
/electricity/api/consumption/month
```

API JSON uses `camelCase`. Database naming is converted inside the model or
repository layer and must not leak into frontend code.
