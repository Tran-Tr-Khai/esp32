-- Add secondary password column to account table
-- This password will be required for accessing sensitive features like CMS
-- Store it as a bcrypt hashed value for security

-- Check if column exists, if not add it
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