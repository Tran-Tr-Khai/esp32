CREATE OR ALTER PROCEDURE sp_GetWorkshop2RunningPerformance
    @FromDate DATE,
    @ToDate DATE,
    @ExcludeDates NVARCHAR(MAX) = NULL, -- Chuỗi ngày loại trừ, ví dụ: '2025-10-01,2025-10-02'
    @MachineLimit INT = 174             -- Số lượng máy IoT (Mặc định 174)
AS
BEGIN
    SET NOCOUNT ON;
    SET ARITHABORT ON;
    SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; -- Đọc nhanh, không lock bảng

    -- 1. Xử lý ngày kết thúc (quét đến đầu ngày hôm sau để lấy hết dữ liệu ngày cuối)
    DECLARE @ScanLimit DATETIME = DATEADD(DAY, 1, CAST(@ToDate AS DATETIME));

    -- 2. Xử lý danh sách ngày loại trừ (Tách chuỗi thành bảng)
    DECLARE @ExcludedTable TABLE (ExcludeDate DATE);
    IF @ExcludeDates IS NOT NULL AND LEN(@ExcludeDates) > 0
    BEGIN
        INSERT INTO @ExcludedTable (ExcludeDate)
        SELECT CAST(value AS DATE) FROM STRING_SPLIT(@ExcludeDates, ',');
    END

    -- 3. Bắt đầu tính toán (CTE Logic)
    ;WITH StatusWithLead AS (
        SELECT 
            machine_id,
            timestamp,
            status,
            LEAD(timestamp) OVER (PARTITION BY machine_id ORDER BY timestamp) AS next_timestamp
        FROM ws2_working_status WITH (NOLOCK)
        WHERE timestamp >= @FromDate 
          AND timestamp < @ScanLimit
    ),
    StatusExpanded AS (
        SELECT
            machine_id,
            status,
            CAST(timestamp AS DATE) AS [date],
            timestamp AS start_time,
            CASE 
                -- Nếu khoảng cách < 60p -> Lấy mốc tiếp theo
                WHEN next_timestamp IS NOT NULL AND DATEDIFF(MINUTE, timestamp, next_timestamp) <= 60
                    THEN next_timestamp
                -- Nếu là bản ghi cuối cùng của ngày hôm nay -> Lấy giờ hiện tại
                WHEN next_timestamp IS NULL AND CAST(timestamp AS DATE) = CAST(GETDATE() AS DATE)
                    THEN GETDATE()
                -- Nếu vắt qua ngày -> Cắt tại 00:00:00 ngày hôm sau
                ELSE DATEADD(DAY, 1, CAST(timestamp AS DATE))
            END AS end_time
        FROM StatusWithLead
    ),
    FilteredStatus AS (
        SELECT
            machine_id,
            status,
            [date],
            DATEDIFF(SECOND, start_time, end_time) AS duration_seconds
        FROM StatusExpanded
        WHERE DATEDIFF(MINUTE, start_time, end_time) <= 60 -- Lọc nhiễu (gaps > 60p coi như mất kết nối)
    ),
    MachineDailyActivity AS (
        SELECT
            [date],
            machine_id,
            SUM(CASE WHEN status = 'running' THEN duration_seconds ELSE 0 END) AS running_seconds,
            SUM(CASE WHEN status = 'changeover' THEN duration_seconds ELSE 0 END) AS changeover_seconds,
            SUM(CASE WHEN status = 'stopped' THEN duration_seconds ELSE 0 END) AS stopped_seconds
        FROM FilteredStatus
        WHERE machine_id <= @MachineLimit -- Chỉ lấy máy trong phạm vi IoT
        GROUP BY [date], machine_id
    ),
    MachineDailyPercentage AS (
        SELECT
            mda.[date],
            mda.machine_id,
            mda.running_seconds,
            mda.changeover_seconds,
            mda.stopped_seconds,
            -- Tính tổng thời gian trôi qua trong ngày (để tính %)
            IIF(
                mda.[date] < CAST(GETDATE() AS DATE),
                86400.0, -- Quá khứ: 24h * 3600
                GREATEST(1.0, CAST(DATEDIFF(SECOND, CAST(mda.[date] AS DATETIME), GETDATE()) AS FLOAT)) -- Hôm nay: Từ 0h đến giờ hiện tại
            ) AS total_elapsed_seconds,
            -- % Running theo chuẩn 24h
            (mda.running_seconds * 100.0) / 86400.0 AS machine_percent_24h
        FROM MachineDailyActivity mda
    ),
    MachineDailyAdjPercentage AS (
        SELECT *, 
            -- % Running Adjusted (So với thời gian thực trôi qua)
            (running_seconds * 100.0) / total_elapsed_seconds AS machine_percent_adjusted
        FROM MachineDailyPercentage
    ),
    DailyCalculated_Workshop AS (
        SELECT
            [date],
            COUNT(DISTINCT machine_id) AS machine_count,
            SUM(running_seconds) / 3600.0 AS running_hours,
            SUM(changeover_seconds) / 3600.0 AS changeover_hours,
            SUM(stopped_seconds) / 3600.0 AS stopped_hours,
            AVG(machine_percent_adjusted) AS workshop_avg_adjusted,
            AVG(machine_percent_24h) AS workshop_avg_24h
        FROM MachineDailyAdjPercentage
        GROUP BY [date]
    ),
    -- Tính toán danh sách máy hiệu suất thấp
    DailyCountComparison AS (
        SELECT
            mdp.[date],
            mdp.machine_id,
            mdp.machine_percent_adjusted,
            mdp.machine_percent_24h,
            dcw.workshop_avg_adjusted
        FROM MachineDailyAdjPercentage mdp
        JOIN DailyCalculated_Workshop dcw ON mdp.[date] = dcw.[date]
    ),
    FinalCounts AS (
        SELECT
            [date],
            -- Logic đếm máy kém hiệu suất (< 60% hoặc < 80%)
            SUM(CASE 
                WHEN [date] = CAST(GETDATE() AS DATE) THEN IIF(machine_percent_adjusted < (workshop_avg_adjusted - 20.0), 1, 0) 
                ELSE IIF(machine_percent_24h < 60.0, 1, 0) 
            END) AS low_performance_count_60,
            
            STRING_AGG(CASE 
                WHEN [date] = CAST(GETDATE() AS DATE) THEN IIF(machine_percent_adjusted < (workshop_avg_adjusted - 20.0), CAST(machine_id AS VARCHAR(10)), NULL) 
                ELSE IIF(machine_percent_24h < 60.0, CAST(machine_id AS VARCHAR(10)), NULL) 
            END, ', ') WITHIN GROUP (ORDER BY machine_id) AS low_performing_list_60,

            SUM(CASE 
                WHEN [date] = CAST(GETDATE() AS DATE) THEN IIF(machine_percent_adjusted < (workshop_avg_adjusted - 10.0), 1, 0) 
                ELSE IIF(machine_percent_24h < 80.0, 1, 0) 
            END) AS low_performance_count_80,

            STRING_AGG(CASE 
                WHEN [date] = CAST(GETDATE() AS DATE) THEN IIF(machine_percent_adjusted < (workshop_avg_adjusted - 10.0), CAST(machine_id AS VARCHAR(10)), NULL) 
                ELSE IIF(machine_percent_24h < 80.0, CAST(machine_id AS VARCHAR(10)), NULL) 
            END, ', ') WITHIN GROUP (ORDER BY machine_id) AS low_performing_list_80
        FROM DailyCountComparison
        GROUP BY [date]
    ),
    -- Lấy dữ liệu lịch sử đã lưu (để tối ưu tốc độ cho ngày cũ)
    StoredSummary AS (
        SELECT
            [date],
            COUNT(DISTINCT machine_id) AS machine_count,
            SUM(running_hours) AS running_hours,
            SUM(changeover_hours) AS changeover_hours,
            SUM(stopped_hours) AS stopped_hours
        FROM ws2_working_date WITH (NOLOCK)
        WHERE [date] >= @FromDate AND [date] <= @ToDate
        GROUP BY [date]
    )

    -- 4. KẾT QUẢ CUỐI CÙNG (Merge Realtime + History)
    SELECT
        COALESCE(c.[date], w.[date]) AS [date],
        ROUND(ISNULL(c.running_hours, w.running_hours), 2) AS running_hours,
        ROUND(ISNULL(c.changeover_hours, w.changeover_hours), 2) AS changeover_hours,
        ROUND(ISNULL(c.stopped_hours, w.stopped_hours), 2) AS stopped_hours,
        CAST(
            CASE
                WHEN c.[date] = CAST(GETDATE() AS DATE) THEN c.workshop_avg_adjusted
                WHEN w.[date] IS NOT NULL THEN (w.running_hours * 100.0 / NULLIF(24 * w.machine_count, 0))
                ELSE c.workshop_avg_24h
            END AS DECIMAL(5,2)
        ) AS percent_running,
        CAST(ISNULL(c.changeover_hours, w.changeover_hours) * 100.0 / NULLIF(24 * ISNULL(c.machine_count, w.machine_count), 0) AS DECIMAL(5,2)) AS percent_changeover,
        CAST(ISNULL(c.stopped_hours, w.stopped_hours) * 100.0 / NULLIF(24 * ISNULL(c.machine_count, w.machine_count), 0) AS DECIMAL(5,2)) AS percent_stopped,
        
        ISNULL(fc.low_performance_count_60, 0) AS low_performance_count_60,
        ISNULL(fc.low_performance_count_80, 0) AS low_performance_count_80,
        ISNULL(fc.low_performing_list_60, '') AS low_performing_list_60,
        ISNULL(fc.low_performing_list_80, '') AS low_performing_list_80

    FROM DailyCalculated_Workshop c
    LEFT JOIN FinalCounts fc ON c.[date] = fc.[date]
    FULL OUTER JOIN StoredSummary w ON c.[date] = w.[date]
    
    -- Loại bỏ ngày trong danh sách Exclude
    WHERE COALESCE(c.[date], w.[date]) NOT IN (SELECT ExcludeDate FROM @ExcludedTable)
    
    ORDER BY [date]
    OPTION (RECOMPILE); -- Để SQL tính lại plan tối ưu theo @FromDate mới mỗi lần chạy
