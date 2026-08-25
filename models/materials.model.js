import { getConnection, sql } from '../db.js';

const WORKSHOP_SUBTITLES = Object.freeze({
    WS1: 'Beaming & Sizing / Warping - Chuẩn bị và hồ sợi dọc trước khi dệt.',
    WS2: 'Weaving - Đan sợi dọc và sợi ngang để tạo vải mộc.',
    WS3: 'Dyeing & Printing - Nhuộm màu và in hoa văn lên vải.',
    WS4: 'Coating & Finishing - Tráng phủ và hoàn tất tính năng kỹ thuật cho vải.'
});

export async function syncMaterialsSchema() {
    const pool = await getConnection();

    await pool.request().query(`
        IF OBJECT_ID('materials_teams', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_teams (
                id INT IDENTITY(1,1) PRIMARY KEY,
                name NVARCHAR(100) NOT NULL UNIQUE,
                description NVARCHAR(500) NULL,
                icon NVARCHAR(50) NOT NULL DEFAULT 'package',
                created_at DATETIME NOT NULL DEFAULT GETDATE()
            );
        END
        IF OBJECT_ID('materials_workshops', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_workshops (
                id INT IDENTITY(1,1) PRIMARY KEY,
                name NVARCHAR(100) NOT NULL,
                code NVARCHAR(30) NOT NULL UNIQUE,
                description NVARCHAR(500) NULL,
                image_url NVARCHAR(500) NULL,
                created_at DATETIME NOT NULL DEFAULT GETDATE()
            );
        END
        IF OBJECT_ID('materials_machines', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_machines (
                id INT IDENTITY(1,1) PRIMARY KEY,
                team_id INT NOT NULL,
                workshop_id INT NOT NULL,
                name NVARCHAR(200) NOT NULL,
                model NVARCHAR(150) NULL,
                manufacturer NVARCHAR(150) NULL,
                storage_location NVARCHAR(150) NULL,
                description NVARCHAR(MAX) NULL,
                specifications NVARCHAR(MAX) NULL,
                status NVARCHAR(50) NOT NULL DEFAULT 'Active',
                created_at DATETIME NOT NULL DEFAULT GETDATE(),
                CONSTRAINT fk_materials_machines_team FOREIGN KEY (team_id) REFERENCES materials_teams(id),
                CONSTRAINT fk_materials_machines_workshop FOREIGN KEY (workshop_id) REFERENCES materials_workshops(id)
            );
            CREATE INDEX ix_materials_machines_team_workshop ON materials_machines(team_id, workshop_id);
        END
        IF NOT EXISTS (
            SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('materials_machines') AND name = 'storage_location'
        )
        BEGIN
            ALTER TABLE materials_machines
            ADD storage_location NVARCHAR(150) NULL;
        END
        IF OBJECT_ID('materials_items', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_items (
                id INT IDENTITY(1,1) PRIMARY KEY,
                name NVARCHAR(200) NOT NULL,
                model NVARCHAR(150) NULL,
                supplier NVARCHAR(150) NULL,
                number_of_uses INT NULL,
                inventory INT NOT NULL DEFAULT 0,
                minimum_stock INT NOT NULL DEFAULT 2,
                is_active BIT NOT NULL DEFAULT 1,
                remark NVARCHAR(500) NULL,
                storage_location NVARCHAR(150) NULL,
                created_at DATETIME NOT NULL DEFAULT GETDATE(),
                updated_at DATETIME NOT NULL DEFAULT GETDATE()
            );
        END
        IF NOT EXISTS (
            SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('materials_items') AND name = 'minimum_stock'
        )
        BEGIN
            ALTER TABLE materials_items
            ADD minimum_stock INT NOT NULL CONSTRAINT df_materials_items_min_stock DEFAULT 2;
        END
        IF NOT EXISTS (
            SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('materials_items') AND name = 'updated_at'
        )
        BEGIN
            ALTER TABLE materials_items
            ADD updated_at DATETIME NOT NULL CONSTRAINT df_materials_items_updated_at DEFAULT GETDATE();
        END
        IF NOT EXISTS (
            SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('materials_items') AND name = 'is_active'
        )
        BEGIN
            ALTER TABLE materials_items
            ADD is_active BIT NOT NULL CONSTRAINT df_materials_items_is_active DEFAULT 1;
        END
        IF OBJECT_ID('materials_machine_items', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_machine_items (
                machine_id INT NOT NULL,
                material_id INT NOT NULL,
                quantity_required INT NOT NULL DEFAULT 1,
                PRIMARY KEY (machine_id, material_id),
                CONSTRAINT fk_materials_machine_items_machine FOREIGN KEY (machine_id) REFERENCES materials_machines(id),
                CONSTRAINT fk_materials_machine_items_item FOREIGN KEY (material_id) REFERENCES materials_items(id)
            );
        END
        IF OBJECT_ID('materials_inventory_transactions', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_inventory_transactions (
                id BIGINT IDENTITY(1,1) PRIMARY KEY,
                material_id INT NOT NULL,
                transaction_type NVARCHAR(20) NOT NULL,
                quantity INT NOT NULL,
                supplier NVARCHAR(200) NULL,
                source NVARCHAR(200) NULL,
                machine_id INT NULL,
                reference_type NVARCHAR(30) NULL,
                reference_id INT NULL,
                reason NVARCHAR(500) NULL,
                created_by NVARCHAR(100) NULL,
                created_at DATETIME NOT NULL DEFAULT GETDATE(),
                CONSTRAINT fk_materials_inventory_transactions_item FOREIGN KEY (material_id) REFERENCES materials_items(id),
                CONSTRAINT chk_materials_inventory_txn_type CHECK (transaction_type IN ('IMPORT', 'USAGE', 'ADJUST', 'RETURN', 'WRITE_OFF'))
            );
            CREATE INDEX ix_materials_inventory_transactions_material ON materials_inventory_transactions(material_id, created_at DESC);
            CREATE INDEX ix_materials_inventory_transactions_machine ON materials_inventory_transactions(machine_id, created_at DESC);
        END
        IF NOT EXISTS (
            SELECT 1 FROM sys.columns
            WHERE object_id = OBJECT_ID('materials_machine_items') AND name = 'quantity_used'
        )
        BEGIN
            ALTER TABLE materials_machine_items
            ADD quantity_used INT NOT NULL CONSTRAINT df_materials_machine_items_used DEFAULT 0;
        END
        IF OBJECT_ID('materials_images', 'U') IS NULL
        BEGIN
            CREATE TABLE materials_images (
                id INT IDENTITY(1,1) PRIMARY KEY,
                entity_type NVARCHAR(20) NOT NULL,
                entity_id INT NOT NULL,
                file_name NVARCHAR(300) NOT NULL,
                file_url NVARCHAR(500) NOT NULL,
                object_key NVARCHAR(500) NOT NULL,
                created_at DATETIME NOT NULL DEFAULT GETDATE(),
                CONSTRAINT chk_materials_images_entity CHECK (entity_type IN ('machine', 'material'))
            );
            CREATE INDEX ix_materials_images_entity ON materials_images(entity_type, entity_id);
        END
    `);

    const teamCount = await pool.request().query('SELECT COUNT(*) AS count FROM materials_teams');
    if (teamCount.recordset[0].count === 0) {
        await pool.request().query(`
            INSERT INTO materials_teams (name, description, icon) VALUES
                (N'Machine', N'Production machine spare parts and consumables', 'settings'),
                (N'Mechanical', N'Drive, bearing, seal and mechanical service items', 'tool'),
                (N'Water', N'Water treatment, pumping and utility equipment', 'droplet'),
                (N'Electrical', N'Power distribution and electrical maintenance items', 'zap'),
                (N'Automation', N'PLC, sensor and control system materials', 'cpu')
        `);
    }

    const workshopCount = await pool
        .request()
        .query('SELECT COUNT(*) AS count FROM materials_workshops');
    if (workshopCount.recordset[0].count === 0) {
        await pool.request().query(`
            INSERT INTO materials_workshops (name, code) VALUES
                (N'Workshop 1', N'WS1'),
                (N'Workshop 2', N'WS2'),
                (N'Workshop 3', N'WS3'),
                (N'Workshop 4', N'WS4')
        `);
    }

    const machineCount = await pool
        .request()
        .query('SELECT COUNT(*) AS count FROM materials_machines');
    if (machineCount.recordset[0].count === 0) {
        await pool.request().query(`
            INSERT INTO materials_machines (team_id, workshop_id, name, model, manufacturer, storage_location, description, specifications)
            SELECT t.id, w.id, v.name, v.model, v.manufacturer, v.storage_location, v.description, v.specifications
            FROM (VALUES
                (N'Machine', N'Workshop 2', N'Injection Molding Machine', N'JX-450', N'JINGXIN', N'WS2 Store A-01', N'Primary molding line machine for production parts.', N'450 ton clamp force; hydraulic drive; 380 V'),
                (N'Mechanical', N'Workshop 1', N'Air Compressor', N'GA 37+', N'Atlas Copco', N'WS1 Store B-03', N'Central compressed-air supply for production equipment.', N'37 kW; 7.5 bar; oil-injected screw'),
                (N'Water', N'Workshop 4', N'Cooling Water Pump', N'CDL 32-30', N'Grundfos', N'WS4 Store C-02', N'Circulation pump for the cooling-water loop.', N'11 kW; stainless steel; 32 m3/h'),
                (N'Electrical', N'Workshop 3', N'Main Distribution Panel', N'MDP-400', N'Schneider Electric', N'WS3 Electrical Rack', N'Low-voltage distribution panel for the finishing area.', N'400 A; 400 V; Form 2B'),
                (N'Automation', N'Workshop 2', N'PLC Control Cabinet', N'S7-1500', N'Siemens', N'WS2 Automation Cabinet', N'PLC cabinet controlling the main production line.', N'CPU 1516-3; Profinet; 24 VDC')
            ) AS v(team_name, workshop_name, name, model, manufacturer, storage_location, description, specifications)
            INNER JOIN materials_teams t ON t.name = v.team_name
            INNER JOIN materials_workshops w ON w.name = v.workshop_name
        `);
    }

    await pool.request().query(`
        UPDATE m
        SET m.storage_location = (
            SELECT TOP 1 i.storage_location
            FROM materials_machine_items mi
            JOIN materials_items i ON i.id = mi.material_id
            WHERE mi.machine_id = m.id AND i.storage_location IS NOT NULL AND i.storage_location <> ''
        )
        FROM materials_machines m
        WHERE m.storage_location IS NULL
    `);

    const itemCount = await pool.request().query('SELECT COUNT(*) AS count FROM materials_items');
    if (itemCount.recordset[0].count === 0) {
        await pool.request().query(`
            INSERT INTO materials_items (name, model, supplier, number_of_uses, inventory, remark) VALUES
                (N'Hydraulic oil filter', N'OF-450', N'Parker', 2, 8, N'Change during scheduled service'),
                (N'V-belt set', N'SPA-1250', N'Optibelt', 1, 12, N'Keep one emergency set near compressor'),
                (N'Mechanical seal', N'CR32-SEAL', N'John Crane', 1, 4, N'For cooling water pump maintenance'),
                (N'MCCB 400 A', N'NSX400N', N'Schneider Electric', 1, 2, N'Verify trip settings before installation'),
                (N'Proximity sensor', N'PRT18-8DO', N'Autonics', 1, 15, N'PNP normally open')
        `);
        await pool.request().query(`
            INSERT INTO materials_machine_items (machine_id, material_id, quantity_used)
            SELECT m.id, i.id, 1
            FROM materials_machines m
            CROSS JOIN materials_items i
            WHERE (m.name = N'Injection Molding Machine' AND i.name = N'Hydraulic oil filter')
               OR (m.name = N'Air Compressor' AND i.name = N'V-belt set')
               OR (m.name = N'Cooling Water Pump' AND i.name = N'Mechanical seal')
               OR (m.name = N'Main Distribution Panel' AND i.name = N'MCCB 400 A')
               OR (m.name = N'PLC Control Cabinet' AND i.name = N'Proximity sensor')
        `);
    }

    await pool.request().query(`
        UPDATE materials_machine_items
        SET quantity_used = 1
        WHERE quantity_used = 0
    `);

    await pool.request().query(`
        INSERT INTO materials_inventory_transactions
            (material_id, transaction_type, quantity, source, reason, created_by)
        SELECT
            i.id,
            'IMPORT',
            i.inventory,
            'Opening balance',
            'Inventory ledger baseline created during migration',
            'System migration'
        FROM materials_items i
        WHERE i.is_active = 1
          AND i.inventory > 0
          AND NOT EXISTS (
              SELECT 1
              FROM materials_inventory_transactions t
              WHERE t.material_id = i.id
          )
    `);
}

