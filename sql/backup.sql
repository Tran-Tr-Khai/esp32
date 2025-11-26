SET NOCOUNT ON;

DECLARE @CutoffDate DATETIME = DATEADD(MONTH, -2, GETDATE());
DECLARE @BatchSize INT = 4000;
DECLARE @RowsAffected INT = 1;

-- Biến bảng lưu ID
DECLARE @BatchIDs TABLE (id INT PRIMARY KEY);

PRINT 'Bắt đầu dọn dẹp dữ liệu cũ hơn: ' + CONVERT(VARCHAR, @CutoffDate, 120);

WHILE @RowsAffected > 0
BEGIN
    BEGIN TRANSACTION;

        -- BƯỚC 1: Lấy danh sách ID cần xử lý
        DELETE FROM @BatchIDs;
        
        INSERT INTO @BatchIDs (id)
        SELECT TOP (@BatchSize) id
        FROM dbo.ws2_working_status
        WHERE [timestamp] < @CutoffDate -- Đã sửa thành cột timestamp như bạn báo
        ORDER BY id ASC;

        -- Kiểm tra nếu hết dữ liệu thì dừng
        IF NOT EXISTS (SELECT 1 FROM @BatchIDs)
        BEGIN
            SET @RowsAffected = 0;
            COMMIT TRANSACTION;
            BREAK;
        END

        -- BƯỚC 2: Copy sang Backup (QUAN TRỌNG: Đã sửa phần này)
        
        -- A. Cho phép điền ID thủ công vào bảng backup
        SET IDENTITY_INSERT dbo.ws2_working_status_backup ON;

        -- B. Insert với danh sách cột cụ thể (KHÔNG DÙNG *)
        INSERT INTO dbo.ws2_working_status_backup (id, sensor_id, machine_id, line, status, [timestamp])
        SELECT s.id, s.sensor_id, s.machine_id, s.line, s.status, s.[timestamp]
        FROM dbo.ws2_working_status s
        INNER JOIN @BatchIDs b ON s.id = b.id
        WHERE NOT EXISTS (
            SELECT 1 FROM dbo.ws2_working_status_backup buk
            WHERE buk.id = s.id
        );

        -- C. Tắt chế độ điền ID thủ công (Trả lại trạng thái ban đầu)
        SET IDENTITY_INSERT dbo.ws2_working_status_backup OFF;

        -- BƯỚC 3: Xóa ở bảng chính
        DELETE s
        FROM dbo.ws2_working_status s
        INNER JOIN @BatchIDs b ON s.id = b.id;

        SET @RowsAffected = @@ROWCOUNT;

    COMMIT TRANSACTION;
    
    -- Nghỉ chút cho Server đỡ mệt
    WAITFOR DELAY '00:00:00.050';
END

PRINT 'HOÀN TẤT!';
