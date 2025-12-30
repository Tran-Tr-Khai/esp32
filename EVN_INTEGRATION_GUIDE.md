# EVN Electricity Data Integration Guide

## Overview
This guide documents the full-stack integration of EVN (Electricity Company) scraped data into the existing Node.js/Express/ApexCharts dashboard.

## Architecture

### Database Layer
- **Table**: `evncpc_final_2` (SQL Server)
- **ETL**: Stored procedure `sp_ETL_Clean_EVN_Data` handles data cleaning and interpolation
- **Key Fields**: voltage, current, power, energy (with time-of-use breakdowns: bt/cd/td)

### Backend Layer

#### 1. Model: `models/evn.model.js`
New model created to query EVN data independently from IoT sensors.

**Key Functions**:
- `getEVNParams()` - Returns available EVN parameters with labels and units
- `queryEVNHourly(param, fromDate, toDate)` - Aggregates data by hour (0-23)
- `queryEVNRaw(param, fromDate, toDate)` - Returns raw timestamped data points
- `queryEVNEnergyHourly(energyParam, fromDate, toDate)` - Computes energy deltas per hour

**Special Features**:
- Filters out interpolated data (`Is_Interpolated = 0`)
- Handles cumulative energy with LAG() window function for delta calculation
- Supports time-of-use energy parameters (bt, cd, td)

#### 2. Routes: `routes/powermeter/index.route.js`
Modified existing powermeter routes to handle EVN data source.

**Changes**:
- Import EVN model functions
- `/api/pm_locations` - Adds "EVN (Electricity Company)" to location list
- `/api/pm_params?location=EVN` - Returns EVN-specific parameters
- `/api/history` - Routes to EVN queries when location contains "EVN"

### Frontend Layer

#### Modified: `public/js/chart.js`

**Key Changes**:

1. **Dynamic Parameter Loading**:
   ```javascript
   async function reloadParams(location)
   ```
   - Fetches parameters based on selected location
   - Rebuilds parameter checkboxes dynamically
   - Updates PARAM_META for unit matching

2. **Location Change Handler**:
   - Detects when EVN location is selected
   - Disables device dropdown (EVN has no device concept)
   - Shows "N/A (EVN data)" placeholder
   - Triggers parameter reload for EVN-specific params

3. **Chart Update Logic**:
   - Adds `isEVN` flag detection
   - Uses `pm_location` query param for EVN instead of `pm_id`
   - Maintains backward compatibility with IoT sensor data

4. **UI State Management**:
   - Device dropdown opacity changes to indicate disabled state
   - Parameters automatically refresh when switching between EVN and IoT

## Usage

### 1. Backend Setup
Ensure the EVN stored procedure runs regularly:
```sql
-- Run ETL for yesterday's data
DECLARE @Yesterday DATE = CAST(GETDATE() - 1 AS DATE);
DECLARE @Today DATE = CAST(GETDATE() AS DATE);
EXEC sp_ETL_Clean_EVN_Data @Yesterday, @Today;
```

### 2. Frontend Usage

**Step 1**: Select Location
- Choose "EVN (Electricity Company)" from Location dropdown
- Device dropdown will automatically disable

**Step 2**: Select Parameters
- Click "select params" button
- Choose one or more EVN parameters (e.g., energy_kWh, voltage_LN_avg)
- Parameters with matching units can be combined

**Step 3**: Set Date Range
- Select from/to dates
- Optionally exclude specific dates

**Step 4**: Generate Chart
- Click "Update Chart" button
- Charts will render with ApexCharts line visualization

### 3. API Endpoints

#### Get EVN Parameters
```bash
GET /powermeter/api/pm_params?location=EVN%20(Electricity%20Company)
```

**Response**:
```json
{
  "params": [
    { "key": "energy_kWh", "label": "Energy [kWh]", "unit": "kWh" },
    { "key": "voltage_LN_avg", "label": "Voltage (LN avg) [V]", "unit": "V" },
    ...
  ]
}
```

