# EVN Integration Quick Start

## ✅ Pre-Deployment Checklist

### Database Setup
- [ ] Confirm `evncpc_final_2` table exists in SQL Server
- [ ] Verify stored procedure `sp_ETL_Clean_EVN_Data` is created
- [ ] Run ETL procedure for at least one day of data
- [ ] Check that data exists: `SELECT TOP 10 * FROM evncpc_final_2 ORDER BY timestamp DESC`

### Backend Files
- [x] Created: `models/evn.model.js` (EVN data model)
- [x] Modified: `routes/powermeter/index.route.js` (Added EVN routing)
- [ ] Verify database connection string in `db.js` includes correct database

### Frontend Files  
- [x] Modified: `public/js/chart.js` (EVN UI integration)
- [ ] Clear browser cache after deployment

## 🚀 Testing Steps

### 1. Test Backend API

```bash
# Terminal 1: Start your Node.js server
cd D:\pj\esp32_1\esp32
npm start   # or node app.js

# Terminal 2: Test API endpoints
# Test 1: Check locations include EVN
curl http://localhost:3000/powermeter/api/pm_locations

# Expected: { "locations": ["Workshop 1", "Workshop 2", ..., "EVN (Electricity Company)"] }

# Test 2: Get EVN parameters
curl "http://localhost:3000/powermeter/api/pm_params?location=EVN%20(Electricity%20Company)"

# Expected: { "params": [{ "key": "energy_kWh", "label": "Energy [kWh]", ... }] }

# Test 3: Get EVN data for yesterday
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_kWh&from=2025-12-29&to=2025-12-29"

# Expected: { "series": [{ "hour": 0, "value": 123.45 }, ...] }
```

### 2. Test Frontend UI

1. Open browser: `http://localhost:3000/powermeter`
2. In Location dropdown, select **"EVN (Electricity Company)"**
   - ✅ Device dropdown should become disabled
   - ✅ Device dropdown should show "N/A (EVN data)"
   - ✅ Device dropdown opacity should be 0.5 (faded)
3. Click **"select params"** dropdown
   - ✅ Should show EVN-specific parameters
   - ✅ Should include: Energy [kWh], Voltage (LN avg) [V], Energy (Off-Peak), etc.
4. Select **"Energy [kWh]"** parameter
5. Set date range (e.g., yesterday to yesterday)
6. Click **"Update Chart"**
   - ✅ Chart should render showing hourly energy consumption
   - ✅ Each hour (0-23) should have a data point
7. Switch back to an IoT location (e.g., "Workshop 1")
   - ✅ Device dropdown should re-enable
   - ✅ Device dropdown should populate with device list
   - ✅ Parameters should switch back to IoT params

### 3. Test Edge Cases

**Test: Multiple parameters with same unit**
- Select "Energy [kWh]" and "Energy (Off-Peak) [kWh]"
- ✅ Both should be allowed (same unit)
- ✅ Chart should show both series

**Test: Multiple parameters with different units**
- Select "Energy [kWh]" (unit: kWh)
- Try to also select "Voltage (LN avg) [V]" (unit: V)
- ✅ Second param should be disabled/grayed out
- ✅ Tooltip should explain unit mismatch

**Test: Raw granularity for voltage**
- Select "Voltage (LN avg) [V]"
- In URL or via code, add `&granularity=raw`
- ✅ Should show 30-minute interval data points (not just hourly)

**Test: Empty date range**
- Select date range with no data
- ✅ Should show empty/zero values gracefully
- ✅ Should not crash or show error

## 🐛 Troubleshooting

### Problem: "EVN" location not appearing in dropdown
**Solution**:
```javascript
// Check routes/powermeter/index.route.js line ~140
// Should add EVN to locations list:
if (!list.includes(evnLocation)) {
    list.push(evnLocation);
}
```

### Problem: Device dropdown not disabling for EVN
**Solution**:
```javascript
// Check public/js/chart.js location change handler
// Should detect: if (location && location.includes('EVN'))
// Then: deviceSelect.disabled = true;
```

### Problem: No data returned from API
**Check**:
1. SQL query: `SELECT COUNT(*) FROM evncpc_final_2 WHERE Is_Interpolated = 0`
2. Date format: Must be 'YYYY-MM-DD' (e.g., '2025-12-29')
3. Backend console logs for SQL errors
4. Network tab in browser DevTools

### Problem: Charts not rendering
**Check**:
1. ApexCharts library loaded: Check `<script>` tag in HTML
2. Browser console for JavaScript errors
3. Verify API response has `series` array
4. Check chart container exists: `document.getElementById('power-timeseries-chart-wrapper')`

