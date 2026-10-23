# Machine Backend Refactor

Branch: `cleanup-machine-dead-code`

## Objective

Keep the Machine feature small and split responsibilities by runtime:

- Python server receives sensor heartbeats, stores history and broadcasts live state.
- Express/UI backend renders the page and queries PostgreSQL for dashboard data.
- Nginx exposes the public WebSocket endpoint and forwards it to Python.

Dashboard query code must remain in the Express/UI backend. The Python server is
not a read API for Machine history or reports.

## Runtime flow

```text
Browser
  |
  +-- GET /machine
  |     -> Express route
  |     -> views/machine/index.hbs
  |
  +-- GET /machine/api/*
  |     -> Express route
  |     -> models/machine.model.js
  |     -> PostgreSQL machine.config / machine.status_events
  |
  +-- WS /ws/machine-status
        -> Nginx auth_request to Express
        -> Nginx proxy to Python /ws/machine_data
        -> Python MachineStateStore broadcast

Sensor
  -> Python POST /sensor
  -> MachineStateStore
  -> machine history writer
  -> PostgreSQL machine.status_events
```

## Active endpoints

| Type | Endpoint | Owner | Purpose |
| --- | --- | --- | --- |
| Page | `GET /machine` | Express | Render the active Machine page |
| API | `GET /machine/api/workshop2/performance` | Express | Workshop performance |
| API | `GET /machine/api/:machineId/performance` | Express | Machine performance summary |
| API | `GET /machine/api/:machineId/timeline` | Express | Daily status timeline |
| API | `GET /machine/api/:machineId/monthly-performance` | Express | Monthly performance calendar |
| WebSocket | `WS /ws/machine-status` | Nginx | Public realtime endpoint |
| WebSocket | `WS /ws/machine_data` | Python | Internal upstream endpoint |

The workshop route is registered before the `:machineId` routes so `workshop2`
cannot be interpreted as a machine ID.

## Ownership

### Python server

Relevant code:

- `app/api/routes/machine.py`
- `app/modules/machine/runtime.py`
- `app/modules/machine/lifecycle.py`
- `app/modules/machine/storage.py`

Responsibilities:

- Validate sensor payloads.
- Maintain the in-memory realtime state.
- Persist status history through the machine storage layer.
- Broadcast the current state to WebSocket clients.

It does not contain the PostgreSQL dashboard queries used by the UI.

### Express/UI backend

Relevant code:

- `routes/machine/index.route.js`
- `models/machine.model.js`
- `utils/postgres.js`
- `views/machine/index.hbs`

Responsibilities:

- Load active machines from `machine.config`.
- Query `machine.status_events` for performance and history.
- Validate API dates and machine IDs.
- Render the active page and return JSON to the frontend.

The PostgreSQL model uses parameterized queries, one shared status-interval
builder and explicit numeric normalization for PostgreSQL aggregate results.

### Nginx

Configuration:

- `D:\pj\server\infra\nginx\machine-websocket.conf`

Responsibilities:

- Authenticate the WebSocket upgrade through Express
  `/_internal/auth/machine-websocket`.
- Forward `/ws/machine-status` to Python `/ws/machine_data`.
- Preserve WebSocket upgrade and forwarding headers.

Nginx does not contain Machine business logic or SQL queries.

## Removed legacy code

- Old Machine page and fullscreen routes.
- Workshop dashboard, overview, report and sensor-config routes.
- Unused Machine views for those routes.
- Unused SQL Server Machine model functions.
- Frontend calls to removed Machine endpoints.

The shared SQL Server connection remains available for unrelated legacy
features. It is not used by the active Machine flow.

## Runtime configuration

The Express/UI process must define one of:

```text
POSTGRES_DATABASE_URL=postgresql://user:password@host:5432/database
DATABASE_URL=postgresql://user:password@host:5432/database
```

`POSTGRES_DATABASE_URL` takes precedence. The Nginx fragment must be included
inside the public server block, while Express and Python should remain bound to
private/local interfaces.

## Verification

Completed:

- Python tests: `75 passed, 6 skipped`.
- Python Ruff check: passed.
- UI tests: `11 passed`.
- UI ESLint: passed.
- Changed JavaScript syntax checks: passed.
- `git diff --check`: passed.

Environment-dependent checks still require local services:

- PostgreSQL query smoke tests require the configured PostgreSQL instance.
- Nginx syntax/runtime verification requires the deployment Nginx instance.
