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
- [x] Reuse the canonical Electricity API router under the Electricity namespace.
- [x] Extract Power Meter realtime state, polling, and WebSocket transport from the legacy router.
- [x] Move Power Meter realtime lifecycle ownership to application startup and shutdown.
- [x] Move Solar latest power logic to the Solar API while keeping the Power Meter legacy URL.
- [x] Split Power Meter routes by responsibility.
- [x] Split Water routes by responsibility.
- [x] Extract Water realtime state, polling, and WebSocket transport into a lifecycle-managed service.
- [x] Add compatibility adapters and deprecation logs.
- [x] Migrate Solar and Electricity popup API clients to canonical APIs.
- [x] Remove the unused `/powermeter/api/electricity/*` compatibility alias.
- [x] Remove unused legacy Solar dashboard endpoints with no frontend callers.
- [x] Remove the unused `/powermeter/api/solar-latest-power` compatibility alias.
- [x] Stabilize SQL pool timeout and startup failure handling for display APIs.
- [x] Migrate Solar dashboard frontend to the canonical Solar API.
- [x] Remove the unused `/api/sol/*` compatibility alias.
- [x] Audit active Power Meter API callers before removing more legacy endpoints.
- [x] Remove unused Power Meter KPI breakdown endpoints with no frontend callers.
- [x] Remove experimental CMS surface and orphan Water analytics/RO assets.
- [x] Remove high-confidence orphan frontend assets.
- [x] Remove duplicate page-level Chart.js and Bootstrap CDN tags.
- [x] Rename legacy abbreviated assets and templates to descriptive kebab-case names.
- [x] Rename remaining backend model and helper files to descriptive kebab-case names.
- [ ] Remove old endpoints only after frontend migration.

Current Power Meter route map:

- `/powermeter` pages: `routes/powermeter/page.route.js`
- `/powermeter/ws`, `/powermeter/powermeter_data`, `/powermeter/powermeter_config`: `routes/powermeter/realtime.route.js`
- `/powermeter/api/pm_locations`, `/powermeter/api/pm_devices`, `/powermeter/api/pm_params`, `/powermeter/api/history`: `routes/powermeter/meter-api.route.js`
- `/powermeter/api/kpi/*`: `routes/powermeter/kpi-api.route.js`
- `/powermeter/api/report/*`: `routes/powermeter/report-api.route.js`

Power Meter audit result:

- Keep `/powermeter/powermeter_data` and `/powermeter/ws`; `public/js/features/electricity/electricity-powermeter-page.js` uses them for realtime display.
- Keep `/powermeter/api/pm_locations`, `/powermeter/api/pm_devices`, `/powermeter/api/pm_params`, and `/powermeter/api/history`; the main Power Meter view and reports still use them.
- Keep `/powermeter/api/kpi/cost_summary`, `/powermeter/api/kpi/hourly_breakdown`, `/powermeter/api/kpi/monthly_daily_breakdown`, and `/powermeter/api/kpi/yearly_cost_history`; the standalone cost analytics page script was removed when the page was reduced to a header-only placeholder.
- Keep `/powermeter/api/report/all_locations_summary`, `/powermeter/api/report/detailed_history`, and `/powermeter/api/report/evn_history`; `public/js/report.js` uses them.
- Removed unused KPI endpoints: `/powermeter/api/kpi/daily_breakdown` and `/powermeter/api/kpi/period_breakdown`.

Compatibility aliases are intentionally retained until the affected frontend modules migrate to canonical APIs.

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

Progress:

