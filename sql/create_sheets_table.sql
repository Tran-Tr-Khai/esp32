-- Create schema if not exists
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = 'sheets')
BEGIN
    EXEC('CREATE SCHEMA sheets')
END
GO

-- Create RawData table
IF OBJECT_ID('sheets.RawData', 'U') IS NULL
BEGIN
    CREATE TABLE sheets.RawData (
        Id INT IDENTITY(1,1) PRIMARY KEY,
        SheetName NVARCHAR(255) NOT NULL,
        JsonData NVARCHAR(MAX), -- Stores the sheet data as JSON string
        ConfigData NVARCHAR(MAX), -- Stores column settings/config as JSON string
        CreatedAt DATETIME DEFAULT GETDATE(),
        UpdatedAt DATETIME DEFAULT GETDATE()
    );
END
GO

-- Optional: Add an index on SheetName for faster lookups
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_RawData_SheetName' AND object_id = OBJECT_ID('sheets.RawData'))
BEGIN
    CREATE INDEX IX_RawData_SheetName ON sheets.RawData(SheetName);
END
GO

-- Verify table creation
SELECT 'Schema and table created successfully!' AS Status;
