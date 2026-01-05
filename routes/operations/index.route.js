import express from 'express';
const router = express.Router();
import { authenticate } from '../../middlewares/middleware.js';
import sql from 'mssql';
import { poolPromise2 } from '../../db.js';

// Disable caching for GET HTML views under this router
router.use((req, res, next) => {
    if (req.method === 'GET') {
        const isApiRequest = req.path.startsWith('/api/');
        if (!isApiRequest) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
    next();
});

router.get('/', authenticate, (req, res) => {
    res.redirect('/operations/water');
});

router.get('/water', authenticate, (req, res) => {
    try {
        res.render('operations/water.hbs');
    } catch (e) {
        console.error('Render operations water view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/electric', authenticate, (req, res) => {
    try {
        res.render('operations/electric.hbs');
    } catch (e) {
        console.error('Render operations electric view error', e);
        res.status(500).send('Internal Server Error');
    }
});

router.get('/it', authenticate, (req, res) => {
    try {
        res.render('operations/it.hbs');
    } catch (e) {
        console.error('Render operations it view error', e);
        res.status(500).send('Internal Server Error');
    }
});

// Render the custom sheet editor for data entry
router.get('/sheet-editor', authenticate, (req, res) => {
    try {
        res.render('operations/sheet_editor.hbs');
    } catch (e) {
        console.error('Render sheet editor view error', e);
        res.status(500).send('Internal Server Error');
    }
});

// API: Get latest sheet (most recently updated)
router.get('/api/sheet/latest', authenticate, async (req, res) => {
    try {
        const pool = await poolPromise2;
        const result = await pool.request()
            .query(`
                SELECT TOP 1 Id, SheetName, JsonData, ConfigData
                FROM sheets.RawData
                ORDER BY UpdatedAt DESC, CreatedAt DESC
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ status: 'error', message: 'No sheets found' });
        }

        const row = result.recordset[0];

        let jsonData = [];
        let configData = {};
        try {
            jsonData = row.JsonData ? JSON.parse(row.JsonData) : [];
            configData = row.ConfigData ? JSON.parse(row.ConfigData) : {};
        } catch (parseError) {
            return res.status(500).json({ status: 'error', message: `Invalid JSON format in database: ${parseError.message}` });
        }

        res.json({
            status: 'success',
            data: {
                id: row.Id,
                sheetName: row.SheetName,
                jsonData: jsonData,
                configData: configData
            }
        });
    } catch (error) {
        console.error('Error fetching latest sheet:', error);
        res.status(500).json({ status: 'error', message: `Failed to fetch latest sheet: ${error.message}` });
    }
});

// API: List all sheets (lightweight metadata)
router.get('/api/sheets/list', authenticate, async (req, res) => {
    try {
        const pool = await poolPromise2;
        const result = await pool.request()
            .query(`
                SELECT Id, SheetName
                FROM sheets.RawData
                ORDER BY Id ASC
            `);

        const list = result.recordset.map(r => ({ id: r.Id, name: r.SheetName }));

        res.json({ status: 'success', data: list });
    } catch (error) {
        console.error('Error fetching sheets list:', error);
        res.status(500).json({ status: 'error', message: `Failed to fetch sheets list: ${error.message}` });
    }
});

// API: Get sheet data by ID
router.get('/api/sheet/:sheet_id', authenticate, async (req, res) => {
    try {
        const { sheet_id } = req.params;
        const pool = await poolPromise2
        
        const result = await pool.request()
            .input('sheet_id', sql.Int, sheet_id)
            .query(`
                SELECT SheetName, JsonData, ConfigData 
                FROM sheets.RawData 
                WHERE Id = @sheet_id
            `);
        
        if (result.recordset.length === 0) {
            return res.status(404).json({
                status: 'error',
                message: 'Sheet not found'
            });
        }
        
        const row = result.recordset[0];
        
        // Parse JSON strings to objects
        let jsonData = [];
        let configData = {};
        
        try {
            jsonData = row.JsonData ? JSON.parse(row.JsonData) : [];
            configData = row.ConfigData ? JSON.parse(row.ConfigData) : {};
        } catch (parseError) {
            return res.status(500).json({
                status: 'error',
                message: `Invalid JSON format in database: ${parseError.message}`
            });
        }
        
        res.json({
            status: 'success',
            data: {
                sheetName: row.SheetName,
                jsonData: jsonData,
                configData: configData
            }
        });
    } catch (error) {
        console.error('Error fetching sheet:', error);
        res.status(500).json({
            status: 'error',
            message: `Failed to fetch sheet: ${error.message}`
        });
    }
});

// API: Save sheet (create or update)
router.post('/api/sheet/save', authenticate, async (req, res) => {
    try {
        console.log('Received sheet save request:', req.body);
        const { id, sheetName, data, columnSettings } = req.body;
        
        if (!sheetName || sheetName.trim() === '') {
            return res.status(400).json({
                status: 'error',
                message: 'sheetName is required'
            });
        }
        
        const jsonDataStr = data ? JSON.stringify(data) : '[]';
        const configDataStr = columnSettings ? JSON.stringify(columnSettings) : '{}';
        
        const pool = await poolPromise2
        
        let newId = id;
        let message = '';
        
        if (id) {
            // Update existing sheet
            const checkResult = await pool.request()
                .input('id', sql.Int, id)
                .query('SELECT Id FROM sheets.RawData WHERE Id = @id');
            
            if (checkResult.recordset.length === 0) {
                return res.status(404).json({
                    status: 'error',
                    message: 'Sheet ID not found'
                });
            }
            
            await pool.request()
                .input('id', sql.Int, id)
                .input('sheet_name', sql.NVarChar, sheetName)
                .input('json_data', sql.NVarChar(sql.MAX), jsonDataStr)
                .input('config_data', sql.NVarChar(sql.MAX), configDataStr)
                .query(`
                    UPDATE sheets.RawData 
                    SET SheetName = @sheet_name,
                        JsonData = @json_data,
                        ConfigData = @config_data,
                        UpdatedAt = GETDATE()
                    WHERE Id = @id
                `);
            
            message = 'Sheet updated successfully';
        } else {
            // Create new sheet
            const insertResult = await pool.request()
                .input('sheet_name', sql.NVarChar, sheetName)
                .input('json_data', sql.NVarChar(sql.MAX), jsonDataStr)
                .input('config_data', sql.NVarChar(sql.MAX), configDataStr)
                .query(`
                    INSERT INTO sheets.RawData (SheetName, JsonData, ConfigData)
                    OUTPUT INSERTED.Id
                    VALUES (@sheet_name, @json_data, @config_data)
                `);
            
            newId = insertResult.recordset[0].Id;
            message = 'Sheet created successfully';
        }
        
        res.json({
            status: 'success',
            message: message,
            id: newId
        });
    } catch (error) {
        console.error('Error saving sheet:', error);
        res.status(500).json({
            status: 'error',
            message: error.message
        });
    }
});

export default router;
