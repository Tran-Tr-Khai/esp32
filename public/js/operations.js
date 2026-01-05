/**
 * Operations Data Entry Module - Spreadsheet Interface
 * Google Sheets-like functionality using Handsontable
 */

// Global variables
let hotInstance = null;
let currentSheet = window.CURRENT_SHEET || 'water';
let currentSheetId = 1;
let sheets = [
    { 
        id: 1, 
        name: 'Sheet 1', 
        data: [], 
        columnSettings: Array(26).fill().map(() => ({ type: 'text' })),
        dbId: null // Database ID - null means not saved yet
    }
];
let sheetIdCounter = 1;
let undoStack = [];
let redoStack = [];
let isDataModified = false;

// Spreadsheet Configuration
const DEFAULT_COLUMNS = 26; // A-Z
const DEFAULT_ROWS = 100;

/**
 * Initialize the application
 */
document.addEventListener('DOMContentLoaded', function() {
    initializeSpreadsheet();
    initializeToolbarActions();
    initializeKeyboardShortcuts();
    initializeSheetTabs();
    
    // Load workbook metadata (all sheets) and then load active sheet
    if (currentSheet === 'water') {
        loadAllSheetsMetadata();
    } else {
        updateStatusBar();
    }
});

/**
 * Initialize Handsontable spreadsheet
 */
function initializeSpreadsheet() {
    const container = document.getElementById(`grid-${currentSheet}`);
    if (!container) return;

    // Create empty data array with default rows
    const emptyData = Array(DEFAULT_ROWS).fill(null).map(() => Array(DEFAULT_COLUMNS).fill(''));
    
    // Dynamic column header generator (A, B, C... based on current column count)
    const generateColumnLabel = (index) => {
        let label = '';
        let num = index;
        while (num >= 0) {
            label = String.fromCharCode(65 + (num % 26)) + label;
            num = Math.floor(num / 26) - 1;
        }
        return label;
    };

    hotInstance = new Handsontable(container, {
        data: emptyData,
        colHeaders: function(index) {
            return generateColumnLabel(index);
        },
        cells: function(row, col) {
            const sheet = sheets.find(s => s.id === currentSheetId);
            const cellProperties = {};
            
            if (sheet && sheet.columnSettings && sheet.columnSettings[col]) {
                Object.assign(cellProperties, sheet.columnSettings[col]);
            } else {
                cellProperties.type = 'text';
            }
            
            return cellProperties;
        },
        rowHeaders: true,
        height: '100%',
        width: '100%',
        minCols: 1,
        minRows: DEFAULT_ROWS,
        minSpareRows: 1,
        licenseKey: 'non-commercial-and-evaluation',
        stretchH: 'all',
        autoWrapRow: true,
        autoWrapCol: true,
        manualRowResize: true,
        manualColumnResize: true,
        manualRowMove: true,
        manualColumnMove: true,
        contextMenu: {
            items: {
                'row_above': {
                    name: 'Insert row above'
                },
                'row_below': {
                    name: 'Insert row below'
                },
                'col_left': {
                    name: 'Insert column left'
                },
                'col_right': {
                    name: 'Insert column right'
                },
                'sep1': '---------',
                'remove_row': {
                    name: 'Remove rows'
                },
                'remove_col': {
                    name: 'Remove columns'
                },
                'sep2': '---------',
                'undo': {},
                'redo': {},
                'sep3': '---------',
                'copy': {},
                'cut': {},
                'alignment': {}
            }
        },
        dropdownMenu: true,
        filters: true,
        multiColumnSorting: true,
        className: 'htCenter htMiddle',
        afterChange: function(changes, source) {
            if (source !== 'loadData') {
                isDataModified = true;
                updateStatusBar();
            }
        },
        afterSelection: function(row, col, row2, col2) {
            updateSelectionStatus(row, col, row2, col2);
            
            // Sync column type dropdown
            const colTypeSelect = document.getElementById('select-col-type');
            if (colTypeSelect) {
                const sheet = sheets.find(s => s.id === currentSheetId);
                if (sheet && sheet.columnSettings && sheet.columnSettings[col]) {
                    colTypeSelect.value = sheet.columnSettings[col].type || 'text';
                } else {
                    colTypeSelect.value = 'text';
                }
            }
        },
        afterCreateCol: function(index, amount) {
            // Sync columnSettings when columns are added
            const sheet = sheets.find(s => s.id === currentSheetId);
            if (sheet) {
                const newSettings = Array(amount).fill().map(() => ({ type: 'text' }));
                sheet.columnSettings.splice(index, 0, ...newSettings);
                isDataModified = true;
            }
        },
        afterRemoveCol: function(index, amount) {
            // Sync columnSettings when columns are removed
            const sheet = sheets.find(s => s.id === currentSheetId);
            if (sheet) {
                sheet.columnSettings.splice(index, amount);
                isDataModified = true;
            }
        }
    });
    
    // Resize handler
    window.addEventListener('resize', function() {
        if (hotInstance) {
            hotInstance.render();
        }
    });
}

