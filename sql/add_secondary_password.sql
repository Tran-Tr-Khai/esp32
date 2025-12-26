IF NOT EXISTS (
    SELECT * FROM sys.columns 
    WHERE object_id = OBJECT_ID(N'account') 
    AND name = 'secondary_password'
)
BEGIN
    ALTER TABLE account
    ADD secondary_password NVARCHAR(255) NULL;
    
    PRINT 'secondary_password column added successfully';
END
ELSE
BEGIN
    PRINT 'secondary_password column already exists';
END
GO