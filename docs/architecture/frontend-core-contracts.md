# Frontend Core Contracts

New browser foundation modules use ES Modules. They are intentionally independent
from existing feature code until each feature is migrated and verified.

## `api-client.js`

Responsibilities:

- Build requests from an optional base URL.
- Set JSON request and response headers.
- Parse JSON, text, and empty responses.
- Throw structured `ApiError` instances for network and HTTP failures.

Feature code must not duplicate `fetchJson()` after migration.

## `poller.js`

Responsibilities:

- Start and stop a polling interval.
- Optionally run immediately.
- Prevent overlapping executions of the same task.
- Stop on `pagehide` and `beforeunload`.

Feature code owns the polling interval value and error reporting.

## `date-formatters.js`

Responsibilities:

- Format dates and date-times for display.
- Produce local `YYYY-MM-DD` and `YYYY-MM` keys.

Date keys must use local date components instead of `toISOString()` to avoid
timezone-related day changes.

## `number-formatters.js`

Responsibilities:

- Format general numbers and energy values.
- Format compact chart labels.
- Safely sum numeric input.

Feature code owns business-specific currency and unit labels.

## `dom-utils.js`

Responsibilities:

- Resolve an element by ID, selector, or direct reference.
- Update common element state.
- Run page initialization after DOM readiness.

These helpers must remain small and must not become a UI framework.

## `script-loader.js`

Responsibilities:

- Load external scripts once.
- Reuse in-flight requests.
- Expose load failures to callers.

This loader is transitional. The target state is to serve pinned dependencies
through one controlled asset-loading path.

## Chart Foundation

### `chart-registry.js`

Owns chart instance replacement, lookup, resize, and destruction. Feature modules
must not maintain independent chart maps after migration.

### `chart-theme.js`

Defines shared colors and base Cartesian Chart.js options. Feature chart modules
may extend these options but must not mutate shared constants.

### `chart-factory.js`

Creates Chart.js instances and registers them with the shared lifecycle registry.
The factory accepts an injected Chart.js constructor so its lifecycle can be tested
without a browser canvas.

### `chart-formatters.js`

Provides chart-specific axis, badge, and tooltip formatting built on the shared
number formatters.