export async function getInventorySummary() {
    const pool = await getConnection();
    const result = await pool.request().query(`
        SELECT
            i.id,
            i.name,
            i.model,
            i.supplier,
            i.inventory,
            i.minimum_stock,
            i.remark,
            i.updated_at,
            img.file_url AS image_url,
            CASE WHEN i.inventory <= i.minimum_stock THEN 1 ELSE 0 END AS is_low_stock,
            (SELECT COUNT(*) FROM materials_inventory_transactions t
             WHERE t.material_id = i.id AND t.created_at >= DATEADD(DAY, -30, GETDATE())) AS movement_count
        FROM materials_items i
        OUTER APPLY (
            SELECT TOP 1 file_url FROM materials_images
            WHERE entity_type = 'material' AND entity_id = i.id
            ORDER BY created_at DESC
        ) img
        WHERE i.is_active = 1
        ORDER BY i.name
    `);

    const rows = result.recordset.map((row) => ({
        ...row,
        lowStock: Number(row.is_low_stock) === 1,
        stock: Number(row.inventory) || 0,
        minimum_stock: Number(row.minimum_stock) || 0
    }));

    const totalItems = rows.length;
    const totalStock = rows.reduce((sum, row) => sum + Number(row.stock || 0), 0);
    const lowStock = rows.filter((row) => row.lowStock).length;
    const recentMovements = rows.reduce((sum, row) => sum + Number(row.movement_count || 0), 0);

    return {
        totalItems,
        totalStock,
        lowStock,
        recentMovements,
        rows
    };
}