/**
 * Initialize toolbar actions
 */
function initializeToolbarActions() {
    // Add row
    document.getElementById('btn-add-row').addEventListener('click', function() {
        if (hotInstance) {
            const rowCount = hotInstance.countRows();
            hotInstance.alter('insert_row_below', rowCount - 1);
            showToast('Đã thêm dòng mới', 'success');
            updateStatusBar();
        }
    });
    
    // Delete row
    document.getElementById('btn-delete-row').addEventListener('click', function() {
        if (hotInstance) {
            const selected = hotInstance.getSelected();
            if (selected && selected.length > 0) {
                const [row1, , row2] = selected[0];
                const startRow = Math.min(row1, row2);
                const endRow = Math.max(row1, row2);
                const rowsToDelete = endRow - startRow + 1;
                
                if (confirm(`Bạn có chắc muốn xóa ${rowsToDelete} dòng đã chọn?`)) {
                    hotInstance.alter('remove_row', startRow, rowsToDelete);
                    showToast(`Đã xóa ${rowsToDelete} dòng`, 'success');
                    updateStatusBar();
                }
            } else {
                showToast('Vui lòng chọn dòng cần xóa', 'warning');
            }
        }
    });
    
    // Undo
    document.getElementById('btn-undo').addEventListener('click', function() {
        if (hotInstance) {
            hotInstance.undo();
            showToast('Đã hoàn tác', 'success');
        }
    });
    
    // Redo
    document.getElementById('btn-redo').addEventListener('click', function() {
        if (hotInstance) {
            hotInstance.redo();
            showToast('Đã làm lại', 'success');
        }
    });
    
    // Refresh
    document.getElementById('btn-refresh').addEventListener('click', function() {
        if (isDataModified) {
            if (confirm('Bạn có thay đổi chưa lưu. Tải lại dữ liệu sẽ mất các thay đổi này. Tiếp tục?')) {
                refreshData();
            }
        } else {
            refreshData();
        }
    });
    
    // Save data
    document.getElementById('btn-save-data').addEventListener('click', function() {
        saveData();
    });
    
    // Column type change
    const colTypeSelect = document.getElementById('select-col-type');
    if (colTypeSelect) {
        colTypeSelect.addEventListener('change', function() {
            if (hotInstance) {
                const selected = hotInstance.getSelected();
                if (selected && selected.length > 0) {
                    const [, col1, , col2] = selected[0];
                    const startCol = Math.min(col1, col2);
                    const endCol = Math.max(col1, col2);
                    const newType = this.value;
                    
                    const sheet = sheets.find(s => s.id === currentSheetId);
                    if (sheet) {
                        for (let i = startCol; i <= endCol; i++) {
                            sheet.columnSettings[i] = { type: newType };
                            // Special handling for numeric to ensure alignment
                            if (newType === 'numeric') {
                                sheet.columnSettings[i].className = 'htRight htMiddle';
                            } else {
                                sheet.columnSettings[i].className = 'htCenter htMiddle';
                            }
                        }
                        
                        // Trigger re-render to apply new column settings
                        hotInstance.render();
                        
                        showToast(`Đã đổi loại cột sang: ${newType}`, 'success');
                        isDataModified = true;
                    }
                } else {
                    showToast('Vui lòng chọn cột cần đổi loại', 'warning');
                }
            }
        });
    }
    
    // Export data
    document.getElementById('btn-export-data').addEventListener('click', function() {
        exportToExcel();
    });
}

/**
 * Refresh data based on current sheet
 */
