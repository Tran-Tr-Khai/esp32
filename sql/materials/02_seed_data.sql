-- ============================================================
-- Seed dữ liệu cho materials.transaction_reasons
-- ============================================================
INSERT INTO materials.transaction_reasons (code, name, description, applicable_types)
VALUES
    ('RECEIVED', N'Nhận hàng', N'Nhập kho từ mua hàng hoặc sản xuất', 'IN'),
    ('MACHINE_INSTALLATION', N'Lắp đặt máy', N'Sử dụng vật tư để lắp đặt vào máy', 'OUT'),
    ('CONSUMED', N'Tiêu thụ sản xuất', N'Vật tư tiêu hao trong quá trình sản xuất', 'OUT'),
    ('MATERIAL_REMOVAL', N'Tháo dỡ trả kho', N'Tháo vật tư khỏi máy và trả về kho', 'RETURN'),
    ('EXCESS_RETURN', N'Trả hàng thừa', N'Trả lại vật tư không sử dụng hết', 'RETURN'),
    ('PHYSICAL_COUNT', N'Kiểm kê', N'Điều chỉnh theo kiểm kê thực tế', 'ADJUSTMENT'),
    ('DAMAGED', N'Hỏng', N'Vật tư bị hỏng, không sử dụng được', 'SCRAP'),
    ('EXPIRED', N'Hết hạn', N'Vật tư quá hạn sử dụng', 'SCRAP'),
    ('WRONG_ENTRY', N'Nhập sai', N'Điều chỉnh do nhập liệu sai', 'ADJUSTMENT');
GO