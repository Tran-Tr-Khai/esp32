-- Tạo schemas materials
IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = 'materials')
BEGIN
    EXEC('CREATE SCHEMA materials');
END
GO

-- ============================================================
-- Bảng: materials.teams
-- ============================================================
IF OBJECT_ID('materials.teams', 'U') IS NULL
BEGIN
    CREATE TABLE materials.teams (
        id INT IDENTITY(1,1) PRIMARY KEY,
        code NVARCHAR(50) NOT NULL UNIQUE,
        name NVARCHAR(100) NOT NULL,
        description NVARCHAR(500) NULL
    );
END
GO

-- ============================================================
-- materials.workshops (không có team_id)
-- ============================================================
IF OBJECT_ID('materials.workshops', 'U') IS NULL
BEGIN
    CREATE TABLE materials.workshops (
        id INT IDENTITY(1,1) PRIMARY KEY,
        code NVARCHAR(50) NOT NULL UNIQUE,
        name NVARCHAR(100) NOT NULL,
        description NVARCHAR(500) NULL
    )
END 
GO

-- ============================================================
-- materials.machines 
-- ============================================================
IF OBJECT_ID('materials.machines', 'U') IS NULL
BEGIN
    CREATE TABLE materials.machines (
        id INT IDENTITY(1,1) PRIMARY KEY,
        team_id INT NOT NULL,
        workshop_id INT NOT NULL,
        code NVARCHAR(50) NULL UNIQUE,
        name NVARCHAR(200) NOT NULL,
        model NVARCHAR(150) NULL,
        manufacturer NVARCHAR(150) NULL,
        storage_location NVARCHAR(150) NULL,
        description NVARCHAR(MAX) NULL,
        specifications NVARCHAR(MAX) NULL,
        status NVARCHAR(50) NOT NULL DEFAULT 'Active',
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_materials_machines_team FOREIGN KEY (team_id) REFERENCES materials.teams(id),
        CONSTRAINT fk_materials_machines_workshop FOREIGN KEY (workshop_id) REFERENCES materials.workshops(id)
    );
END
GO

-- ============================================================
-- Bảng: materials.materials (master data, không chứa stock)
-- ============================================================
IF OBJECT_ID('materials.materials', 'U') IS NULL
BEGIN
    CREATE TABLE materials.materials (
        id INT IDENTITY(1,1) PRIMARY KEY,
        code NVARCHAR(50) NULL UNIQUE,
        name NVARCHAR(200) NOT NULL,
        model NVARCHAR(150) NULL,
        supplier NVARCHAR(150) NULL,
        number_of_uses INT NULL,
        unit NVARCHAR(20) NULL,
        minimum_stock INT NOT NULL DEFAULT 2,
        remark NVARCHAR(MAX) NULL, 
        is_active BIT NOT NULL DEFAULT 1,
        current_stock INT NOT NULL DEFAULT 0, -- cache, chỉ cập nhật qua service
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME NOT NULL DEFAULT GETDATE()
    );
END
GO

-- ============================================================
-- Bảng: materials.machine_bom (SHOULD HAVE) (bảng này dùng để xác đinh vật tư cần thiết cho máy, hiện tại chưa có api để gọi bảng này)
-- ============================================================
IF OBJECT_ID('materials.machine_bom', 'U') IS NULL
BEGIN
    CREATE TABLE materials.machine_bom (
        id INT IDENTITY(1,1) PRIMARY KEY,
        machine_id INT NOT NULL,
        material_id INT NOT NULL,
        quantity_required DECIMAL(18,2) NOT NULL DEFAULT 1,
        position_no NVARCHAR(50) NULL,
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT uq_materials_machine_bom UNIQUE (machine_id, material_id),
        CONSTRAINT fk_materials_machine_bom_machine FOREIGN KEY (machine_id) REFERENCES materials.machines(id),
        CONSTRAINT fk_materials_machine_bom_material FOREIGN KEY (material_id) REFERENCES materials.materials(id)
    );
END
GO