function refreshData() {
    if (currentSheet === 'water') {
        if (confirm('Tải lại dữ liệu sẽ xóa tất cả các sheet hiện tại. Bạn có chắc chắn?')) {
            // Reset sheets
            sheets = [{ 
                id: 1, 
                name: 'Sheet 1', 
                data: [], 
                columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })),
                dbId: null
            }];
            sheetIdCounter = 1;
            currentSheetId = 1;
            renderSheetTabs();
            loadWaterData();
        }
    } else {
        showToast('Chức năng đang phát triển', 'info');
    }
}

/**
 * Initialize keyboard shortcuts
 */
function initializeKeyboardShortcuts() {
    document.addEventListener('keydown', function(e) {
        // Ctrl+S - Save
        if (e.ctrlKey && e.key === 's') {
            e.preventDefault();
            saveData();
        }
        
        // Ctrl+Z - Undo (handled by Handsontable)
        // Ctrl+Y - Redo (handled by Handsontable)
    });
}

/**
 * Load water department data
 */
async function loadWaterData() {
    showLoadingOverlay();
    updateStatusMessage('Đang tải dữ liệu...');
    
    try {
        // Try to fetch the latest saved sheet from backend. If none found or error, fall back to empty sheet.
        let loaded = false;
        try {
            const resp = await fetch('/operations/api/sheet/latest');
            if (resp.ok) {
                const result = await resp.json();
                if (result.status === 'success' && result.data) {
                    const { id, sheetName, jsonData, configData } = result.data;

                    // Normalize and load into first sheet
                    const normalized = normalizeJsonToArray(jsonData);
                    const firstSheet = sheets[0];
                    firstSheet.name = sheetName || firstSheet.name;
                    firstSheet.data = normalized.length ? normalized : Array(DEFAULT_ROWS).fill(null).map(() => Array(DEFAULT_COLUMNS).fill(''));
                    firstSheet.columnSettings = configData || firstSheet.columnSettings;
                    firstSheet.dbId = id;

                    if (hotInstance) {
                        hotInstance.updateSettings({
                            data: firstSheet.data,
                            columns: undefined,
                            dataSchema: undefined
                        });
                        hotInstance.render();
                    }

                    // Update URL to latest sheet id
                    const newUrl = `${window.location.pathname}?id=${id}`;
                    window.history.replaceState({ sheetId: id }, '', newUrl);

                    renderSheetTabs();
                    isDataModified = false;
                    updateStatusBar();
                    showToast('Đã tải sheet mới nhất', 'success');
                    loaded = true;
                }
            }
        } catch (fetchErr) {
            console.warn('Could not load latest sheet:', fetchErr);
        }

        if (!loaded) {
            // Create empty data array for new sheet
            const emptyData = Array(DEFAULT_ROWS).fill(null).map(() => Array(DEFAULT_COLUMNS).fill(''));
            
            if (hotInstance) {
                // Load empty data into current sheet
                const currentSheetData = sheets.find(s => s.id === currentSheetId);
                if (currentSheetData && (!currentSheetData.data || currentSheetData.data.length === 0)) {
                    currentSheetData.data = emptyData;
                }
                
                hotInstance.updateSettings({
                    data: currentSheetData ? currentSheetData.data : emptyData,
                    columns: undefined,
                    dataSchema: undefined
                });
                hotInstance.render();
                isDataModified = false;
                updateStatusBar();
                showToast('Sheet đã sẵn sàng', 'success');
            }
        }
    } catch (error) {
        console.error('Error loading water data:', error);
        showToast('Lỗi khi tải dữ liệu', 'error');
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Load metadata (id + name) for all sheets and render tabs.
 * Does not load heavy JSON data for each sheet (lazy-load later).
 */
async function loadAllSheetsMetadata() {
    showLoadingOverlay();
    updateStatusMessage('Đang tải danh sách sheet...');

    try {
        const resp = await fetch('/operations/api/sheets/list');
        if (resp.ok) {
            const result = await resp.json();
            if (result.status === 'success' && Array.isArray(result.data)) {
                // Build frontend sheets array from metadata
                sheets = [];
                sheetIdCounter = 0;

                result.data.forEach(item => {
                    sheetIdCounter++;
                    sheets.push({
                        id: sheetIdCounter,            // frontend local id
                        name: item.name || `Sheet ${sheetIdCounter}`,
                        data: [],                     // lazy
                        columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })),
                        dbId: item.id                  // database id
                    });
                });

                // If no sheets in DB, create a default empty sheet
                if (sheets.length === 0) {
                    sheetIdCounter = 1;
                    sheets = [{ id: 1, name: 'Sheet 1', data: [], columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })), dbId: null }];
                }

                renderSheetTabs();

                // Decide which sheet to open: URL param or first
                const urlParams = new URLSearchParams(window.location.search);
                const dbIdParam = urlParams.get('id');
                if (dbIdParam) {
                    // find local id matching dbId
                    const found = sheets.find(s => String(s.dbId) === String(dbIdParam));
                    if (found) {
                        switchToSheet(found.id);
                    } else {
                        // fallback to first
                        switchToSheet(sheets[0].id);
                    }
                } else {
                    // open first sheet
                    switchToSheet(sheets[0].id);
                }
            } else {
                // fallback to empty sheet behavior
                sheets = [{ id: 1, name: 'Sheet 1', data: [], columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })), dbId: null }];
                sheetIdCounter = 1;
                renderSheetTabs();
                switchToSheet(1);
            }
        } else {
            // fallback
            sheets = [{ id: 1, name: 'Sheet 1', data: [], columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })), dbId: null }];
            sheetIdCounter = 1;
            renderSheetTabs();
            switchToSheet(1);
        }
    } catch (err) {
        console.error('Error loading sheets metadata:', err);
        // fallback
        sheets = [{ id: 1, name: 'Sheet 1', data: [], columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })), dbId: null }];
        sheetIdCounter = 1;
        renderSheetTabs();
        switchToSheet(1);
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Save data
 */