#### Get EVN History (Hourly)
```bash
GET /powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_kWh&from=2025-12-29&to=2025-12-29
```

**Response**:
```json
{
  "series": [
    { "hour": 0, "value": 125.5 },
    { "hour": 1, "value": 110.2 },
    ...
  ]
}
```

#### Get EVN History (Raw/15-min)
```bash
GET /powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=power_total&from=2025-12-29&to=2025-12-29&granularity=raw
```

**Response**:
```json
{
  "series": [
    { "timestamp": "2025-12-29T00:00:00.000Z", "value": 450.5 },
    { "timestamp": "2025-12-29T00:30:00.000Z", "value": 460.2 },
    ...
  ]
}
```

## Key Features

### 1. Separation of Concerns
- EVN data uses dedicated model (`evn.model.js`)
- Different ETL logic from real-time IoT sensors
- Maintains backward compatibility with existing sensor dashboard

### 2. Smart UI Behavior
- Device dropdown auto-disables for EVN (aggregated utility data)
- Parameter dropdown dynamically updates based on data source
- Unit-matching logic prevents mixing incompatible parameters

### 3. Energy Delta Calculation
- Handles cumulative energy meters correctly
- Uses SQL LAG() window function for per-hour consumption
- Supports time-of-use energy breakdown (off-peak, normal, peak)

### 4. Data Quality
- Filters interpolated data points
- Handles missing data gracefully
- Normalizes hourly data to always show 24 hours

## Troubleshooting

### Issue: No data showing for EVN
**Check**:
1. Verify `evncpc_final_2` table has data for selected date range
2. Check `Is_Interpolated` flag - only real data (`= 0`) is used
3. Confirm stored procedure ran successfully

### Issue: Device dropdown still enabled for EVN
**Solution**:
- Clear browser cache
- Verify location name contains "EVN" substring
- Check browser console for JavaScript errors

### Issue: Parameters not refreshing
**Solution**:
- Check network tab for `/api/pm_params?location=...` call
- Verify backend returns EVN params when location includes "EVN"
- Ensure `reloadParams()` function is called on location change

## Future Enhancements

1. **Cost Analysis for EVN**:
   - Integrate time-of-use pricing with energy_bt/cd/td
   - Compare EVN utility bills vs. IoT sensor measurements

2. **Real-time EVN Data**:
   - If EVN provides API access, add real-time polling
   - WebSocket updates for live utility feed

3. **Anomaly Detection**:
   - Flag unusual consumption patterns
   - Alert when EVN data diverges from sensor data

4. **Export Functionality**:
   - CSV/Excel export for EVN data
   - PDF report generation with charts

## Testing

### Manual Testing Checklist
- [ ] Select EVN location → Device dropdown disables
- [ ] EVN parameters load correctly
- [ ] Select energy_kWh → Chart shows hourly consumption
- [ ] Select voltage_LN_avg → Chart shows voltage trend
- [ ] Date range filter works
- [ ] Multiple parameters with same unit can be selected
- [ ] Switching back to IoT location re-enables device dropdown
- [ ] Raw granularity works for EVN non-energy params

### API Testing
```bash
# Test locations include EVN
curl http://localhost:3000/powermeter/api/pm_locations

# Test EVN params
curl "http://localhost:3000/powermeter/api/pm_params?location=EVN%20(Electricity%20Company)"

# Test EVN history
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_kWh&from=2025-12-29&to=2025-12-29"
```

## Files Modified/Created

### Created:
- `models/evn.model.js` - EVN data model

### Modified:
- `routes/powermeter/index.route.js` - Added EVN routing logic
- `public/js/chart.js` - Frontend EVN integration

### Existing (Referenced):
- `sql/evn.sql` - Database schema and ETL procedure
- `models/pm.model.js` - Existing IoT sensor model (unchanged)

## Notes
- EVN data is stored separately to allow different ETL schedules
- The integration is designed to be non-breaking for existing IoT functionality
- ApexCharts (not Chart.js) is used for visualization
- All queries use parameterized SQL to prevent injection attacks