END
GO

======================================================================================

CREATE OR ALTER PROCEDURE sp_GetHoursMachineWorkingByStatus
    @MachineId VARCHAR(50),
    @FromDate DATE,
    @ToDate DATE
AS
BEGIN
    SET NOCOUNT ON;
    SET ARITHABORT ON;
    -- Cho phép đọc dữ liệu đang ghi (giảm lock bảng, tăng tốc độ đọc report)
    SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED; 

    -- CTE tính toán thời gian chạy máy (Logic cũ của bạn)
    ;WITH StatusWithLead AS (
        SELECT *,
            LEAD(timestamp) OVER (PARTITION BY machine_id ORDER BY timestamp) AS next_timestamp
        FROM ws2_working_status
        WHERE machine_id = @MachineId
          -- Lấy dư ra 1-2 ngày để đảm bảo tính đúng trạng thái vắt qua ngày
          AND timestamp >= @FromDate 
          AND timestamp < DATEADD(DAY, 2, @ToDate)
    ),
    StatusExpanded AS (
        SELECT 
            machine_id,
            status,
            CAST(timestamp AS DATE) AS [date],
            timestamp AS start_time,
            CASE 
                WHEN next_timestamp IS NOT NULL AND DATEDIFF(MINUTE, timestamp, next_timestamp) <= 60 
                    THEN next_timestamp
                WHEN next_timestamp IS NULL AND CAST(timestamp AS DATE) = CAST(GETDATE() AS DATE) 
                    THEN GETDATE()
                ELSE DATEADD(DAY, 1, CAST(timestamp AS DATE))
            END AS end_time
        FROM StatusWithLead
    ),
    FilteredStatus AS (
        SELECT *,
            DATEDIFF(SECOND, start_time, end_time) AS duration_seconds
        FROM StatusExpanded
        WHERE DATEDIFF(MINUTE, start_time, end_time) <= 60
    ),

	DailyCalculated AS (
        SELECT 
            [date],
            machine_id,
            SUM(CASE WHEN status = 'running' THEN duration_seconds ELSE 0 END) AS running_seconds,
            SUM(CASE WHEN status = 'changeover' THEN duration_seconds ELSE 0 END) AS changeover_seconds,
            SUM(CASE WHEN status = 'stopped' THEN duration_seconds ELSE 0 END) AS stopped_seconds
        FROM FilteredStatus
        GROUP BY machine_id, [date]
    ),

    MergedData AS (
        SELECT
            COALESCE(d.[date], wd.[date]) AS [date],
            COALESCE(d.machine_id, wd.machine_id) AS machine_id,
            
            -- Lấy giây chạy (Ưu tiên tính toán nóng, nếu ko có thì lấy lịch sử * 3600)
            ISNULL(d.running_seconds, wd.running_hours * 3600) AS running_seconds,
            ISNULL(d.stopped_seconds, wd.stopped_hours * 3600) AS stopped_seconds,
            ISNULL(d.changeover_seconds, wd.changeover_hours * 3600) AS changeover_seconds
        FROM DailyCalculated d
        FULL OUTER JOIN ws2_working_date wd
            ON wd.machine_id = d.machine_id AND wd.[date] = d.[date]
        WHERE 
            COALESCE(d.machine_id, wd.machine_id) = @MachineId
            AND COALESCE(d.[date], wd.[date]) >= @FromDate 
            AND COALESCE(d.[date], wd.[date]) <= @ToDate
    )

    -- 3. TÍNH TOÁN % CUỐI CÙNG (Xử lý logic "Today")
    SELECT 
        -- Tổng hợp lại toàn bộ khoảng thời gian (SUM ALL)
        CAST(SUM(running_seconds) / 3600.0 AS DECIMAL(10,2)) AS total_running_hours,
        CAST(SUM(stopped_seconds) / 3600.0 AS DECIMAL(10,2)) AS total_stopped_hours,
        CAST(SUM(changeover_seconds) / 3600.0 AS DECIMAL(10,2)) AS total_changeover_hours,

        -- Tính % Running: Tổng giây chạy / Tổng thời gian trôi qua thực tế
        CAST(
            (SUM(running_seconds) * 100.0) / 
            NULLIF(SUM(
                CASE 
                    -- Nếu là ngày quá khứ: Lấy 86400 giây (24h)
                    WHEN [date] < CAST(GETDATE() AS DATE) THEN 86400.0
                    -- Nếu là hôm nay: Lấy số giây từ 0h đến giờ hiện tại
                    ELSE DATEDIFF(SECOND, CAST([date] AS DATETIME), GETDATE())
                END
            ), 0) 
        AS DECIMAL(5,2)) AS percent_running

    FROM MergedData;