async function saveData() {
    if (!hotInstance) return;
    
    // Save current sheet data before saving to backend
    const currentSheetData = sheets.find(s => s.id === currentSheetId);
    if (currentSheetData) {
        currentSheetData.data = hotInstance.getSourceData();
    }
    
    // Get the current active sheet
    const activeSheet = sheets.find(s => s.id === currentSheetId);
    if (!activeSheet) {
        showToast('Không tìm thấy sheet hiện tại', 'error');
        return;
    }
    
    const sourceData = activeSheet.data;
    
    // Filter out completely empty rows
    const nonEmptyData = sourceData.filter(row => {
        return row.some(cell => cell !== null && cell !== '');
    });
    
    showLoadingOverlay();
    updateStatusMessage('Đang lưu dữ liệu...');
    
    try {
        // Prepare payload for API
        const payload = {
            id: activeSheet.dbId, // null for new sheets, ID for existing sheets
            sheetName: activeSheet.name,
            data: nonEmptyData,
            columnSettings: activeSheet.columnSettings
        };
        
        // Call the save API endpoint
        const response = await fetch('/operations/api/sheet/save', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload)
        });
        
        const result = await response.json();
        
        if (response.ok && result.status === 'success') {
            // Update the sheet's database ID if it was newly created
            if (!activeSheet.dbId && result.id) {
                activeSheet.dbId = result.id;
                
                // Update URL with the new sheet ID
                const newUrl = `${window.location.pathname}?id=${result.id}`;
                window.history.pushState({ sheetId: result.id }, '', newUrl);
            }
            
            isDataModified = false;
            showToast(result.message || 'Đã lưu dữ liệu thành công', 'success');
            updateStatusBar();
        } else {
            throw new Error(result.message || 'Failed to save data');
        }
    } catch (error) {
        console.error('Error saving data:', error);
        showToast(`Lỗi khi lưu dữ liệu: ${error.message}`, 'error');
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Export to Excel
 */
function exportToExcel() {
    if (!hotInstance) return;
    
    const exportPlugin = hotInstance.getPlugin('exportFile');
    
    if (exportPlugin) {
        const today = new Date().toISOString().split('T')[0];
        exportPlugin.downloadFile('csv', {
            filename: `${currentSheet.charAt(0).toUpperCase() + currentSheet.slice(1)}_Data_${today}`,
            columnHeaders: true,
            rowHeaders: true
        });
        
        showToast('Đã xuất dữ liệu thành công', 'success');
    }
}

/**
 * Load sheet from URL parameter on page load
 */
async function loadSheetFromURL(sheetId) {
    showLoadingOverlay();
    updateStatusMessage('Đang tải dữ liệu đã lưu...');
    
    try {
        const response = await fetch(`/operations/api/sheet/${sheetId}`);
        const result = await response.json();
        
        if (response.ok && result.status === 'success') {
            const { sheetName, jsonData, configData } = result.data;

            // Normalize backend JSON to array-of-arrays for Handsontable
            const normalized = normalizeJsonToArray(jsonData);

            // Update the existing first sheet with loaded data
            const firstSheet = sheets[0];
            firstSheet.name = sheetName;
            firstSheet.data = normalized;
            firstSheet.columnSettings = configData || Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' }));
            firstSheet.dbId = parseInt(sheetId); // Store the database ID
            
            // Load data into Handsontable
            if (hotInstance) {
                hotInstance.loadData(firstSheet.data);
                hotInstance.render();
            }
            
            renderSheetTabs();
            isDataModified = false;
            updateStatusBar();
            showToast('Đã tải dữ liệu thành công', 'success');
        } else {
            throw new Error(result.message || 'Failed to load sheet');
        }
    } catch (error) {
        console.error('Error loading sheet from URL:', error);
        showToast(`Lỗi khi tải dữ liệu: ${error.message}`, 'error');
        // Fall back to empty sheet
        updateStatusBar();
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Load sheet from database by ID (for adding additional sheets)
 */
async function loadSheetFromDB(sheetId) {
    showLoadingOverlay();
    updateStatusMessage('Đang tải sheet...');
    
    try {
        const response = await fetch(`/operations/api/sheet/${sheetId}`);
        const result = await response.json();
        
        if (response.ok && result.status === 'success') {
            const { sheetName, jsonData, configData } = result.data;
            
            // Create a new sheet with the loaded data
            sheetIdCounter++;
            const normalized = normalizeJsonToArray(jsonData);
            const newSheet = {
                id: sheetIdCounter,
                name: sheetName,
                data: normalized,
                columnSettings: configData || Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })),
                dbId: parseInt(sheetId) // Store the database ID
            };
            
            sheets.push(newSheet);
            renderSheetTabs();
            switchTab(sheetIdCounter, null, true);
            
            showToast('Đã tải sheet thành công', 'success');
        } else {
            throw new Error(result.message || 'Failed to load sheet');
        }
    } catch (error) {
        console.error('Error loading sheet:', error);
        showToast(`Lỗi khi tải sheet: ${error.message}`, 'error');
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Update status bar
 */
function updateStatusBar() {
    if (hotInstance) {
        const rowCount = hotInstance.countRows() - 1; // Exclude spare row
        document.getElementById('status-rows').textContent = `${rowCount} dòng`;
    }
}

/**
 * Initialize sheet tabs functionality
 */
function initializeSheetTabs() {
    // Add sheet button
    const addSheetBtn = document.getElementById('add-sheet-btn');
    if (addSheetBtn) {
        addSheetBtn.addEventListener('click', function(e) {
            e.preventDefault();
            addNewSheet();
        });
    }

    // Sheet tab clicks
    document.addEventListener('click', function(e) {
        const sheetMenuBtn = e.target.closest('.sheet-menu-btn');
        const sheetTab = e.target.closest('.sheet-tab');

        // If user clicked the menu button, open the context menu and stop further handling
        if (sheetMenuBtn) {
            e.stopPropagation();
            const sheetId = parseInt(sheetMenuBtn.closest('.sheet-tab').getAttribute('data-sheet-id'));
            showSheetContextMenu(sheetMenuBtn, sheetId);
            return;
        }

        // If clicked a sheet tab (but not the menu button), switch to that sheet
        if (sheetTab) {
            const sheetId = parseInt(sheetTab.getAttribute('data-sheet-id'));
            switchTab(sheetId, sheetTab);
            return;
        }

        // Close context menu when clicking outside
        if (!e.target.closest('.sheet-context-menu')) {
            closeContextMenu();
        }
    });

    // Double-click to rename sheet
    document.addEventListener('dblclick', function(e) {
        const sheetName = e.target.closest('.sheet-name');
        if (sheetName) {
            e.stopPropagation();
            const sheetTab = sheetName.closest('.sheet-tab');
            const sheetId = parseInt(sheetTab.getAttribute('data-sheet-id'));
            startRenameSheet(sheetId, sheetName);
        }
    });

    // Initial render
    renderSheetTabs();
}

/**
 * Add a new sheet
 */
function addNewSheet() {
    sheetIdCounter++;
    const newSheet = {
        id: sheetIdCounter,
        name: `Sheet ${sheetIdCounter}`,
        data: [],
        columnSettings: Array(DEFAULT_COLUMNS).fill().map(() => ({ type: 'text' })),
        dbId: null // New sheets don't have database ID yet
    };
    sheets.push(newSheet);
    
    renderSheetTabs();
    // Switch to newly created sheet (will clear URL since dbId is null)
    switchTab(sheetIdCounter, null, true);
    showToast('Đã tạo sheet mới', 'success');
}

/**
 * Legacy wrapper for backward compatibility
 * Use switchTab() instead for full functionality
 */
function switchToSheet(sheetId) {
    // If already current, no-op
    if (currentSheetId === sheetId) return;

    const target = sheets.find(s => s.id === sheetId);
    if (!target) return;

    // If data already present, just switch (this will also update URL)
    if (target.data && target.data.length > 0) {
        switchTab(sheetId, null, true);
        return;
    }

    // If we have a dbId, lazy-load the full sheet data
    if (target.dbId) {
        (async () => {
            showLoadingOverlay();
            updateStatusMessage('Đang tải sheet...');
            try {
                const resp = await fetch(`/operations/api/sheet/${target.dbId}`);
                const result = await resp.json();
                if (resp.ok && result.status === 'success') {
                    const { sheetName, jsonData, configData } = result.data;
                    const normalized = normalizeJsonToArray(jsonData);
                    target.name = sheetName || target.name;
                    target.data = normalized.length ? normalized : Array(DEFAULT_ROWS).fill(null).map(() => Array(DEFAULT_COLUMNS).fill(''));
                    target.columnSettings = configData || target.columnSettings;
                    // Now switch to it (update URL)
                    switchTab(sheetId, null, true);
                } else {
                    throw new Error(result.message || 'Failed to load sheet');
                }
            } catch (err) {
                console.error('Error loading sheet in switchToSheet:', err);
                showToast('Lỗi khi tải sheet', 'error');
            } finally {
                hideLoadingOverlay();
                updateStatusMessage('Sẵn sàng');
            }
        })();
    } else {
        // No dbId -> empty/new sheet
        switchTab(sheetId, null, true);
    }
}

/**
 * Render sheet tabs
 */
function renderSheetTabs() {
    const sheetTabsContainer = document.getElementById('sheet-tabs');
    if (!sheetTabsContainer) return;

    // Keep reference to add button or create it if it doesn't exist
    let addSheetBtn = sheetTabsContainer.querySelector('.add-sheet-btn');
    if (!addSheetBtn) {
        addSheetBtn = document.createElement('button');
        addSheetBtn.className = 'add-sheet-btn';
        addSheetBtn.id = 'add-sheet-btn';
        addSheetBtn.title = 'Thêm sheet mới';
        addSheetBtn.innerHTML = '<i class="bi bi-plus-lg"></i>';
        addSheetBtn.addEventListener('click', function(e) {
            e.preventDefault();
            addNewSheet();
        });
    }

    sheetTabsContainer.innerHTML = '';

    sheets.forEach(sheet => {
        const tab = document.createElement('div');
        tab.className = `sheet-tab ${sheet.id === currentSheetId ? 'active' : ''}`;
        tab.setAttribute('data-sheet-id', sheet.id);
        tab.innerHTML = `
            <span class="sheet-name">${sheet.name}</span>
            <button class="sheet-menu-btn" title="Tùy chọn">
                <i class="bi bi-three-dots-vertical"></i>
            </button>
        `;
        sheetTabsContainer.appendChild(tab);
    });

    sheetTabsContainer.appendChild(addSheetBtn);
}

/**
 * Show sheet context menu
 * targetElem: the element (button) that was clicked to open the menu
 */
function showSheetContextMenu(targetElem, sheetId) {
    closeContextMenu();

    const menu = document.createElement('div');
    menu.className = 'sheet-context-menu';
    menu.id = 'sheet-context-menu';

    const canDelete = sheets.length > 1;

    menu.innerHTML = `
        <div class="menu-item" data-action="rename">
            <i class="bi bi-pencil"></i>
            <span>Đổi tên</span>
        </div>
        <div class="menu-item" data-action="duplicate">
            <i class="bi bi-files"></i>
            <span>Nhân bản</span>
        </div>
        <div class="menu-divider"></div>
        <div class="menu-item ${!canDelete ? 'disabled' : 'danger'}" data-action="delete" ${!canDelete ? 'style="opacity: 0.5; cursor: not-allowed;"' : ''}>
            <i class="bi bi-trash"></i>
            <span>Xóa</span>
        </div>
    `;

    document.body.appendChild(menu);

    // Position menu using the clicked button element
    try {
        const rect = targetElem.getBoundingClientRect();
        menu.style.left = rect.left + 'px';
        menu.style.top = (rect.bottom + 5) + 'px';
    } catch (e) {
        // Fallback to center of viewport if positioning fails
        menu.style.left = '50%';
        menu.style.top = '50%';
        menu.style.transform = 'translate(-50%, -50%)';
    }

    // Menu item clicks
    menu.querySelectorAll('.menu-item').forEach(item => {
        item.addEventListener('click', function() {
            const action = this.getAttribute('data-action');
            handleSheetAction(action, sheetId);
            closeContextMenu();
        });
    });
}

/**
 * Switch tab handler with URL synchronization (MAIN FUNCTION)
 * localSheetId: frontend sheet ID (from sheets array)
 * element: the tab DOM element that was clicked (optional)
 * updateUrl: whether to update browser URL (default: true)
 */
function switchTab(localSheetId, element = null, updateUrl = true) {
    // Don't switch if already on this sheet
    if (currentSheetId === localSheetId) return;

    // Save current sheet data before switching
    if (hotInstance && currentSheet === 'water') {
        const currentSheetData = sheets.find(s => s.id === currentSheetId);
        if (currentSheetData) {
            currentSheetData.data = hotInstance.getSourceData();
        }
    }

    // Visual: remove active from all tabs and add to clicked element
    document.querySelectorAll('.sheet-tab').forEach(t => t.classList.remove('active'));
    if (element) {
        element.classList.add('active');
    } else {
        // If no element provided, find it by localSheetId
        const tabElem = document.querySelector(`.sheet-tab[data-sheet-id="${localSheetId}"]`);
        if (tabElem) tabElem.classList.add('active');
    }

    // Update current sheet ID
    currentSheetId = localSheetId;

    // Get the target sheet
    const targetSheet = sheets.find(s => s.id === localSheetId);
    if (!targetSheet) return;

    // URL handling (only if updateUrl is true)
    if (updateUrl) {
        if (targetSheet.dbId) {
            // Sheet has database ID -> update URL with ?id=
            const newUrl = `${window.location.pathname}?id=${targetSheet.dbId}`;
            window.history.pushState({ sheetId: targetSheet.dbId }, '', newUrl);
        } else {
            // New/unsaved sheet -> clear URL parameter
            const cleanUrl = window.location.pathname;
            window.history.pushState({}, '', cleanUrl);
        }
    }

    // Load sheet data into grid
    if (hotInstance) {
        if (targetSheet.data && targetSheet.data.length > 0) {
            // Load existing data
            hotInstance.loadData(targetSheet.data);
        } else {
            // Create empty grid for new sheet
            const emptyData = Array(DEFAULT_ROWS).fill(null).map(() => Array(DEFAULT_COLUMNS).fill(''));
            targetSheet.data = emptyData;
            
            // Reset settings to remove schema lock
            hotInstance.updateSettings({
                data: emptyData,
                columns: undefined,
                dataSchema: undefined
            });
        }
        hotInstance.render();
    }

    // Update UI
    renderSheetTabs();
    isDataModified = false;
    updateStatusBar();
}

/**
 * Close context menu
 */
function closeContextMenu() {
    const menu = document.getElementById('sheet-context-menu');
    if (menu) {
        menu.remove();
    }
}

/**
 * Handle sheet actions
 */
function handleSheetAction(action, sheetId) {
    switch (action) {
        case 'rename':
            const sheetTab = document.querySelector(`.sheet-tab[data-sheet-id="${sheetId}"]`);
            const sheetName = sheetTab.querySelector('.sheet-name');
            startRenameSheet(sheetId, sheetName);
            break;

        case 'duplicate':
            duplicateSheet(sheetId);
            break;

        case 'delete':
            deleteSheet(sheetId);
            break;
    }
}

/**
 * Start renaming a sheet
 */
function startRenameSheet(sheetId, sheetNameElement) {
    const sheet = sheets.find(s => s.id === sheetId);
    if (!sheet) return;

    const currentName = sheet.name;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentName;
    input.className = 'sheet-name-input';
    input.style.cssText = 'border: 1px solid #1a73e8; padding: 2px 4px; border-radius: 2px; background: white; outline: none; width: 100%; font-size: 13px;';

    sheetNameElement.innerHTML = '';
    sheetNameElement.appendChild(input);
    input.focus();
    input.select();

    const finishRename = () => {
        const newName = input.value.trim();
        if (newName && newName !== currentName) {
            sheet.name = newName;
            showToast('Đã đổi tên sheet', 'success');
        }
        renderSheetTabs();
    };

    input.addEventListener('blur', finishRename);
    input.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            finishRename();
        } else if (e.key === 'Escape') {
            renderSheetTabs();
        }
    });
}