export async function getInventoryHistory(materialId) {
    const pool = await getConnection();
    const itemResult = await pool.request().input('materialId', sql.Int, materialId).query(`
            SELECT
                i.name,
                i.inventory,
                i.minimum_stock
            FROM materials_items i
            WHERE i.id = @materialId
        `);

    const item = itemResult.recordset[0];
    if (!item) {
        return { stock: 0, minimumStock: 0, imports: [], usages: [] };
    }

    const imports = await pool.request().input('materialId', sql.Int, materialId).query(`
            SELECT TOP 10
                FORMAT(created_at, 'yyyy-MM-dd') AS date,
                CAST(quantity AS INT) AS quantity,
                source,
                supplier,
                created_by,
                transaction_type
            FROM materials_inventory_transactions
            WHERE material_id = @materialId AND transaction_type IN ('IMPORT', 'RETURN')
            ORDER BY created_at DESC
        `);

    const usages = await pool.request().input('materialId', sql.Int, materialId).query(`
            SELECT TOP 10
                FORMAT(t.created_at, 'yyyy-MM-dd') AS date,
                CAST(ABS(t.quantity) AS INT) AS quantity,
                CASE
                    WHEN m.id IS NOT NULL THEN m.name
                    ELSE 'Adjustment'
                END AS machine,
                t.reason,
                t.created_by
            FROM materials_inventory_transactions t
            LEFT JOIN materials_machines m ON m.id = t.machine_id
            WHERE t.material_id = @materialId AND t.transaction_type IN ('USAGE', 'WRITE_OFF', 'ADJUST')
            ORDER BY t.created_at DESC
        `);

    return {
        stock: Number(item.inventory) || 0,
        minimumStock: Number(item.minimum_stock) || 0,
        imports: imports.recordset.map((row) => ({
            date: row.date,
            quantity: Number(row.quantity) || 0,
            source: row.supplier || row.source || row.transaction_type || 'Manual',
            createdBy: row.created_by || 'System'
        })),
        usages: usages.recordset.map((row) => ({
            date: row.date,
            quantity: Number(row.quantity) || 0,
            machine: row.machine || 'Adjustment',
            reason: row.reason || '-',
            createdBy: row.created_by || 'System'
        }))
    };
}

