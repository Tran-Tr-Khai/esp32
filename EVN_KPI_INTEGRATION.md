# EVN KPI & Cost Integration Guide

## Tổng Quan

Hệ thống KPI Cost đã được tích hợp với dữ liệu EVN, sử dụng công thức tính toán chính xác từ file `kpi_cost.sql`.

## Công Thức Tính Toán EVN

### 1. Tính Tiêu Thụ Điện (kWh)
```sql
Kwh_BT = (CSDN_bt hiện tại - CSDN_bt trước đó) × 4000
Kwh_CD = (CSDN_cd hiện tại - CSDN_cd trước đó) × 4000
Kwh_TD = (CSDN_td hiện tại - CSDN_td trước đó) × 4000
```

### 2. Giá Điện EVN (VND/kWh)
| Loại Giờ | Mã | Giá (VND/kWh) |
|----------|-------|---------------|
| **Bình thường** (Off-peak) | BT | 1,833 |
| **Cao điểm** (Normal) | CD | 3,398 |
| **Thấp điểm** (Rush Hour)* | TD | 1,190 |

> *Lưu ý: Trong SQL gốc, "TD" (Thấp điểm) có giá thấp nhất (1,190 VND). Đây có thể là quy ước đặc biệt của EVN.

### 3. Tính Tổng Chi Phí
```sql
Tổng kWh = Kwh_BT + Kwh_CD + Kwh_TD
Tổng Tiền = (Kwh_BT × 1833) + (Kwh_CD × 3398) + (Kwh_TD × 1190)
```

## Kiến Trúc Hệ Thống

### Backend Models

#### 1. `models/evn_kpi.model.js` (MỚI)
Model mới dành riêng cho KPI EVN với các hàm:

- **`getEVNCostSummary(fromDate, toDate, excludeDates)`**
  - Tính tổng chi phí cho khoảng thời gian
  - Trả về: `{ today: số tiền hôm nay, total: tổng tiền }`

- **`getEVNDailyCostBreakdown(targetDate)`**
  - Phân tích chi phí theo khung giờ cho 1 ngày
  - Trả về: Array `[{ timeFrame, hours, mwh, percent, cost }]`

- **`getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates)`**
  - Phân tích chi phí theo khung giờ cho khoảng thời gian
  - Trả về: Array `[{ timeFrame, mwh, percent, cost }]`

- **`getEVNHourlyCostBreakdown(targetDate, compareDate)`**
  - Phân tích chi phí theo từng giờ, có so sánh với ngày khác
  - Trả về: `{ current: [], compare: [] }`

- **`getEVNMonthlyDailyCostBreakdown(yearMonth)`**
  - Phân tích chi phí theo ngày trong tháng
  - Trả về: Array `[{ date, timeFrame, cost }]`

#### 2. `models/pm_kpi.model.js` (GIỮ NGUYÊN)
Model cũ cho IoT sensors, vẫn hoạt động bình thường.

### API Endpoints

Tất cả các endpoint KPI đã được cập nhật để tự động phát hiện và routing dựa trên location:

```javascript
// Logic routing trong routes/powermeter/index.route.js
const summary = location.includes('EVN') 
    ? await getEVNCostSummary(...)      // → EVN data
    : await getCostSummary(...);         // → IoT sensors
```

#### API Routes Updated:
- ✅ `/api/kpi/cost_summary`
- ✅ `/api/kpi/daily_breakdown`
- ✅ `/api/kpi/period_breakdown`
- ✅ `/api/kpi/hourly_breakdown`
- ✅ `/api/kpi/monthly_daily_breakdown`

### Frontend

Frontend (`public/js/kpi_cost.js`) không cần thay đổi! Nó sẽ tự động hoạt động với EVN khi:
1. User chọn location "EVN (Electricity Company)"
2. Backend tự động routing đến EVN model
3. Dữ liệu trả về có cùng format với IoT

## So Sánh: EVN vs IoT Sensors

