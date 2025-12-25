CREATE TABLE water_daily_logs (
    id BIGINT IDENTITY(1,1) PRIMARY KEY, 
    log_date DATE NOT NULL UNIQUE, -- Ràng buộc: Mỗi ngày chỉ 1 dòng

    -- 1. WATER METER
    water_meter_clean_water_input_m3 FLOAT,
    water_meter_ws2_circulation FLOAT,
    water_meter_dirty_water_output FLOAT,
    water_meter_ws3_meter FLOAT,
    water_meter_boiler_meter FLOAT,
    water_meter_ro_output FLOAT,
    water_meter_cooling_water_meter FLOAT,
    
    -- 2. SLUDGE
    sludge_kg FLOAT,

    -- 3. CIRCULATING SYSTEM
    circulating_system_electric_kwh FLOAT,
    circulating_system_chemical_naoh_kg FLOAT,
    circulating_system_chemical_chat_pha_bot FLOAT, -- Defoamer
    circulating_system_chemical_pac_kg FLOAT,
    circulating_system_chemical_polymer_anion_kg FLOAT,
    circulating_system_chemical_polymer_cation_kg FLOAT,
    circulating_system_chemical_treatment_bubble_naocl_kg FLOAT,
    circulating_system_chemical_caoh2_kg FLOAT,
    circulating_system_flowmeter_input_m3 FLOAT,
    circulating_system_flowmeter_flow_m3_day FLOAT,
    -- Lưu ý: Cột Quality thường là Text hoặc số, nếu là text đổi FLOAT thành TEXT
    circulating_system_quality TEXT, 

    -- 4. DIRTY WATER SYSTEM (Hệ thống nước thải)
    dirty_water_system_electric_kwh FLOAT,
    dirty_water_system_chemical_caoh2_kg FLOAT,
    dirty_water_system_chemical_pac_kg FLOAT,
    dirty_water_system_chemical_polymer_anion_kg FLOAT,
    dirty_water_system_chemical_alum_17percent FLOAT,
    dirty_water_system_chemical_mat_ri_duong FLOAT, -- Molasses
    dirty_water_system_chemical_naoh_98percent FLOAT,
    dirty_water_system_chemical_polymer_cation_kg FLOAT,
    dirty_water_system_chemical_fecl2_kg FLOAT,
    dirty_water_system_chemical_active_carbon_modi_kg FLOAT,
    dirty_water_system_chemical_nutrition_for_microorganisms_kg FLOAT,
    dirty_water_system_chemical_chemical_clorine_70percent_kg FLOAT,
    dirty_water_system_chemical_rice_bran_kg FLOAT,
    dirty_water_system_chemical_h2so4 FLOAT,
    dirty_water_system_flowmeter_input_m3 FLOAT,
    dirty_water_system_flowmeter_output_m3 FLOAT,
    dirty_water_system_quality TEXT,

    -- 5. RO WATER SYSTEM (Hệ thống RO)
    ro_water_system_electric_kwh FLOAT,
    ro_water_system_chemical_naoh_45percent FLOAT,
    ro_water_system_chemical_hcl_32percent FLOAT,
    ro_water_system_chemical_biocide_100percent FLOAT,
    ro_water_system_chemical_alum FLOAT,
    ro_water_system_chemical_antiscale_100percent FLOAT,
    ro_water_system_chemical_sbs_10percent FLOAT,
    ro_water_system_chemical_active_carbon_modi_kg FLOAT,
    ro_water_system_chemical_naocl_10percent FLOAT,
    ro_water_system_chemical_axit_citric_99percent FLOAT,
    ro_water_system_flowmeter_input_m3 FLOAT,
    ro_water_system_flowmeter_output_m3 FLOAT,
    ro_water_system_quality TEXT
);

-- Thêm comment để dễ nhớ
COMMENT ON TABLE water_daily_logs IS 'Nhật ký vận hành hệ thống nước (Lọc từ Google Sheet)';