/**
 * Duplicate a sheet
 */
function duplicateSheet(sheetId) {
    const sourceSheet = sheets.find(s => s.id === sheetId);
    if (!sourceSheet) return;

    sheetIdCounter++;
    const newSheet = {
        id: sheetIdCounter,
        name: `${sourceSheet.name} (Copy)`,
        data: JSON.parse(JSON.stringify(sourceSheet.data)),
        columnSettings: JSON.parse(JSON.stringify(sourceSheet.columnSettings))
    };
    sheets.push(newSheet);

    renderSheetTabs();
    showToast('Đã nhân bản sheet', 'success');
}

/**
 * Delete a sheet
 */
function deleteSheet(sheetId) {
    if (sheets.length <= 1) {
        showToast('Không thể xóa sheet cuối cùng', 'warning');
        return;
    }

    const sheet = sheets.find(s => s.id === sheetId);
    if (!sheet) return;

    if (!confirm(`Bạn có chắc muốn xóa sheet "${sheet.name}"?`)) {
        return;
    }

    sheets = sheets.filter(s => s.id !== sheetId);

    // Switch to another sheet if current sheet was deleted
    if (currentSheetId === sheetId) {
        const newCurrentSheet = sheets[sheets.length - 1];
        switchTab(newCurrentSheet.id, null, true);
    } else {
        renderSheetTabs();
    }

    showToast('Đã xóa sheet', 'success');
}

