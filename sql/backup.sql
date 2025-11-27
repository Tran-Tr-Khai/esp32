SET NOCOUNT ON;

-- 1. Configuration
DECLARE @CutoffDate DATETIME = DATEADD(MONTH, -2, GETDATE()); -- Archive data older than 2 months
DECLARE @BatchSize INT = 4000;
DECLARE @RowsAffected INT = 1;

-- 2. Variables
DECLARE @SQL NVARCHAR(MAX);
DECLARE @BackupYear INT;
DECLARE @BackupQuarter INT;
DECLARE @TargetTableName NVARCHAR(128);

SELECT @BackupYear = YEAR(@CutoffDate);
SELECT @BackupQuarter = DATEPART(qq, @CutoffDate);

-- Construct Target Table Name (Safe QUOTENAME to avoid dbo.dbo duplication)
SET @TargetTableName = N'[dbo].' + QUOTENAME(N'ws2_working_status_backup_' + 
                                 CONVERT(NVARCHAR, @BackupYear) + 
                                 N'_Q' + CONVERT(NVARCHAR, @BackupQuarter));

PRINT '>>> STARTING ARCHIVE JOB...';
PRINT '>>> Cutoff Date: ' + CONVERT(VARCHAR, @CutoffDate, 120);
PRINT '>>> Target Table: ' + @TargetTableName;

-- =======================================================
-- STEP 1: CREATE TARGET TABLE (IF NOT EXISTS)
-- =======================================================
IF OBJECT_ID(@TargetTableName, 'U') IS NULL
BEGIN
    PRINT '>>> Creating new backup table: ' + @TargetTableName;
    SET @SQL = N'
        CREATE TABLE ' + @TargetTableName + N' (
            id BIGINT NOT NULL,          
            sensor_id NVARCHAR(40),      
            machine_id NVARCHAR(40),     
            line NVARCHAR(100),          
            status NVARCHAR(40),         
            [timestamp] DATETIME,
            
            CONSTRAINT PK_' + CONVERT(NVARCHAR, @BackupYear) + N'_Q' + CONVERT(NVARCHAR, @BackupQuarter) + N'_ID PRIMARY KEY (id)
        );
        
        CREATE INDEX IX_' + CONVERT(NVARCHAR, @BackupYear) + N'_Q' + CONVERT(NVARCHAR, @BackupQuarter) + N'_TS ON ' + @TargetTableName + N' ([timestamp]);
    ';
    EXEC sp_executesql @SQL;
END

-- =======================================================
-- STEP 2: CREATE TEMP TABLE (USING BIGINT FOR ID)
-- =======================================================
IF OBJECT_ID('tempdb..#TempBatchIDs') IS NOT NULL DROP TABLE #TempBatchIDs;
CREATE TABLE #TempBatchIDs (id BIGINT PRIMARY KEY);

-- =======================================================
-- STEP 3: BATCH PROCESSING LOOP
-- =======================================================
WHILE @RowsAffected > 0
BEGIN
    BEGIN TRY
        BEGIN TRANSACTION;

            TRUNCATE TABLE #TempBatchIDs;
            
            -- Select IDs older than CutoffDate
            INSERT INTO #TempBatchIDs (id)
            SELECT TOP (@BatchSize) id
            FROM dbo.ws2_working_status WITH (READPAST)
            WHERE [timestamp] < @CutoffDate 
            ORDER BY id ASC;

            -- Stop if no data left
            IF NOT EXISTS (SELECT 1 FROM #TempBatchIDs)
            BEGIN
                SET @RowsAffected = 0;
                COMMIT TRANSACTION;
                BREAK;
            END

            -- Copy to Backup Table
            SET @SQL = N'
                INSERT INTO ' + @TargetTableName + N' (id, sensor_id, machine_id, line, status, [timestamp])
                SELECT s.id, s.sensor_id, s.machine_id, s.line, s.status, s.[timestamp]
                FROM dbo.ws2_working_status s
                INNER JOIN #TempBatchIDs b ON s.id = b.id
                WHERE NOT EXISTS (
                    SELECT 1 FROM ' + @TargetTableName + N' buk WHERE buk.id = s.id
                );
            ';
            EXEC sp_executesql @SQL;

            -- Delete from Source Table
            DELETE s
            FROM dbo.ws2_working_status s
            INNER JOIN #TempBatchIDs b ON s.id = b.id;

            SET @RowsAffected = @@ROWCOUNT;

        COMMIT TRANSACTION;
        
        -- Sleep 50ms to reduce I/O load
        WAITFOR DELAY '00:00:00.050';

    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        PRINT '>>> ERROR OCCURRED: ' + ERROR_MESSAGE();
        SET @RowsAffected = 0; 
        BREAK;
    END CATCH
END

-- Cleanup
IF OBJECT_ID('tempdb..#TempBatchIDs') IS NOT NULL DROP TABLE #TempBatchIDs;
PRINT '>>> JOB COMPLETED SUCCESSFULLY!';