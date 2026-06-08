# Maintainability Migration Roadmap

Each item below should be delivered as a small, reversible PR. Do not combine
visual redesign, API migration, and dead-code deletion in the same PR.

## Phase 1: Baseline and Guardrails

Status: documented

- Record route, asset, dependency, and chart inventory.
- Register dead-code candidates with confidence levels.
- Adopt naming rules for new code.
- Protect the active Solar/Popup route migration from accidental cleanup.

## Phase 2: Shared Frontend Foundations

Progress:

- [x] Add conservative ESLint and Prettier quality gates without rewriting legacy source.
- [x] Add shared `apiClient`, number/date formatters, and script loader.
- [x] Add shared poller with start, stop, and page-unload cleanup.
- [x] Add a chart registry with create, update, resize, and destroy lifecycle.
- [x] Centralize chart colors, typography, tooltip, and empty-state defaults.

Core module contracts are documented in `frontend-core-contracts.md`.

Recommended PR sequence:

1. Add linting and formatting without rewriting existing files.
2. Add shared `apiClient`, number/date formatters, and script loader.
3. Add shared poller with start, stop, and page-unload cleanup.
4. Add a chart registry with create, update, resize, and destroy lifecycle.
5. Centralize chart colors, typography, tooltip, and empty-state defaults.

Exit criteria:

- New features do not call raw `fetch()` or implement local `loadScript()`.
- New chart code does not manage lifecycle independently.

## Phase 3: Solar and Electricity Reference Migration

Progress:

- [x] Migrate Solar popup to ES Modules and shared frontend foundation.
- [x] Define shared today/month response contracts.
- [x] Add backend Electricity aggregation so the frontend does not know station names.
- [x] Move Electricity popup from ApexCharts to the selected standard chart engine.
- [x] Move Solar and Electricity popup layout to shared popup components.
- [x] Remove duplicate chart CDN loads from these pages.

Recommended PR sequence:

1. Define shared today/month response contracts.
2. Add backend Electricity aggregation so the frontend does not know station names.
3. Move Electricity popup from ApexCharts to the selected standard chart engine.
4. Move Solar and Electricity popup layout to shared popup components.
5. Remove duplicate chart CDN loads from these pages.

Exit criteria:

- Both popups use one chart engine, one theme, and one data contract.
- Totals and data labels are implemented through shared helpers.

## Phase 4: Backend API Separation

Progress:

- [x] Introduce canonical Solar and Electricity API routes while keeping old endpoints operational.
- [x] Split page routes from API routes.
- [x] Extract Power Meter KPI cost endpoints into a dedicated API router.
- [x] Extract Power Meter report endpoints into a dedicated API router.
- [x] Extract Power Meter meter catalog and history endpoints into a dedicated API router.
- [x] Reuse the canonical Electricity API router for the legacy Power Meter URL.
- [x] Extract Power Meter realtime state, polling, and WebSocket transport from the legacy router.
- [x] Move Power Meter realtime lifecycle ownership to application startup and shutdown.
- [x] Move Solar latest power logic to the Solar API while keeping the Power Meter legacy URL.
- [x] Split Power Meter routes by responsibility.
- [x] Split Water routes by responsibility.
- [x] Extract Water realtime state, polling, and WebSocket transport into a lifecycle-managed service.
- [x] Add compatibility adapters and deprecation logs.
- [x] Migrate Solar and Electricity popup API clients to canonical APIs.
- [ ] Remove old endpoints only after frontend migration.

Current Power Meter route map:

- `/powermeter` pages: `routes/powermeter/page.route.js`
- `/powermeter/ws`, `/powermeter/powermeter_data`, `/powermeter/powermeter_config`: `routes/powermeter/realtime.route.js`
- `/powermeter/api/pm_locations`, `/powermeter/api/pm_devices`, `/powermeter/api/pm_params`, `/powermeter/api/history`: `routes/powermeter/meter-api.route.js`
- `/powermeter/api/kpi/*`: `routes/powermeter/kpi-api.route.js`
- `/powermeter/api/report/*`: `routes/powermeter/report-api.route.js`
- `/powermeter/api/electricity/*`: compatibility alias to `routes/api/electricity.route.js`
- `/powermeter/api/solar-latest-power`: compatibility alias to `routes/api/solar.route.js` through `routes/powermeter/solar-compat-api.route.js`

Compatibility aliases are intentionally retained until the affected frontend modules migrate to canonical APIs.

Compatibility API map:

| Legacy endpoint                      | Canonical endpoint        | Status                                                           |
| ------------------------------------ | ------------------------- | ---------------------------------------------------------------- |
| `/powermeter/api/electricity/*`      | `/api/electricity/*`      | Logs once per process runtime; popup migrated                    |
| `/powermeter/api/solar-latest-power` | `/api/solar/latest-power` | Logs once per process runtime                                    |
| `/api/sol/*`                         | `/api/solar/*`            | Logs once per process runtime; popup migrated, dashboard pending |

Current Water route map:

- `/water` pages: `routes/water/page.route.js`
- `/water/ws`, `/water/flowmeter_config`, `/water/flowmeter_data`: `routes/water/realtime.route.js`
- `/water/api/wateralarm/*`: `routes/water/alarm-api.route.js`
- `/water/api/fm_location`, `/water/api/params`, `/water/api/history`: `routes/water/meter-api.route.js`
- `/water/api/report/*`: `routes/water/report-api.route.js`

Recommended PR sequence:

1. Introduce canonical API routes while keeping old endpoints operational.
2. Split page routes from API routes.
3. Split large Power Meter and Water routes by responsibility.
4. Add compatibility adapters and deprecation logs.
5. Remove old endpoints only after frontend migration.

## Phase 5: Remaining Feature Migration

Suggested order:

1. Environment popup
2. Solar dashboard
3. KPI cost dashboard
4. Power meter report
5. Flowmeter report
6. Sensor charts
7. CMS charts

## Phase 6: Dead-Code Removal

Delete only after affected features have migrated and smoke tests exist.

Suggested PR order:

1. High-confidence orphan assets
2. Commented-out feature modules confirmed by owners
3. Duplicate library loaders and CDN tags
4. Deprecated routes and compatibility adapters
5. Unused global CSS

## Verification Required Per PR

- Syntax and lint checks
- Route smoke test
- API response comparison where applicable
- Manual verification of affected pages
- Chart total comparison with the previous implementation
- No unrelated formatting or metadata churn