export async function createInventoryItem(data) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const created = await request()
            .input('name', sql.NVarChar(200), data.name)
            .input('model', sql.NVarChar(150), data.model || null)
            .input('supplier', sql.NVarChar(150), data.supplier || null)
            .input('minimumStock', sql.Int, data.minimumStock)
            .input('remark', sql.NVarChar(500), data.remark || null).query(`
                INSERT INTO materials_items
                    (name, model, supplier, inventory, minimum_stock, remark)
                OUTPUT INSERTED.*
                VALUES (@name, @model, @supplier, 0, @minimumStock, @remark)
            `);
        const item = created.recordset[0];
        if (data.initialStock > 0) {
            await request()
                .input('materialId', sql.Int, item.id)
                .input('quantity', sql.Int, data.initialStock)
                .input('source', sql.NVarChar(200), data.source || 'Initial stock')
                .input('createdBy', sql.NVarChar(100), data.createdBy || null).query(`
                    UPDATE materials_items
                    SET inventory = inventory + @quantity, updated_at = GETDATE()
                    WHERE id = @materialId;
                    INSERT INTO materials_inventory_transactions
                        (material_id, transaction_type, quantity, source, created_by)
                    VALUES (@materialId, 'IMPORT', @quantity, @source, @createdBy);
                `);
            item.inventory = data.initialStock;
        }
        await transaction.commit();
        return item;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function updateInventoryItem(id, data) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .input('name', sql.NVarChar(200), data.name)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('supplier', sql.NVarChar(150), data.supplier || null)
        .input('minimumStock', sql.Int, data.minimumStock)
        .input('remark', sql.NVarChar(500), data.remark || null).query(`
            UPDATE materials_items
            SET name = @name,
                model = @model,
                supplier = @supplier,
                minimum_stock = @minimumStock,
                remark = @remark,
                updated_at = GETDATE()
            OUTPUT INSERTED.*
            WHERE id = @id
        `);
    return result.recordset[0] || null;
}

export async function recordInventoryMovement(data) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const transactionType = data.transactionType;
        const quantity = Math.abs(data.quantity);
        const delta = ['IMPORT', 'RETURN'].includes(transactionType)
            ? quantity
            : transactionType === 'ADJUST'
              ? data.quantity
              : -quantity;
        const updated = await request()
            .input('materialId', sql.Int, data.materialId)
            .input('delta', sql.Int, delta).query(`
                UPDATE materials_items
                SET inventory = inventory + @delta, updated_at = GETDATE()
                OUTPUT INSERTED.inventory
                WHERE id = @materialId AND inventory + @delta >= 0
            `);
        if (!updated.recordset.length) {
            await transaction.rollback();
            return { updated: false, insufficientStock: true };
        }
        await request()
            .input('materialId', sql.Int, data.materialId)
            .input('transactionType', sql.NVarChar(20), transactionType)
            .input('quantity', sql.Int, delta)
            .input('supplier', sql.NVarChar(200), data.supplier || null)
            .input('source', sql.NVarChar(200), data.source || null)
            .input('machineId', sql.Int, data.machineId || null)
            .input('reason', sql.NVarChar(500), data.reason || null)
            .input('createdBy', sql.NVarChar(100), data.createdBy || null).query(`
                INSERT INTO materials_inventory_transactions
                    (material_id, transaction_type, quantity, supplier, source, machine_id, reason, created_by)
                VALUES (@materialId, @transactionType, @quantity, @supplier, @source, @machineId, @reason, @createdBy)
            `);
        await transaction.commit();
        return { updated: true, inventory: updated.recordset[0].inventory };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function getTeams() {
    const pool = await getConnection();
    const result = await pool.request().query(`
        SELECT t.id, t.name, t.description, t.icon,
               (SELECT COUNT(*) FROM materials_machines m WHERE m.team_id = t.id) AS machine_count
        FROM materials_teams t ORDER BY t.id
    `);
    return result.recordset;
}

export async function getTeam(id) {
    const pool = await getConnection();
    const result = await pool.request().input('id', sql.Int, id).query(`
        SELECT id, name, description, icon FROM materials_teams WHERE id = @id
    `);
    return result.recordset[0] || null;
}

export async function getWorkshopsByTeam(teamId) {
    const pool = await getConnection();
    const result = await pool.request().input('teamId', sql.Int, teamId).query(`
        SELECT w.id, w.name, w.code, w.image_url,
               COUNT(m.id) AS machine_count
        FROM materials_workshops w
        LEFT JOIN materials_machines m ON m.workshop_id = w.id AND m.team_id = @teamId
        GROUP BY w.id, w.name, w.code, w.image_url
        ORDER BY w.id
    `);
    return result.recordset.map((workshop) => ({
        ...workshop,
        description: WORKSHOP_SUBTITLES[workshop.code] || ''
    }));
}