### Problem: Parameters not refreshing on location change
**Check**:
1. `reloadParams()` function is called in location change handler
2. Network request to `/api/pm_params?location=...` succeeds
3. PARAM_META is being updated with new params
4. Event listeners are re-attached after rebuilding param checkboxes

## 📊 Example Queries

### Get EVN energy consumption for a week
```bash
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_kWh&from=2025-12-23&to=2025-12-29"
```

### Get EVN voltage data with raw granularity
```bash
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=voltage_LN_avg&from=2025-12-29&to=2025-12-29&granularity=raw"
```

### Compare EVN energy breakdown (peak vs off-peak)
```bash
# Off-Peak
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_bt&from=2025-12-29&to=2025-12-29"

# Peak
curl "http://localhost:3000/powermeter/api/history?pm_location=EVN%20(Electricity%20Company)&param=energy_td&from=2025-12-29&to=2025-12-29"
```

## 🔄 Maintenance

### Daily ETL Job
Schedule this to run daily at 1 AM:
```sql
-- SQL Server Agent Job or Windows Task Scheduler
DECLARE @Yesterday DATE = CAST(GETDATE() - 1 AS DATE);
DECLARE @Today DATE = CAST(GETDATE() AS DATE);
EXEC sp_ETL_Clean_EVN_Data @Yesterday, @Today;
```

### Backfill Historical Data
If you need to process multiple days:
```sql
-- Backfill last 30 days
DECLARE @StartDate DATE = CAST(GETDATE() - 30 AS DATE);
DECLARE @EndDate DATE = CAST(GETDATE() AS DATE);
DECLARE @CurrentDate DATE = @StartDate;

WHILE @CurrentDate < @EndDate
BEGIN
    PRINT 'Processing: ' + CAST(@CurrentDate AS VARCHAR);
    EXEC sp_ETL_Clean_EVN_Data @CurrentDate, DATEADD(DAY, 1, @CurrentDate);
    SET @CurrentDate = DATEADD(DAY, 1, @CurrentDate);
END
```

### Monitor Data Quality
```sql
-- Check interpolation ratio (should be low)
SELECT 
    CAST(timestamp AS DATE) AS date,
    COUNT(*) AS total_records,
    SUM(CASE WHEN Is_Interpolated = 1 THEN 1 ELSE 0 END) AS interpolated,
    CAST(SUM(CASE WHEN Is_Interpolated = 1 THEN 1 ELSE 0 END) * 100.0 / COUNT(*) AS DECIMAL(5,2)) AS interpolation_pct
FROM evncpc_final_2
WHERE timestamp >= CAST(GETDATE() - 7 AS DATE)
GROUP BY CAST(timestamp AS DATE)
ORDER BY date DESC;
```

## 📝 Deployment Notes

### Production Deployment
1. Backup database before running ETL stored procedure
2. Test API endpoints in staging environment first
3. Monitor server logs for errors after deployment
4. Clear CDN/browser cache if using caching layer
5. Inform users about new "EVN" location option

### Rollback Plan
If issues arise, you can temporarily disable EVN integration:
```javascript
// In routes/powermeter/index.route.js
// Comment out these lines:
// if (!list.includes(evnLocation)) {
//     list.push(evnLocation);
// }
```

### Performance Considerations
- EVN queries are optimized with clustered index on `timestamp`
- Raw data queries may be slow for date ranges > 7 days
- Consider adding date range validation in frontend
- Monitor SQL Server query performance with Execution Plans

## 🎉 Success Criteria

Your integration is successful when:
- ✅ EVN appears in location dropdown
- ✅ Selecting EVN disables device dropdown
- ✅ EVN parameters load correctly
- ✅ Charts render for EVN data
- ✅ Can switch between EVN and IoT seamlessly
- ✅ Energy delta calculation works correctly
- ✅ Raw granularity returns 30-minute data
- ✅ Unit-matching logic prevents incompatible params
- ✅ No JavaScript errors in browser console
- ✅ No SQL errors in server logs

## 📚 Additional Resources

- **Integration Guide**: `EVN_INTEGRATION_GUIDE.md`
- **Architecture Diagram**: `EVN_ARCHITECTURE_DIAGRAM.md`
- **Database Schema**: `sql/evn.sql`
- **EVN Model**: `models/evn.model.js`
- **Powermeter Routes**: `routes/powermeter/index.route.js`
- **Chart Controller**: `public/js/chart.js`

## 💬 Support

If you encounter issues:
1. Check browser console for JavaScript errors
2. Check server logs for SQL/API errors
3. Verify database connection and data existence
4. Review this checklist systematically
5. Use API test commands to isolate backend vs frontend issues
