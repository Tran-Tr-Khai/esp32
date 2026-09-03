-- ============================================================
-- Seed dữ liệu cố định cho materials.teams
-- ============================================================
INSERT INTO materials.teams (code, name, description, icon)
SELECT seed.code, seed.name, seed.description, seed.icon
FROM (VALUES
    ('MACHINE', N'Machine', N'Production machine spare parts and consumables', 'settings'),
    ('MECHANICAL', N'Mechanical', N'Drive, bearing, seal and mechanical service items', 'tool'),
    ('WATER', N'Water', N'Water treatment, pumping and utility equipment', 'droplet'),
    ('ELECTRICAL', N'Electrical', N'Power distribution and electrical maintenance items', 'zap'),
    ('AUTOMATION', N'Automation', N'PLC, sensor and control system materials', 'cpu')
) AS seed(code, name, description, icon)
WHERE NOT EXISTS (
    SELECT 1 FROM materials.teams existing WHERE existing.code = seed.code
);
GO
UPDATE teams
SET name = seed.name,
    description = seed.description,
    icon = seed.icon
FROM materials.teams teams
JOIN (VALUES
    ('MACHINE', N'Machine', N'Production machine spare parts and consumables', 'settings'),
    ('MECHANICAL', N'Mechanical', N'Drive, bearing, seal and mechanical service items', 'tool'),
    ('WATER', N'Water', N'Water treatment, pumping and utility equipment', 'droplet'),
    ('ELECTRICAL', N'Electrical', N'Power distribution and electrical maintenance items', 'zap'),
    ('AUTOMATION', N'Automation', N'PLC, sensor and control system materials', 'cpu')
) AS seed(code, name, description, icon) ON seed.code = teams.code;
GO

-- ============================================================
-- Seed dữ liệu cố định cho materials.workshops
-- ============================================================
INSERT INTO materials.workshops (code, name, description)
SELECT seed.code, seed.name, seed.description
FROM (VALUES
    ('WS1', N'Workshop 1', N'Beaming & Sizing / Warping - Chuẩn bị và hồ sợi dọc trước khi dệt.'),
    ('WS2', N'Workshop 2', N'Weaving - Đan sợi dọc và sợi ngang để tạo vải mộc.'),
    ('WS3', N'Workshop 3', N'Dyeing & Printing - Nhuộm màu và in hoa văn lên vải.'),
    ('WS4', N'Workshop 4', N'Coating & Finishing - Tráng phủ và hoàn tất tính năng kỹ thuật cho vải.')
) AS seed(code, name, description)
WHERE NOT EXISTS (
    SELECT 1 FROM materials.workshops existing WHERE existing.code = seed.code
);
GO

-- ============================================================
-- Seed dữ liệu cho materials.transaction_reasons
-- ============================================================
INSERT INTO materials.transaction_reasons (code, name, description, applicable_types)
SELECT seed.code, seed.name, seed.description, seed.applicable_types
FROM (VALUES
    ('RECEIVED', N'Nhận hàng', N'Nhập kho từ mua hàng hoặc sản xuất', 'IN'),
    ('MACHINE_INSTALLATION', N'Lắp đặt máy', N'Sử dụng vật tư để lắp đặt vào máy', 'OUT'),
    ('CONSUMED', N'Tiêu thụ sản xuất', N'Vật tư tiêu hao trong quá trình sản xuất', 'OUT'),
    ('MATERIAL_REMOVAL', N'Tháo dỡ trả kho', N'Tháo vật tư khỏi máy và trả về kho', 'RETURN'),
    ('EXCESS_RETURN', N'Trả hàng thừa', N'Trả lại vật tư không sử dụng hết', 'RETURN'),
    ('PHYSICAL_COUNT', N'Kiểm kê', N'Điều chỉnh theo kiểm kê thực tế', 'ADJUSTMENT'),
    ('DAMAGED', N'Hỏng', N'Vật tư bị hỏng, không sử dụng được', 'SCRAP'),
    ('EXPIRED', N'Hết hạn', N'Vật tư quá hạn sử dụng', 'SCRAP'),
    ('WRONG_ENTRY', N'Nhập sai', N'Điều chỉnh do nhập liệu sai', 'ADJUSTMENT')
) AS seed(code, name, description, applicable_types)
WHERE NOT EXISTS (
    SELECT 1 FROM materials.transaction_reasons existing WHERE existing.code = seed.code
);
GO
