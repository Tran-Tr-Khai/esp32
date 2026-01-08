use powermeter; 
-- 1. DỌN DẸP (Clean up)
IF OBJECT_ID('fm_status_realtime_test', 'U') IS NOT NULL DROP TABLE fm_status_realtime_test;
IF OBJECT_ID('fm_status_history_test', 'U') IS NOT NULL DROP TABLE fm_status_history_test;
IF OBJECT_ID('fm_config', 'U') IS NOT NULL DROP TABLE fm_config;

-- 2. TẠO BẢNG CONFIG
IF OBJECT_ID('fm_config', 'U') IS NULL
BEGIN
    CREATE TABLE fm_config (
        fm_id NVARCHAR(50) NOT NULL PRIMARY KEY,
        fm_location NVARCHAR(100) NOT NULL
    );
END

-- 3. TẠO BẢNG REALTIME
CREATE TABLE fm_status_realtime_test (
    id BIGINT IDENTITY(1,1) PRIMARY KEY,
    fm_id NVARCHAR(50) NOT NULL,
    flow FLOAT,
    total FLOAT,
    timestamp DATETIME NOT NULL,
    created_at DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (fm_id) REFERENCES fm_config(fm_id) ON DELETE CASCADE
);

CREATE NONCLUSTERED INDEX [IX_FmRealtime_Composite] 
ON fm_status_realtime_test(fm_id, timestamp DESC);

-- 4. TẠO BẢNG HISTORY
CREATE TABLE fm_status_history_test (
    id BIGINT IDENTITY(1,1) PRIMARY KEY,
    fm_id NVARCHAR(50) NOT NULL,
    flow FLOAT,
    total FLOAT,
    timestamp DATETIME NOT NULL,
    created_at DATETIME DEFAULT GETDATE(),
    FOREIGN KEY (fm_id) REFERENCES fm_config(fm_id) ON DELETE CASCADE
);

CREATE NONCLUSTERED INDEX [IX_FmHistory_Composite] 
ON fm_status_history_test(fm_id, timestamp DESC);

-- CHÈN DỮ LIỆU MẪU CHO CONFIG (Dựa trên clone_flow.py)
INSERT INTO fm_config (fm_id, fm_location) VALUES 
('WT0001', 'Total'),
('WT0002', 'Workshop 2'),
('WT0003', 'Workshop 3'),
('WT0004', 'Boiler'),
('WT0005', 'General'),
('ST0000', 'Total'),
('ST0001', 'Workshop 1'),
('ST0002', 'Workshop 2'),
('HR0000', 'Total'),
('HR0001', 'Workshop 3'), 
('HR0002', 'Workshop 4');


select * from fm_status_history_test;


Tương tự như powermeter.js tôi muốn chỉnh sửa file water.js để gửi data trực tiếp từ thiết bị iot. và điền trực tiếp vào bảng đã được thiết kế sẵn. Khác biệt là water chỉ có 2 thông số là flow và totalizer