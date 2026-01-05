from flask import Blueprint, request, jsonify
from sqlalchemy import text
from database import pm_engine
import json

sheet_bp = Blueprint('sheet_bp', __name__)

@sheet_bp.route('/api/sheet/<sheet_id>', methods=['GET'])
def get_sheet(sheet_id):
    """
    Fetch sheet data from sheets.RawData table.
    Returns SheetName, JsonData, and ConfigData as parsed JSON.
    """
    try:
        with pm_engine.connect() as conn:
            query = text("""
                SELECT SheetName, JsonData, ConfigData 
                FROM sheets.RawData 
                WHERE Id = :sheet_id
            """)
            result = conn.execute(query, {"sheet_id": sheet_id})
            row = result.fetchone()
            
            if not row:
                return jsonify({
                    "status": "error", 
                    "message": "Sheet not found"
                }), 404
            
            # Parse JSON strings to objects
            json_data = json.loads(row.JsonData) if row.JsonData else []
            config_data = json.loads(row.ConfigData) if row.ConfigData else {}
            
            return jsonify({
                "status": "success",
                "data": {
                    "sheetName": row.SheetName,
                    "jsonData": json_data,
                    "configData": config_data
                }
            }), 200
            
    except json.JSONDecodeError as e:
        return jsonify({
            "status": "error", 
            "message": f"Invalid JSON format in database: {str(e)}"
        }), 500
    except Exception as e:
        print(f"Error fetching sheet {sheet_id}:", e)
        return jsonify({
            "status": "error", 
            "message": f"Failed to fetch sheet: {str(e)}"
        }), 500


@sheet_bp.route('/api/sheet/save', methods=['POST'])
def save_sheet():
    try:
        payload = request.get_json()
        if not payload:
            return jsonify({"status": "error", "message": "No data provided"}), 400
        
        sheet_id = payload.get("id") 
        sheet_name = payload.get("sheetName")
        data = payload.get("data")
        column_settings = payload.get("columnSettings")
        
        if not sheet_name:
            return jsonify({"status": "error", "message": "sheetName is required"}), 400
        
        json_data_str = json.dumps(data) if data else "[]"
        config_data_str = json.dumps(column_settings) if column_settings else "{}"
        
        with pm_engine.begin() as conn:
            if sheet_id:
                check_query = text("SELECT Id FROM sheets.RawData WHERE Id = :id")
                if not conn.execute(check_query, {"id": sheet_id}).fetchone():
                     return jsonify({"status": "error", "message": "Sheet ID not found"}), 404

                update_query = text("""
                    UPDATE sheets.RawData 
                    SET SheetName = :sheet_name,
                        JsonData = :json_data,
                        ConfigData = :config_data,
                        UpdatedAt = GETDATE()
                    WHERE Id = :id
                """)
                conn.execute(update_query, {
                    "id": sheet_id,
                    "sheet_name": sheet_name,
                    "json_data": json_data_str,
                    "config_data": config_data_str
                })
                message = "Sheet updated successfully"
                new_id = sheet_id
            else:
                insert_query = text("""
                    INSERT INTO sheets.RawData (SheetName, JsonData, ConfigData)
                    OUTPUT INSERTED.Id
                    VALUES (:sheet_name, :json_data, :config_data)
                """)
                result = conn.execute(insert_query, {
                    "sheet_name": sheet_name,
                    "json_data": json_data_str,
                    "config_data": config_data_str
                })
                new_id = result.fetchone()[0] # Lấy ID vừa sinh ra
                message = "Sheet created successfully"
        
        return jsonify({
            "status": "success", 
            "message": message,
            "id": new_id # Trả về ID để frontend cập nhật lại URL hoặc biến lưu trữ
        }), 200
        
    except Exception as e:
        print("Error saving sheet:", e)
        return jsonify({"status": "error", "message": str(e)}), 500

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

-- Optional: Add an index on SheetName for faster lookups if needed
IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_RawData_SheetName' AND object_id = OBJECT_ID('sheets.RawData'))
BEGIN
    CREATE INDEX IX_RawData_SheetName ON sheets.RawData(SheetName);
END
GO