export async function getMachinesByWorkshop(teamId, workshopId) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('teamId', sql.Int, teamId)
        .input('workshopId', sql.Int, workshopId).query(`
            SELECT m.id, m.name, m.model, m.manufacturer, m.storage_location, m.status,
                     m.description, m.specifications,
                   i.file_url AS image_url
            FROM materials_machines m
            OUTER APPLY (
                SELECT TOP 1 file_url FROM materials_images
                WHERE entity_type = 'machine' AND entity_id = m.id
                ORDER BY created_at DESC
            ) i
            WHERE m.team_id = @teamId AND m.workshop_id = @workshopId
            ORDER BY m.name
        `);
    return result.recordset;
}

export async function searchMachineSuggestions({ q = '', teamId = null, workshopId = null, limit = 8 }) {
    const pool = await getConnection();
    const keyword = (q || '').trim();
    const queryLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 8, 1), 30);

    const result = await pool
        .request()
        .input('keyword', sql.NVarChar(200), keyword)
        .input('teamId', sql.Int, Number.isInteger(teamId) && teamId > 0 ? teamId : null)
        .input('workshopId', sql.Int, Number.isInteger(workshopId) && workshopId > 0 ? workshopId : null)
        .input('limit', sql.Int, queryLimit).query(`
            SELECT TOP (@limit)
                m.id,
                m.name,
                m.model,
                m.manufacturer,
                m.status,
                m.storage_location
            FROM materials_machines m
            WHERE (@teamId IS NULL OR m.team_id = @teamId)
              AND (@workshopId IS NULL OR m.workshop_id = @workshopId)
              AND (
                    @keyword = ''
                    OR m.name LIKE '%' + @keyword + '%'
                    OR ISNULL(m.model, '') LIKE '%' + @keyword + '%'
                    OR ISNULL(m.manufacturer, '') LIKE '%' + @keyword + '%'
              )
            ORDER BY
                CASE WHEN m.name LIKE @keyword + '%' THEN 0 ELSE 1 END,
                m.name,
                m.model,
                m.manufacturer
        `);

    return result.recordset.map((row) => ({
        id: Number(row.id),
        name: row.name || '',
        model: row.model || '',
        manufacturer: row.manufacturer || '',
        status: row.status || '',
        storageLocation: row.storage_location || ''
    }));
}

    export async function searchMaterialSuggestions({ q = '', limit = 12 }) {
        const pool = await getConnection();
        const keyword = (q || '').trim();
        const queryLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 12, 1), 30);

        const result = await pool
            .request()
            .input('keyword', sql.NVarChar(200), keyword)
            .input('limit', sql.Int, queryLimit).query(`
                SELECT TOP (@limit)
                    i.id,
                    i.name,
                    i.model,
                    i.supplier,
                    i.inventory,
                    i.number_of_uses,
                    i.minimum_stock,
                    i.remark
                FROM materials_items i
                WHERE i.is_active = 1
                  AND (
                        @keyword = ''
                        OR i.name LIKE '%' + @keyword + '%'
                        OR ISNULL(i.model, '') LIKE '%' + @keyword + '%'
                        OR ISNULL(i.supplier, '') LIKE '%' + @keyword + '%'
                  )
                ORDER BY
                    CASE WHEN i.name LIKE @keyword + '%' THEN 0 ELSE 1 END,
                    i.name,
                    i.model,
                    i.supplier
            `);

        return result.recordset.map((row) => ({
            id: Number(row.id),
            name: row.name || '',
            model: row.model || '',
            supplier: row.supplier || '',
            inventory: Number(row.inventory) || 0,
            numberOfUses: row.number_of_uses == null ? null : Number(row.number_of_uses),
            minimumStock: Number(row.minimum_stock) || 0,
            remark: row.remark || ''
        }));
    }

export async function getMachineDetail(id) {
    const pool = await getConnection();
    const machineResult = await pool.request().input('id', sql.Int, id).query(`
        SELECT m.*, t.name AS team_name, w.name AS workshop_name,
               i.file_url AS image_url
        FROM materials_machines m
        INNER JOIN materials_teams t ON t.id = m.team_id
        INNER JOIN materials_workshops w ON w.id = m.workshop_id
        OUTER APPLY (
            SELECT TOP 1 file_url FROM materials_images
            WHERE entity_type = 'machine' AND entity_id = m.id
            ORDER BY created_at DESC
        ) i
        WHERE m.id = @id
    `);
    const machine = machineResult.recordset[0];
    if (!machine) return null;
    const materialsResult = await pool.request().input('machineId', sql.Int, id).query(`
        SELECT i.*, mi.quantity_required, mi.quantity_used, image.file_url AS image_url
        FROM materials_machine_items mi
        INNER JOIN materials_items i ON i.id = mi.material_id
        OUTER APPLY (
            SELECT TOP 1 file_url FROM materials_images
            WHERE entity_type = 'material' AND entity_id = i.id
            ORDER BY created_at DESC
        ) image
        WHERE mi.machine_id = @machineId ORDER BY i.name
    `);
    return {
        machine,
        materials: materialsResult.recordset.map((material) => ({
            ...material,
            machine_id: id
        }))
    };
}

