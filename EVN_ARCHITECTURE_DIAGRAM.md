# EVN Integration Architecture

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        SQL SERVER DATABASE                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────────┐         ┌──────────────────┐             │
│  │  evncpc_tb_2     │         │  pm_status_history│            │
│  │  (Raw EVN Data)  │         │  (IoT Sensors)    │            │
│  └────────┬─────────┘         └──────────┬────────┘             │
│           │                              │                      │
│           │ sp_ETL_Clean_EVN_Data        │ Real-time Insert     │
│           ▼                              ▼                      │
│  ┌──────────────────┐         ┌──────────────────┐             │
│  │ evncpc_final_2   │         │  pm_status_history│            │
│  │ (Cleaned EVN)    │         │  (Historical)     │            │
│  └────────┬─────────┘         └──────────┬────────┘             │
│           │                              │                      │
└───────────┼──────────────────────────────┼──────────────────────┘
            │                              │
            │                              │
            ▼                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      NODE.JS EXPRESS SERVER                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────────┐         ┌──────────────────┐             │
│  │  evn.model.js    │         │  pm.model.js     │             │
│  │                  │         │                  │             │
│  │ • getEVNParams() │         │ • getLocations() │             │
│  │ • queryEVNHourly │         │ • getDevices()   │             │
│  │ • queryEVNRaw    │         │ • queryHourly    │             │
│  └────────┬─────────┘         └──────────┬────────┘             │
│           │                              │                      │
│           └──────────┬───────────────────┘                      │
│                      ▼                                           │
│        ┌────────────────────────────┐                           │
│        │ routes/powermeter/index.js │                           │
│        │                            │                           │
│        │ /api/pm_locations          │ → Adds "EVN" option      │
│        │ /api/pm_params?location=   │ → Routes by location     │
│        │ /api/history               │ → Detects EVN/IoT        │
│        └──────────┬─────────────────┘                           │
│                   │                                              │
└───────────────────┼──────────────────────────────────────────────┘
                    │ JSON API
                    ▼
┌─────────────────────────────────────────────────────────────────┐
│                      FRONTEND (BROWSER)                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌────────────────────────────────────────────────────┐         │
│  │              public/js/chart.js                    │         │
│  │                                                    │         │
│  │  1. User selects "EVN (Electricity Company)"      │         │
│  │     └─→ Disables device dropdown                  │         │
│  │     └─→ Calls reloadParams(location)              │         │
│  │                                                    │         │
│  │  2. reloadParams() fetches EVN-specific params    │         │
│  │     └─→ GET /api/pm_params?location=EVN           │         │
│  │                                                    │         │
│  │  3. User selects params & clicks "Update Chart"   │         │
│  │     └─→ GET /api/history?pm_location=EVN&...      │         │
│  │                                                    │         │
│  │  4. ApexCharts renders data                       │         │
│  │     └─→ Line charts with smooth curves            │         │
│  └────────────────────────────────────────────────────┘         │
│                                                                  │
│  ┌────────────────────────────────────────────────────┐         │
│  │                    UI Controls                     │         │
│  ├────────────────────────────────────────────────────┤         │
│  │ [Location: EVN ▼]    (Select EVN or Workshop)     │         │
│  │ [Device: N/A    ]    (Disabled for EVN)           │         │
│  │ [Params: 2 sel ▼]    (energy_kWh, voltage_LN_avg) │         │
│  │ [From: 2025-12-29]   [To: 2025-12-29]             │         │
│  │ [Update Chart]                                     │         │
│  └────────────────────────────────────────────────────┘         │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Decision Tree: Location Selection

