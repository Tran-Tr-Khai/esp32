# Phase 1 Architecture Baseline

Date: 2026-06-06

## Purpose

This document records the current architecture before cleanup and standardization.
Phase 1 does not remove runtime code or change application behavior.

## Current Size

| Area                               | Count | Approximate size |
| ---------------------------------- | ----: | ---------------: |
| JavaScript files under `public/js` |    27 |          1.29 MB |
| CSS files under `public/css`       |    21 |           493 KB |
| Route files                        |    15 |                - |
| Handlebars templates               |    42 |                - |
| Express route declarations         |   157 |                - |

Generated bundles and source maps are excluded from architectural decisions:

- `public/js/app.js`
- `public/js/app.js.map`
- `public/css/app.css`
- `public/css/app.css.map`

## Active Migration Warning

The worktree currently contains an unfinished route and feature migration:

- Old routes under `routes/api` and `routes/popup/popup.route.js` are deleted.
- New routes under `routes/environment`, `routes/solar`, and `routes/popup/index.route.js` are untracked.
- Solar, popup, and layout files contain active changes.

These files must not be classified as dead code until the migration is committed and
its routes are smoke-tested.

## Chart Inventory

### Chart.js

Chart.js is used by:

- Dashboard and sensor charts
- Environment popup
- Solar dashboard
- Solar popup
- CMS RO system
- Inline sensor management chart

Known loading paths:

- Global layout loads Chart.js `4.4.0`.
- CMS loads Chart.js `4.4.0` again.
- Solar dashboard loads Chart.js `4.4.1`.
- Solar popup loads Chart.js `4.4.1`.

### ApexCharts

ApexCharts is used by:

- Power meter generic chart controller
- KPI cost dashboard
- Power meter report
- Flowmeter report
- Electricity popup

Known loading paths:

- Direct CDN load in the Electricity popup.
- Dynamic `loadScript()` implementations in four separate JavaScript files.

### Immediate Risks

- Multiple chart versions can coexist on one page.
- Libraries are loaded globally, per page, and dynamically.
- Chart instances and cleanup behavior are implemented differently per feature.
- Formatters, colors, tooltips, labels, and empty states are duplicated.

## Asset Loading Inventory

The global layout currently loads multiple feature-specific styles on every page:

- `cms.css`
- `secondary_auth.css`
- `machine.css`
- `machine_dashboard.css`
- `docs.css`

Other duplicated or inconsistent dependencies include:

- Bootstrap JavaScript `5.3.0` globally and `5.3.2` on camera pages.
- Bootstrap CSS `5.3.2` globally, while error pages use Bootstrap `4.3.1`.
- Several Font Awesome versions.
- Chart.js adapter loaded globally and again in CMS.

## Route Inventory

All current route files are imported and mounted by `app.js`.

API prefixes are inconsistent:

- `/api/env`
- `/api/sol`
- `/powermeter/api`
- `/water/api`
- `/cms/api`
- Feature routes that also contain API endpoints

The Power Meter and Water route files combine page rendering, API endpoints,
polling state, and WebSocket behavior. These are high-risk files and should be
split only after shared foundations and tests exist.

## Frontend Data-Layer Inventory

Current patterns include:

- Direct `fetch()` in feature files.
- Repeated local `fetchJson()` implementations.
- Four separate dynamic script loaders.
- Independent polling intervals without a shared lifecycle abstraction.
- WebSocket and polling fallback logic implemented separately by feature.

## Phase 1 Exit Criteria

- Baseline documented.
- Naming convention documented.
- Dead-code candidates registered with evidence and confidence.
- Migration roadmap divided into reversible PRs.
- No runtime behavior changed.