export async function getImage(id, entityType) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .input('entityType', sql.NVarChar(20), entityType)
        .query(
            `SELECT TOP 1 * FROM materials_images WHERE entity_id = @id AND entity_type = @entityType ORDER BY created_at DESC`
        );
    return result.recordset[0] || null;
}

export async function saveImage(id, entityType, file) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('entityId', sql.Int, id)
        .input('entityType', sql.NVarChar(20), entityType)
        .input('fileName', sql.NVarChar(300), file.fileName)
        .input('fileUrl', sql.NVarChar(500), file.fileUrl)
        .input('objectKey', sql.NVarChar(500), file.objectKey).query(`
            INSERT INTO materials_images (entity_type, entity_id, file_name, file_url, object_key)
            OUTPUT INSERTED.*
            VALUES (@entityType, @entityId, @fileName, @fileUrl, @objectKey)
        `);
    return result.recordset[0];
}

export async function deleteImage(id, entityType) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .input('entityType', sql.NVarChar(20), entityType).query(`
            DELETE FROM materials_images
            OUTPUT DELETED.*
            WHERE entity_id = @id AND entity_type = @entityType
        `);
    return result.recordset;
}

export async function createMachine(data) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('teamId', sql.Int, data.teamId)
        .input('workshopId', sql.Int, data.workshopId)
        .input('name', sql.NVarChar(200), data.name)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('manufacturer', sql.NVarChar(150), data.manufacturer || null)
        .input('storageLocation', sql.NVarChar(150), data.storageLocation || null)
        .input('description', sql.NVarChar(sql.MAX), data.description || null)
        .input('specifications', sql.NVarChar(sql.MAX), data.specifications || null)
        .input('status', sql.NVarChar(50), data.status || 'Active').query(`
            INSERT INTO materials_machines
                (team_id, workshop_id, name, model, manufacturer, storage_location, description, specifications, status)
            OUTPUT INSERTED.*
            VALUES (@teamId, @workshopId, @name, @model, @manufacturer, @storageLocation, @description, @specifications, @status)
        `);
    return result.recordset[0];
}

export async function deleteMachine(id) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const imageResult = await request().input('machineId', sql.Int, id).query(`
            SELECT object_key FROM materials_images
            WHERE entity_type = 'machine' AND entity_id = @machineId
        `);
        await request()
            .input('machineId', sql.Int, id)
            .query('DELETE FROM materials_machine_items WHERE machine_id = @machineId');
        await request().input('machineId', sql.Int, id).query(`
            DELETE FROM materials_images
            WHERE entity_type = 'machine' AND entity_id = @machineId
        `);
        const deleted = await request().input('machineId', sql.Int, id).query(`
            DELETE FROM materials_machines
            OUTPUT DELETED.id
            WHERE id = @machineId
        `);
        await transaction.commit();
        return {
            deleted: deleted.recordset.length > 0,
            objectKeys: imageResult.recordset.map((row) => row.object_key)
        };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function updateMachine(id, data) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .input('name', sql.NVarChar(200), data.name)
        .input('model', sql.NVarChar(150), data.model || null)
        .input('manufacturer', sql.NVarChar(150), data.manufacturer || null)
        .input('storageLocation', sql.NVarChar(150), data.storageLocation || null)
        .input('description', sql.NVarChar(sql.MAX), data.description || null)
        .input('specifications', sql.NVarChar(sql.MAX), data.specifications || null)
        .input('status', sql.NVarChar(50), data.status || 'Active').query(`
            UPDATE materials_machines
            SET name = @name,
                model = @model,
                manufacturer = @manufacturer,
                storage_location = @storageLocation,
                description = @description,
                specifications = @specifications,
                status = @status
            OUTPUT INSERTED.*
            WHERE id = @id
        `);
    return result.recordset[0] || null;
}