```
User selects Location
        │
        ├─── Contains "EVN"?
        │    ├─── YES
        │    │    ├─→ Disable device dropdown
        │    │    ├─→ Set device to "N/A (EVN data)"
        │    │    ├─→ Fetch EVN params: /api/pm_params?location=EVN
        │    │    └─→ Backend routes to evn.model.js
        │    │
        │    └─── NO (Workshop 1, 2, etc.)
        │         ├─→ Enable device dropdown
        │         ├─→ Fetch devices: /api/pm_devices?location=...
        │         ├─→ Fetch IoT params: /api/pm_params
        │         └─→ Backend routes to pm.model.js
        │
        ▼
User clicks "Update Chart"
        │
        ├─→ Build API request with location/device/params/dates
        ├─→ Fetch data: /api/history
        │   └─→ Backend detects EVN vs IoT from location
        ├─→ Render with ApexCharts
        └─→ Display charts grouped by date
```

## API Request Flow

### Example 1: EVN Energy Data
```
Frontend Request:
GET /powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_kWh&from=2025-12-29&to=2025-12-29

Backend Processing:
1. index.route.js detects location.includes('EVN') ✓
2. Calls queryEVNHourly('energy_kWh', '2025-12-29', '2025-12-29')
3. evn.model.js detects param.startsWith('energy_') ✓
4. Routes to queryEVNEnergyHourly() → Uses LAG() for deltas
5. Returns normalized 24-hour array

Response:
{
  "series": [
    { "hour": 0, "value": 125.5 },
    { "hour": 1, "value": 110.2 },
    ...
    { "hour": 23, "value": 135.8 }
  ]
}
```

### Example 2: IoT Power Data
```
Frontend Request:
GET /powermeter/api/history?pm_id=PM0001&param=power_total&from=2025-12-29&to=2025-12-29

Backend Processing:
1. index.route.js detects pm_location does NOT include 'EVN' ✓
2. Falls through to existing IoT logic
3. Calls queryHourly('PM0001', null, 'power_total', ...)
4. pm.model.js queries pm_status_history table
5. Returns aggregated hourly data

Response:
{
  "series": [
    { "hour": 0, "value": 450.3 },
    { "hour": 1, "value": 445.7 },
    ...
    { "hour": 23, "value": 460.1 }
  ]
}
```

## Key Integration Points

| Component | EVN Logic | IoT Logic |
|-----------|-----------|-----------|
| **Location** | "EVN (Electricity Company)" | "Workshop 1", "Workshop 2", etc. |
| **Device** | N/A (disabled) | PM0001, PM0002, etc. |
| **Parameters** | From `getEVNParams()` | From `getAvailableParams()` |
| **Data Source** | `evncpc_final_2` table | `pm_status_history` table |
| **Model** | `evn.model.js` | `pm.model.js` |
| **Energy Calc** | LAG() deltas | LAG() deltas (queryEnergyHourly) |
| **Interpolation** | Excluded (`Is_Interpolated = 0`) | N/A |

## UI State Transitions

```
Initial State (IoT):
┌─────────────────────────────┐
│ Location: [Workshop 1   ▼] │
│ Device:   [PM0001        ▼] │ ← Enabled
│ Params:   [select params ▼] │
└─────────────────────────────┘

User selects EVN:
┌─────────────────────────────┐
│ Location: [EVN           ▼] │
│ Device:   [N/A (EVN data)  ] │ ← Disabled, opacity 0.5
│ Params:   [select params ▼] │
└─────────────────────────────┘
          ↓
     reloadParams()
          ↓
┌─────────────────────────────┐
│ Params:                     │
│ ☑ Energy [kWh]              │ ← EVN-specific
│ ☐ Voltage (LN avg) [V]      │
│ ☐ Energy (Off-Peak) [kWh]   │
│ ☐ Energy (Normal) [kWh]     │
│ ☐ Energy (Peak) [kWh]       │
└─────────────────────────────┘

User switches back to IoT:
┌─────────────────────────────┐
│ Location: [Workshop 2    ▼] │
│ Device:   [PM0002        ▼] │ ← Re-enabled, opacity 1
│ Params:   [select params ▼] │
└─────────────────────────────┘
          ↓
  populateDevices() + reloadParams()
          ↓
┌─────────────────────────────┐
│ Params:                     │
│ ☐ Power (total) [kW]        │ ← IoT-specific
│ ☐ Current (avg) [A]         │
│ ☐ Voltage (LL avg) [V]      │
└─────────────────────────────┘
```
