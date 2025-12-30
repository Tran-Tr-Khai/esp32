WITH ConsumptionData AS (
    SELECT 
        ThoiGian,
        -- 1. Tính kWh từng loại (Mới - Cũ) * 4000
        (CSDN_bt - LAG(CSDN_bt, 1, CSDN_bt) OVER (ORDER BY ThoiGian)) * 4000 AS Kwh_BT,
        (CSDN_cd - LAG(CSDN_cd, 1, CSDN_cd) OVER (ORDER BY ThoiGian)) * 4000 AS Kwh_CD,
        (CSDN_td - LAG(CSDN_td, 1, CSDN_td) OVER (ORDER BY ThoiGian)) * 4000 AS Kwh_TD
    FROM [powermeter].[dbo].[evncpc_final]
),
CostData AS (
    SELECT 
        ThoiGian,
        -- Tổng kWh
        (Kwh_BT + Kwh_CD + Kwh_TD) AS Total_Kwh,
        -- Tổng Tiền
        (Kwh_BT * 1833) + (Kwh_CD * 3398) + (Kwh_TD * 1190) AS Total_Money
    FROM ConsumptionData
    -- Lọc bỏ giá trị âm/lỗi
    WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0
)
SELECT 
    -- KPI HÔM NAY
    FORMAT(SUM(CASE 
        WHEN CAST(ThoiGian AS DATE) = CAST(GETDATE() AS DATE) 
        THEN Total_Money ELSE 0 
    END), 'N0') 
    + ' VND / ' + 
    FORMAT(SUM(CASE 
        WHEN CAST(ThoiGian AS DATE) = CAST(GETDATE() AS DATE) 
        THEN Total_Kwh ELSE 0 
    END) / 1000.0, 'N2') 
    + ' MWh' AS 'Today',

    -- KPI THÁNG NÀY
    FORMAT(SUM(CASE 
        WHEN MONTH(ThoiGian) = MONTH(GETDATE()) AND YEAR(ThoiGian) = YEAR(GETDATE()) 
        THEN Total_Money ELSE 0 
    END), 'N0') 
    + ' VND / ' + 
    FORMAT(SUM(CASE 
        WHEN MONTH(ThoiGian) = MONTH(GETDATE()) AND YEAR(ThoiGian) = YEAR(GETDATE()) 
        THEN Total_Kwh ELSE 0 
    END) / 1000.0, 'N2') 
    + ' MWh' AS 'This Month'
FROM CostData;