- [x] Move Environment popup frontend data refresh to shared `apiClient` and poller helpers.
- [x] Move Environment popup script into the feature module structure.
- [x] Move KPI cost dashboard charts from ApexCharts to shared Chart.js foundation.
- [x] Move Power Meter report cost distribution chart from ApexCharts to shared Chart.js foundation.
- [x] Move Power Meter report API calls to shared `apiClient`.
- [x] Move Flowmeter report chart from ApexCharts to shared Chart.js foundation.
- [x] Move Flowmeter report API calls to shared `apiClient`.
- [x] Move Workshop average Sensor chart page data calls to shared `apiClient`.
- [x] Move Sensor detail chart page data calls to shared `apiClient`.
- [x] Move Dashboard Sensor/Environment data calls to shared `apiClient`.
- [x] Clarify Environment dashboard naming while keeping legacy Dashboard routes operational.
- [x] Move Management Drive folder page data calls to shared `apiClient`.
- [x] Move Solar dashboard data calls to shared `apiClient`.
- [x] Move Powermeter dashboard data calls to shared `apiClient`.
- [x] Move Flowmeter diagram data calls to shared `apiClient`.
- [x] Move Water alarm data calls to shared `apiClient`.

Suggested order:

1. Environment popup
2. KPI cost dashboard
3. Power meter report
4. Flowmeter report
5. Sensor charts

## Phase 6: Dead-Code Removal

Delete only after affected features have migrated and smoke tests exist.

Suggested PR order:

1. Deprecated routes and compatibility adapters with no active frontend callers
2. Unused global CSS
3. Remaining commented-out feature modules confirmed by owners

## Verification Required Per PR

- Syntax and lint checks
- Route smoke test
- API response comparison where applicable
- Manual verification of affected pages
- Chart total comparison with the previous implementation
- No unrelated formatting or metadata churn

Latest local rename batch note:

- Backend model/helper kebab-case rename completed locally; `npm run check` is pending on a machine with Node/npm available.
- Environment popup shared-helper migration completed locally; `npm run check` and manual popup smoke test are pending on a machine with `.env` and Node/npm available.
- Environment popup feature-module move completed locally; `npm run check` and manual popup smoke test are pending on a machine with `.env` and Node/npm available.
- KPI cost dashboard Chart.js migration completed locally; `npm run check` and manual KPI dashboard smoke test are pending on a machine with `.env` and Node/npm available.
- Power Meter report cost distribution Chart.js migration completed locally; `npm run check` and manual report smoke test are pending on a machine with `.env` and Node/npm available.
- Power Meter report API client migration completed locally; `npm run check` and manual report smoke test are pending on a machine with `.env` and Node/npm available.
- Flowmeter report Chart.js migration completed locally; `npm run check` and manual flowmeter report smoke test are pending on a machine with `.env` and Node/npm available.
- Flowmeter report API client migration completed locally; `npm run check` and manual flowmeter report smoke test are pending on a machine with `.env` and Node/npm available.
- Workshop average Sensor chart API client migration completed locally; `npm run check` and manual sensor chart smoke test are pending on a machine with `.env` and Node/npm available.
- Sensor detail chart API client migration completed locally; `npm run check` and manual sensor chart smoke test are pending on a machine with `.env` and Node/npm available.
- Dashboard Sensor/Environment API client migration completed locally; `npm run check` and manual dashboard smoke test are pending on a machine with `.env` and Node/npm available.
- Environment dashboard naming cleanup completed locally; `/environment` routes and labels are active while legacy `/dashboard` routes remain for compatibility. `npm run check` and manual route smoke tests are pending on a machine with `.env` and Node/npm available.
- Management Drive folder API client migration completed locally; `npm run check` and manual management Drive page smoke test are pending on a machine with `.env` and Node/npm available.
- Solar dashboard API client migration completed locally; `npm run check` and manual solar dashboard smoke test are pending on a machine with `.env` and Node/npm available.
- Powermeter dashboard API client migration completed locally; `npm run check` and manual powermeter dashboard smoke test are pending on a machine with `.env` and Node/npm available.
- Flowmeter diagram API client migration completed locally; `npm run check` and manual flowmeter diagram smoke test are pending on a machine with `.env` and Node/npm available.
- Water alarm API client migration completed locally; `npm run check` and manual water alarm smoke test are pending on a machine with `.env` and Node/npm available.