export async function createMaterialForMachine(machineId, data) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const quantityUsed = Math.max(0, Number.parseInt(data.quantityUsed, 10) || 0);
        const inventory = Math.max(0, Number.parseInt(data.inventory, 10) || 0);
        if (quantityUsed > inventory) {
            await transaction.rollback();
            throw new Error('Insufficient material inventory.');
        }
        const materialResult = await request()
            .input('name', sql.NVarChar(200), data.name)
            .input('model', sql.NVarChar(150), data.model || null)
            .input('supplier', sql.NVarChar(150), data.supplier || null).query(`
                SELECT TOP 1 * FROM materials_items
                WHERE name = @name
                  AND ISNULL(model, '') = ISNULL(@model, '')
                  AND ISNULL(supplier, '') = ISNULL(@supplier, '')
                ORDER BY id
            `);
        let material = materialResult.recordset[0];
        const isNewMaterial = !material;
        if (!material) {
            const inserted = await request()
                .input('name', sql.NVarChar(200), data.name)
                .input('model', sql.NVarChar(150), data.model || null)
                .input('supplier', sql.NVarChar(150), data.supplier || null)
                .input('numberOfUses', sql.Int, data.numberOfUses || null)
                .input('inventory', sql.Int, inventory - quantityUsed)
                .input('remark', sql.NVarChar(500), data.remark || null).query(`
                    INSERT INTO materials_items
                        (name, model, supplier, number_of_uses, inventory, remark)
                    OUTPUT INSERTED.*
                    VALUES (@name, @model, @supplier, @numberOfUses, @inventory, @remark)
                `);
            material = inserted.recordset[0];
        } else if (quantityUsed > material.inventory) {
            await transaction.rollback();
            throw new Error('Insufficient material inventory.');
        } else if (quantityUsed > 0) {
            const updated = await request()
                .input('materialId', sql.Int, material.id)
                .input('quantityUsed', sql.Int, quantityUsed).query(`
                    UPDATE materials_items
                    SET inventory = inventory - @quantityUsed
                    OUTPUT INSERTED.*
                    WHERE id = @materialId AND inventory >= @quantityUsed
                `);
            if (!updated.recordset.length) {
                await transaction.rollback();
                throw new Error('Insufficient material inventory.');
            }
            material = updated.recordset[0];
        }
        await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, material.id)
            .input('quantityRequired', sql.Int, data.quantityRequired || 1)
            .input('quantityUsed', sql.Int, quantityUsed).query(`
                MERGE materials_machine_items AS target
                USING (SELECT @machineId AS machine_id, @materialId AS material_id) AS source
                ON target.machine_id = source.machine_id AND target.material_id = source.material_id
                WHEN MATCHED THEN UPDATE SET
                    quantity_required = @quantityRequired,
                    quantity_used = quantity_used + @quantityUsed
                WHEN NOT MATCHED THEN INSERT (machine_id, material_id, quantity_required, quantity_used)
                    VALUES (@machineId, @materialId, @quantityRequired, @quantityUsed);
            `);
        if (isNewMaterial && inventory > 0) {
            await request()
                .input('materialId', sql.Int, material.id)
                .input('quantity', sql.Int, inventory)
                .input('supplier', sql.NVarChar(200), material.supplier || null)
                .input('createdBy', sql.NVarChar(100), data.createdBy || null).query(`
                    INSERT INTO materials_inventory_transactions
                        (material_id, transaction_type, quantity, supplier, source, reason, created_by)
                    VALUES (@materialId, 'IMPORT', @quantity, @supplier, 'Materials initial stock', 'Initial stock when material was created', @createdBy)
                `);
        }
        if (quantityUsed > 0) {
            await request()
                .input('materialId', sql.Int, material.id)
                .input('machineId', sql.Int, machineId)
                .input('quantity', sql.Int, -quantityUsed)
                .input('createdBy', sql.NVarChar(100), data.createdBy || null).query(`
                    INSERT INTO materials_inventory_transactions
                        (material_id, transaction_type, quantity, machine_id, source, reason, created_by)
                    VALUES (@materialId, 'USAGE', @quantity, @machineId, 'Materials machine assignment', 'Initial assignment to machine', @createdBy)
                `);
        }
        await transaction.commit();
        return material;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function deleteMaterial(id) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const usage = await request().input('materialId', sql.Int, id).query(`
            SELECT COUNT(*) AS count FROM materials_machine_items WHERE material_id = @materialId
        `);
        if (usage.recordset[0].count > 0) {
            await transaction.rollback();
            return { deleted: false, inUse: true, objectKeys: [] };
        }
        const imageResult = await request().input('materialId', sql.Int, id).query(`
            SELECT object_key FROM materials_images
            WHERE entity_type = 'material' AND entity_id = @materialId
        `);
        const deleted = await request().input('materialId', sql.Int, id).query(`
            UPDATE materials_items
            SET is_active = 0, updated_at = GETDATE()
            OUTPUT INSERTED.id
            WHERE id = @materialId AND is_active = 1
        `);
        await request().input('materialId', sql.Int, id).query(`
            DELETE FROM materials_images
            WHERE entity_type = 'material' AND entity_id = @materialId
        `);
        await transaction.commit();
        return {
            deleted: deleted.recordset.length > 0,
            inUse: false,
            objectKeys: imageResult.recordset.map((row) => row.object_key)
        };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function updateMaterial(id, data) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const existing = await request().input('id', sql.Int, id).query(`
            SELECT inventory FROM materials_items WITH (UPDLOCK, ROWLOCK) WHERE id = @id
        `);
        if (!existing.recordset.length) {
            await transaction.rollback();
            return null;
        }
        const inventory = Math.max(0, Number.parseInt(data.inventory, 10) || 0);
        const adjustment = inventory - existing.recordset[0].inventory;
        const result = await request()
            .input('id', sql.Int, id)
            .input('name', sql.NVarChar(200), data.name)
            .input('model', sql.NVarChar(150), data.model || null)
            .input('supplier', sql.NVarChar(150), data.supplier || null)
            .input('numberOfUses', sql.Int, data.numberOfUses || null)
            .input('inventory', sql.Int, inventory)
            .input('remark', sql.NVarChar(500), data.remark || null).query(`
                UPDATE materials_items
                SET name = @name,
                    model = @model,
                    supplier = @supplier,
                    number_of_uses = @numberOfUses,
                    inventory = @inventory,
                    remark = @remark,
                    updated_at = GETDATE()
                OUTPUT INSERTED.*
                WHERE id = @id
            `);
        if (adjustment !== 0) {
            await request()
                .input('materialId', sql.Int, id)
                .input('quantity', sql.Int, adjustment)
                .input('createdBy', sql.NVarChar(100), data.createdBy || null).query(`
                    INSERT INTO materials_inventory_transactions
                        (material_id, transaction_type, quantity, source, reason, created_by)
                    VALUES (@materialId, 'ADJUST', @quantity, 'Materials edit', 'Stock adjusted from Materials', @createdBy)
                `);
        }
        await transaction.commit();
        return result.recordset[0];
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function removeMaterialFromMachine(machineId, materialId) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const relation = await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, materialId).query(`
                DELETE FROM materials_machine_items
                OUTPUT DELETED.material_id
                WHERE machine_id = @machineId AND material_id = @materialId
            `);
        if (relation.recordset.length === 0) {
            await transaction.rollback();
            return { removed: false, objectKeys: [] };
        }

        const usage = await request().input('materialId', sql.Int, materialId).query(`
            SELECT COUNT(*) AS count FROM materials_machine_items WHERE material_id = @materialId
        `);
        let objectKeys = [];
        if (usage.recordset[0].count === 0) {
            const images = await request().input('materialId', sql.Int, materialId).query(`
                SELECT object_key FROM materials_images
                WHERE entity_type = 'material' AND entity_id = @materialId
            `);
            objectKeys = images.recordset.map((row) => row.object_key);
            await request()
                .input('materialId', sql.Int, materialId)
                .query(
                    "DELETE FROM materials_images WHERE entity_type = 'material' AND entity_id = @materialId"
                );
            await request()
                .input('materialId', sql.Int, materialId)
                .query(
                    'UPDATE materials_items SET is_active = 0, updated_at = GETDATE() WHERE id = @materialId'
                );
        }
        await transaction.commit();
        return { removed: true, objectKeys };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function addMaterialUsage(machineId, materialId, quantity, createdBy = null) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const stockResult = await request()
            .input('materialId', sql.Int, materialId)
            .input('quantity', sql.Int, quantity).query(`
                UPDATE materials_items
                SET inventory = inventory - @quantity
                OUTPUT INSERTED.inventory
                WHERE id = @materialId AND inventory >= @quantity
            `);
        if (!stockResult.recordset.length) {
            await transaction.rollback();
            return { updated: false, insufficientStock: true };
        }

        const relationResult = await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, materialId)
            .input('quantity', sql.Int, quantity).query(`
                UPDATE materials_machine_items
                SET quantity_used = quantity_used + @quantity
                OUTPUT INSERTED.quantity_used, INSERTED.material_id
                WHERE machine_id = @machineId AND material_id = @materialId
            `);
        if (!relationResult.recordset.length) {
            await transaction.rollback();
            return { updated: false, notAssigned: true };
        }

        await request()
            .input('materialId', sql.Int, materialId)
            .input('machineId', sql.Int, machineId)
            .input('quantity', sql.Int, -quantity)
            .input('createdBy', sql.NVarChar(100), createdBy).query(`
                INSERT INTO materials_inventory_transactions
                    (material_id, transaction_type, quantity, machine_id, source, created_by)
                VALUES (@materialId, 'USAGE', @quantity, @machineId, 'Materials machine usage', @createdBy)
            `);

        await transaction.commit();
        return {
            updated: true,
            used: relationResult.recordset[0].quantity_used,
            inventory: stockResult.recordset[0].inventory
        };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}