-- ============================================================
-- Bảng: materials.machine_items (ACTUALLY HAS)
-- ============================================================
IF OBJECT_ID('materials.machine_items', 'U') IS NULL
BEGIN
    CREATE TABLE materials.machine_items (
        id INT IDENTITY(1,1) PRIMARY KEY,
        machine_id INT NOT NULL,
        material_id INT NOT NULL,
        quantity_installed DECIMAL(18,2) NOT NULL DEFAULT 0,
        status NVARCHAR(50) NOT NULL DEFAULT 'Installed',
        installed_at DATETIME NULL,
        removed_at DATETIME NULL,
        location NVARCHAR(150) NULL,
        remark NVARCHAR(MAX) NULL,
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT uq_materials_machine_items UNIQUE (machine_id, material_id),
        CONSTRAINT fk_materials_machine_items_machine FOREIGN KEY (machine_id) REFERENCES materials.machines(id),
        CONSTRAINT fk_materials_machine_items_material FOREIGN KEY (material_id) REFERENCES materials.materials(id)
    );
END
GO

-- ============================================================
-- Bảng: materials.transaction_reasons
-- ============================================================
IF OBJECT_ID('materials.transaction_reasons', 'U') IS NULL
BEGIN
    CREATE TABLE materials.transaction_reasons (
        id INT IDENTITY(1,1) PRIMARY KEY,
        code NVARCHAR(50) NOT NULL UNIQUE,
        name NVARCHAR(100) NOT NULL,
        description NVARCHAR(255) NULL,
        applicable_types NVARCHAR(100) NOT NULL, -- ví dụ: 'IN,OUT,RETURN,ADJUSTMENT,SCRAP'
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME NOT NULL DEFAULT GETDATE()
    );
END
GO

-- ============================================================
-- Bảng: materials.inventory_transactions (ledger)
-- ============================================================
IF OBJECT_ID('materials.inventory_transactions', 'U') IS NULL
BEGIN
    CREATE TABLE materials.inventory_transactions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        material_id INT NOT NULL,
        transaction_type NVARCHAR(20) NOT NULL, -- IN, OUT, RETURN, ADJUSTMENT, SCRAP
        quantity DECIMAL(18,2) NOT NULL, -- có thể âm để ghi log rõ ràng
        unit_price DECIMAL(18,2) NULL,
        machine_id INT NULL,
        reason_id INT NOT NULL,
        reference_type NVARCHAR(30) NULL,
        reference_id BIGINT NULL,
        notes NVARCHAR(MAX) NULL,
        created_by INT NOT NULL, -- FK tới users.id (bảng users đã có)
        created_at DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT fk_materials_inventory_transactions_material FOREIGN KEY (material_id) REFERENCES materials.materials(id),
        CONSTRAINT fk_materials_inventory_transactions_machine FOREIGN KEY (machine_id) REFERENCES materials.machines(id),
        CONSTRAINT fk_materials_inventory_transactions_reason FOREIGN KEY (reason_id) REFERENCES materials.transaction_reasons(id)
    );
    -- FK tới users.id sẽ được thêm sau khi xác nhận bảng users
    -- ALTER TABLE materials.inventory_transactions ADD CONSTRAINT fk_materials_inventory_transactions_user FOREIGN KEY (created_by) REFERENCES users(id);
    CREATE INDEX ix_materials_inventory_transactions_material ON materials.inventory_transactions(material_id, created_at DESC);
    CREATE INDEX ix_materials_inventory_transactions_machine ON materials.inventory_transactions(machine_id, created_at DESC);
END
GO

-- ============================================================
-- Bảng: materials.audit_logs
-- ============================================================
IF OBJECT_ID('materials.audit_logs', 'U') IS NULL
BEGIN
    CREATE TABLE materials.audit_logs (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id INT NOT NULL, -- FK tới users.id
        action NVARCHAR(50) NOT NULL,
        entity_type NVARCHAR(50) NOT NULL,
        entity_id BIGINT NOT NULL,
        old_values NVARCHAR(MAX) NULL,
        new_values NVARCHAR(MAX) NULL,
        ip_address NVARCHAR(45) NULL,
        created_at DATETIME NOT NULL DEFAULT GETDATE()
    );
END
GO

-- ============================================================
-- Bảng: materials.system_files (thay thế materials_images)
-- ============================================================
IF OBJECT_ID('materials.system_files', 'U') IS NULL
BEGIN
    CREATE TABLE materials.system_files (
        id UNIQUEIDENTIFIER DEFAULT NEWID() PRIMARY KEY,
        entity_type NVARCHAR(50) NOT NULL, -- 'machine', 'material'
        entity_id INT NOT NULL,
        file_name NVARCHAR(300) NOT NULL,
        file_size BIGINT NULL,
        mime_type NVARCHAR(100) NULL,
        bucket_name NVARCHAR(100) NULL,
        object_key NVARCHAR(500) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT GETDATE()
    );
END
GO