| Tiêu Chí | EVN | IoT Sensors |
|----------|-----|-------------|
| **Nguồn Dữ Liệu** | `evncpc_final_2` | `pm_status_history` |
| **Cấu Trúc Dữ Liệu** | 3 cột riêng (energy_bt, energy_cd, energy_td) | 1 cột chung (energy_kWh) |
| **Phân Loại Giờ** | Từ EVN (đã có sẵn) | Tính từ timestamp |
| **Giá Điện** | Cố định (BT=1833, CD=3398, TD=1190) | Dựa vào khung giờ (Off-peak, Normal, Rush Hour) |
| **Công Thức Delta** | `(current - prev) × 4000` | `current - prev` (không nhân 4000) |
| **Lọc Dữ Liệu** | Loại bỏ `Is_Interpolated = 1` | Không có filter |

## Sử Dụng

### 1. Xem KPI EVN
```bash
# Mở trang KPI
http://localhost:3000/powermeter/kpi

# Chọn location: "EVN (Electricity Company)"
# Click "Refresh"
```

### 2. Test API
```bash
# Cost Summary
curl "http://localhost:3000/powermeter/api/kpi/cost_summary?location=EVN%20(Electricity%20Company)"

# Daily Breakdown
curl "http://localhost:3000/powermeter/api/kpi/daily_breakdown?location=EVN%20(Electricity%20Company)&date=2025-12-29"

# Period Breakdown
curl "http://localhost:3000/powermeter/api/kpi/period_breakdown?location=EVN%20(Electricity%20Company)&from=2025-12-01&to=2025-12-29"

# Hourly Breakdown
curl "http://localhost:3000/powermeter/api/kpi/hourly_breakdown?location=EVN%20(Electricity%20Company)&date=2025-12-29"

# Monthly Daily Breakdown
curl "http://localhost:3000/powermeter/api/kpi/monthly_daily_breakdown?location=EVN%20(Electricity%20Company)&yearMonth=2025-12"
```

## Ví Dụ Dữ Liệu Trả Về

### Cost Summary
```json
{
  "today": 1250000,
  "total": 35000000
}
```

### Daily Breakdown
```json
{
  "breakdown": [
    {
      "timeFrame": "Off-peak",
      "hours": 10.5,
      "mwh": 125.45,
      "percent": 35.2,
      "cost": 1250000
    },
    {
      "timeFrame": "Normal",
      "hours": 8.0,
      "mwh": 98.32,
      "percent": 28.1,
      "cost": 2100000
    },
    {
      "timeFrame": "Rush Hour",
      "hours": 5.5,
      "mwh": 132.18,
      "percent": 36.7,
      "cost": 980000
    }
  ]
}
```

### Hourly Breakdown
```json
{
  "current": [
    { "hour": 0, "timeFrame": "Off-peak", "cost": 45000 },
    { "hour": 1, "timeFrame": "Off-peak", "cost": 42000 },
    ...
  ],
  "compare": [
    { "hour": 0, "timeFrame": "Off-peak", "cost": 48000 },
    { "hour": 1, "timeFrame": "Off-peak", "cost": 44000 },
    ...
  ]
}
```

## Debug & Troubleshooting

### 1. Không Có Dữ Liệu
**Kiểm tra:**
```sql
-- Verify EVN data exists
SELECT COUNT(*) FROM evncpc_final_2 
WHERE Is_Interpolated = 0 
  AND CAST(timestamp AS DATE) = '2025-12-29';

-- Check energy deltas are positive
SELECT TOP 10
    timestamp,
    energy_bt - LAG(energy_bt) OVER (ORDER BY timestamp) AS delta_bt,
    energy_cd - LAG(energy_cd) OVER (ORDER BY timestamp) AS delta_cd,
    energy_td - LAG(energy_td) OVER (ORDER BY timestamp) AS delta_td
FROM evncpc_final_2
WHERE CAST(timestamp AS DATE) = '2025-12-29'
ORDER BY timestamp;
```

### 2. Chi Phí Không Đúng
**Kiểm tra công thức:**
```sql
-- Manual calculation
SELECT 
    SUM((energy_bt - LAG(energy_bt) OVER (ORDER BY timestamp)) * 4000 * 1833) AS cost_bt,
    SUM((energy_cd - LAG(energy_cd) OVER (ORDER BY timestamp)) * 4000 * 3398) AS cost_cd,
    SUM((energy_td - LAG(energy_td) OVER (ORDER BY timestamp)) * 4000 * 1190) AS cost_td
FROM evncpc_final_2
WHERE CAST(timestamp AS DATE) = '2025-12-29'
  AND Is_Interpolated = 0;
```