export async function removeMaterialUsage(machineId, materialId, quantity, createdBy = null) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        const request = () => new sql.Request(transaction);
        const usageResult = await request()
            .input('machineId', sql.Int, machineId)
            .input('materialId', sql.Int, materialId)
            .input('quantity', sql.Int, quantity).query(`
                UPDATE materials_machine_items
                SET quantity_used = quantity_used - @quantity
                OUTPUT INSERTED.quantity_used
                WHERE machine_id = @machineId
                  AND material_id = @materialId
                  AND quantity_used >= @quantity
            `);
        if (!usageResult.recordset.length) {
            await transaction.rollback();
            return { updated: false, insufficientUsage: true };
        }

        const stockResult = await request()
            .input('materialId', sql.Int, materialId)
            .input('quantity', sql.Int, quantity).query(`
                UPDATE materials_items
                SET inventory = inventory + @quantity
                OUTPUT INSERTED.inventory
                WHERE id = @materialId
            `);
        if (!stockResult.recordset.length) {
            await transaction.rollback();
            return { updated: false, notFound: true };
        }

        await request()
            .input('materialId', sql.Int, materialId)
            .input('machineId', sql.Int, machineId)
            .input('quantity', sql.Int, quantity)
            .input('createdBy', sql.NVarChar(100), createdBy).query(`
                INSERT INTO materials_inventory_transactions
                    (material_id, transaction_type, quantity, machine_id, source, created_by)
                VALUES (
                    @materialId,
                    'RETURN',
                    @quantity,
                    @machineId,
                    CONCAT(
                        'Material return - ',
                        COALESCE(
                            (SELECT TOP 1 name FROM materials_machines WHERE id = @machineId),
                            CONCAT('Machine #', CAST(@machineId AS NVARCHAR(20)))
                        )
                    ),
                    @createdBy
                )
            `);

        await transaction.commit();
        return {
            updated: true,
            used: usageResult.recordset[0].quantity_used,
            inventory: stockResult.recordset[0].inventory
        };
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}