END; 
GO

=====================================================================================

CREATE OR ALTER PROCEDURE sp_GetTimeLineMachineWorking
    @MachineId VARCHAR(50),
    @TargetDate DATE
AS
BEGIN
    SET NOCOUNT ON;
    SET ARITHABORT ON;
    SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

    -- Xác định mốc thời gian bắt đầu và kết thúc ngày (để tận dụng Index)
    DECLARE @StartOfDay DATETIME = CAST(@TargetDate AS DATETIME);
    DECLARE @EndOfDay DATETIME = DATEADD(SECOND, -1, DATEADD(DAY, 1, @StartOfDay)); -- 23:59:59

    -- 1. Tìm trạng thái cuối cùng của ngày hôm trước
    ;WITH LastStatusBeforeDay AS (
        SELECT TOP 1 machine_id, status, @StartOfDay AS timestamp
        FROM ws2_working_status WITH (NOLOCK)
        WHERE machine_id = @MachineId
          AND timestamp < @StartOfDay
        ORDER BY timestamp DESC
    ),

    -- 2. Tìm trạng thái đầu tiên của ngày hôm sau
    NextStatusAfterDay AS (
        SELECT TOP 1 machine_id, status, @EndOfDay AS timestamp
        FROM ws2_working_status WITH (NOLOCK)
        WHERE machine_id = @MachineId
          AND timestamp > @EndOfDay
        ORDER BY timestamp ASC
    ),

    -- 3. Lấy dữ liệu trong ngày (Dùng Range thay vì CAST để ăn Index)
    StatusesOnDay AS (
        SELECT machine_id, status, timestamp
        FROM ws2_working_status WITH (NOLOCK)
        WHERE machine_id = @MachineId
          AND timestamp >= @StartOfDay 
          AND timestamp <= @EndOfDay
    ),

    -- 4. Gộp dữ liệu
    CombinedWithEdges AS (
        SELECT machine_id, status, timestamp FROM LastStatusBeforeDay
        UNION ALL
        SELECT machine_id, status, timestamp FROM StatusesOnDay
        UNION ALL
        SELECT machine_id, status, timestamp FROM NextStatusAfterDay
    ),

    -- 5. Tính toán khoảng thời gian (LEAD)
    StatusWithLead AS (
        SELECT *,
            LEAD(timestamp) OVER (PARTITION BY machine_id ORDER BY timestamp) AS next_timestamp
        FROM CombinedWithEdges
    ),

    -- 6. Xử lý mất kết nối (Gap > 60 phút)
    StatusWithGapHandling AS (
        SELECT *,
            DATEDIFF(SECOND, timestamp, next_timestamp) AS duration_seconds,
            CASE 
                WHEN DATEDIFF(SECOND, timestamp, next_timestamp) > 3600 THEN 'disconnected'
                ELSE status
            END AS adjusted_status
        FROM StatusWithLead
        WHERE next_timestamp IS NOT NULL -- Loại bỏ dòng cuối cùng (NextStatusAfterDay) vì nó chỉ làm mốc chặn
    ),

    -- 7. Gom nhóm các trạng thái liên tiếp giống nhau
    StatusWithGroup AS (
        SELECT *,
            ROW_NUMBER() OVER (ORDER BY timestamp) 
            - ROW_NUMBER() OVER (PARTITION BY adjusted_status ORDER BY timestamp) AS group_id
        FROM StatusWithGapHandling
    ),

    GroupedBlocks AS (
        SELECT 
            machine_id,
            adjusted_status AS status,
            MIN(timestamp) AS start_time,
            MAX(next_timestamp) AS end_time,
            SUM(duration_seconds) AS duration_seconds
        FROM StatusWithGroup
        GROUP BY machine_id, adjusted_status, group_id
    )

    -- 8. Trả về kết quả cuối cùng (Cắt gọn trong ngày chọn)
    SELECT 
        machine_id,
        status,
        -- Kẹp thời gian nằm gọn trong ngày (Clamp)
        IIF(start_time < @StartOfDay, @StartOfDay, start_time) AS start_time,
        IIF(end_time > @EndOfDay, @EndOfDay, end_time) AS end_time,
        
        -- Tính lại duration sau khi kẹp
        DATEDIFF(SECOND, 
            IIF(start_time < @StartOfDay, @StartOfDay, start_time), 
            IIF(end_time > @EndOfDay, @EndOfDay, end_time)
        ) AS duration_seconds,

        FORMAT(DATEDIFF(SECOND, IIF(start_time < @StartOfDay, @StartOfDay, start_time), IIF(end_time > @EndOfDay, @EndOfDay, end_time)) / 60.0, 'N2') AS duration_minutes,
        FORMAT(DATEDIFF(SECOND, IIF(start_time < @StartOfDay, @StartOfDay, start_time), IIF(end_time > @EndOfDay, @EndOfDay, end_time)) / 3600.0, 'N2') AS duration_hours
    FROM GroupedBlocks
    WHERE end_time > @StartOfDay AND start_time < @EndOfDay -- Chỉ lấy các khối giao với ngày chọn
    ORDER BY start_time
    OPTION (RECOMPILE);
END
GO