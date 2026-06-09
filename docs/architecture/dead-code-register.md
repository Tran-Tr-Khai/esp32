# Dead-Code Register

Do not delete an item solely because it appears in this register. Each deletion
requires a dedicated PR, repository-wide reference check, route smoke test, and
manual page verification.

## Confidence Levels

- **High**: no active repository reference and no expected dynamic entry point.
- **Medium**: only commented references, duplicate implementation, or unclear owner.
- **Low**: appears unused but may be called externally or through dynamic behavior.

## High-Confidence Candidates

| Candidate                   | Evidence                                                   | Required verification                     |
| --------------------------- | ---------------------------------------------------------- | ----------------------------------------- |
| `public/js/sensor.js`       | No template or repository reference found outside the file | Verify all camera modals and sensor pages |
| `public/css/management.css` | No template or repository reference found                  | Verify all `/management/*` pages visually |

## Medium-Confidence Candidates

| Candidate                                   | Evidence                                      | Required verification                                  |
| ------------------------------------------- | --------------------------------------------- | ------------------------------------------------------ |
| `public/js/modules/wastewater.js`           | Only reference is inside a Handlebars comment | Confirm feature is abandoned with owner                |
| `public/js/modules/cost_energy.js`          | Only reference is inside a Handlebars comment | Confirm feature is abandoned with owner                |
| Repeated `loadScript()` helpers             | Same responsibility exists in multiple files  | Replace with shared loader before deletion             |
| Page-level Chart.js CDN tags                | Chart.js is also loaded by the global layout  | Verify each page after centralizing version            |
| Duplicate Bootstrap camera-page script tags | Bootstrap is loaded globally                  | Verify camera modal and controls                       |
| Feature CSS loaded globally                 | Most pages do not use these selectors         | Move to feature templates before removing global loads |

## Completed Cleanup

| Removed item                                                                      | Evidence                                                       | Verification    |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------- |
| `/api/sol/daily-range`, `/api/sol/hourly-generation`, `/api/sol/daily-generation` | No active frontend callers after popup canonical API migration | `npm run check` |
| `/powermeter/api/solar-latest-power` compatibility route                          | Power Meter dashboard now calls `/api/solar/latest-power`      | `npm run check` |
| `/api/sol/*` legacy Solar dashboard API                                           | Solar dashboard now calls `/api/solar/*`                       | `npm run check` |
| `/powermeter/api/kpi/daily_breakdown`                                             | No active frontend caller found                                | `npm run check` |
| `/powermeter/api/kpi/period_breakdown`                                            | No active frontend caller found                                | `npm run check` |
| Experimental CMS route/assets                                                     | Feature removed from application mount                         | `npm run check` |
| Legacy Water analytics and RO module assets                                       | No active repository reference found                           | `npm run check` |

## Migration-Protected Items

Do not delete until the current route migration is committed and verified:

- Deleted `routes/api/env.route.js`
- Deleted `routes/api/sol.route.js`
- Deleted `routes/popup/popup.route.js`
- New `routes/environment/api.route.js`
- New `routes/solar/*`
- New `routes/popup/page.route.js`
- New Solar and popup assets

## Cleanup Procedure

For every candidate:

1. Search repository references, including comments and dynamic path construction.
2. Identify route and page owners.
3. Add or run route smoke tests.
4. Remove one logical group per PR.
5. Verify affected pages manually.
6. Keep deletion PRs separate from architecture refactors.