### 3. Frontend Không Nhận Dữ Liệu
**Check browser console:**
```javascript
// Network tab → API response
// Console → JavaScript errors
```

**Check server logs:**
```
[KPI] daily_breakdown { location: 'EVN (Electricity Company)', targetDate: '2025-12-29', rows: 3 }
```

## Lưu Ý Quan Trọng

### 1. Hệ Số Nhân 4000
- EVN data sử dụng hệ số nhân **4000** khi tính delta
- IoT sensors **KHÔNG** dùng hệ số này
- Đảm bảo công thức đúng trong từng model

### 2. Giá Điện EVN
- Giá cố định từ EVN, không thay đổi theo thời gian thực
- Khác với IoT sensors (tính theo khung giờ trong ngày)

### 3. Dữ Liệu Interpolated
- EVN model lọc bỏ `Is_Interpolated = 1`
- Chỉ dùng dữ liệu thực tế từ EVN

### 4. Phân Loại Khung Giờ
**EVN:** Sử dụng 3 cột riêng biệt (energy_bt, energy_cd, energy_td)
- Off-peak (BT): Giờ thấp điểm
- Normal (CD): Giờ bình thường  
- Rush Hour (TD): Giờ cao điểm

**IoT Sensors:** Tính toán dựa vào timestamp
- 22:00-04:00: Off-peak
- 09:30-11:30 và 17:00-20:00: Rush Hour (T2-T7)
- Còn lại: Normal

## Kiểm Tra Hoạt Động

### ✅ Checklist
- [ ] EVN location xuất hiện trong dropdown
- [ ] Chọn EVN → API call thành công
- [ ] Cost summary hiển thị đúng
- [ ] Daily breakdown hiển thị 3 khung giờ (Off-peak, Normal, Rush Hour)
- [ ] Period breakdown chart render đúng
- [ ] Hourly breakdown có so sánh với ngày trước
- [ ] Monthly daily breakdown hiển thị cả tháng
- [ ] Chuyển từ EVN sang IoT location vẫn hoạt động bình thường

## Files Liên Quan

### Đã Tạo:
- ✅ `models/evn_kpi.model.js` - EVN KPI model mới

### Đã Sửa:
- ✅ `routes/powermeter/index.route.js` - Thêm routing logic cho EVN

### Giữ Nguyên:
- ✅ `public/js/kpi_cost.js` - Frontend không cần thay đổi
- ✅ `models/pm_kpi.model.js` - IoT model vẫn hoạt động

### Tham Khảo:
- ✅ `sql/kpi_cost.sql` - Công thức tính toán gốc từ EVN
- ✅ `sql/evn.sql` - Database schema và ETL

## Performance Tips

### 1. Index Optimization
```sql
-- Ensure these indexes exist for EVN table
CREATE CLUSTERED INDEX [CIX_evncpc_final_2_timestamp] 
ON evncpc_final_2(timestamp);

CREATE NONCLUSTERED INDEX [IX_evncpc_final_2_date_interpolated]
ON evncpc_final_2(timestamp, Is_Interpolated)
INCLUDE (energy_bt, energy_cd, energy_td);
```

### 2. Cache Strategy
- Kết quả KPI có thể cache trong 5-10 phút
- Sử dụng Redis hoặc in-memory cache nếu cần

### 3. Query Optimization
- LAG() window function đã được tối ưu
- WHERE filter `Is_Interpolated = 0` giảm data scan
- GROUP BY aggregation trước khi tính percent

## Next Steps

1. **Thêm Export Excel/PDF** cho báo cáo KPI EVN
2. **Alert System** khi chi phí vượt ngưỡng
3. **So Sánh EVN vs IoT Sensors** trên cùng 1 chart
4. **Forecast** chi phí điện tương lai dựa trên trend
5. **Mobile Responsive** cho KPI dashboard

---

**Hoàn thành:** EVN KPI & Cost đã tích hợp với công thức tính toán chính xác từ file kpi_cost.sql! 🎉
