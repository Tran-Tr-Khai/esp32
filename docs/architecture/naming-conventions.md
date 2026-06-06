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

## Files and Folders

- Files and folders: `kebab-case`
- Page route files: `page.route.js` inside the domain folder
- Versioned API route files: `<domain>.route.js` inside `routes/api/v<version>`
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
/api/v1/<domain>/<resource>/<period>
```

Examples:

```text
/api/v1/solar/generation/today
/api/v1/solar/generation/month
/api/v1/electricity/consumption/today
/api/v1/electricity/consumption/month
```

API JSON uses `camelCase`. Database naming is converted inside the model or
repository layer and must not leak into frontend code.