/**
 * Update selection status
 */
function updateSelectionStatus(row, col, row2, col2) {
    const startRow = Math.min(row, row2) + 1;
    const endRow = Math.max(row, row2) + 1;
    const startCol = String.fromCharCode(65 + Math.min(col, col2));
    const endCol = String.fromCharCode(65 + Math.max(col, col2));
    
    let statusText = '';
    if (startRow === endRow && startCol === endCol) {
        statusText = `Ô ${startCol}${startRow}`;
    } else {
        statusText = `Vùng ${startCol}${startRow}:${endCol}${endRow}`;
    }
    
    document.getElementById('status-selected').textContent = statusText;
}

/**
 * Update status message
 */
function updateStatusMessage(message) {
    document.getElementById('status-message').textContent = message;
}

/**
 * Show loading overlay
 */
function showLoadingOverlay() {
    const overlay = document.createElement('div');
    overlay.className = 'loading-overlay';
    overlay.id = 'loading-overlay';
    overlay.innerHTML = '<div class="loading-spinner"></div>';
    document.querySelector('.spreadsheet-container').appendChild(overlay);
}

/**
 * Hide loading overlay
 */
function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.remove();
    }
}

/**
 * Show toast notification
 */
function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast-notification ${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

/**
 * Format date for display
 */
function formatDate(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Normalize JSON data returned from backend into array-of-arrays
 * Handsontable prefers array datasource; backend may return array of objects.
 */
function normalizeJsonToArray(jsonData) {
    if (!jsonData) return [];
    if (!Array.isArray(jsonData)) return [];
    if (jsonData.length === 0) return [];
    // Already arrays of arrays
    if (Array.isArray(jsonData[0])) return jsonData;
    // Array of objects -> convert using keys of first object
    const keys = Object.keys(jsonData[0]);
    return jsonData.map(rowObj => keys.map(k => (rowObj[k] !== undefined && rowObj[k] !== null) ? rowObj[k] : ''));
}

// Warn user before leaving if there are unsaved changes
window.addEventListener('beforeunload', function(e) {
    if (isDataModified) {
        e.preventDefault();
        e.returnValue = '';
    }
});
