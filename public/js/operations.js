/**
 * Operations Data Entry Module - Spreadsheet Interface
 * Google Sheets-like functionality using Handsontable
 */

// Global variables
let hotInstance = null;
let currentSheet = 'water';
let undoStack = [];
let redoStack = [];
let isDataModified = false;

// Water Department Column Configuration
const waterColumns = [
    { data: 'log_date', title: 'Ngày ghi nhận', type: 'date', dateFormat: 'YYYY-MM-DD', width: 120 },
    { data: 'dirty_water_system_electric_kwh', title: 'Điện hệ thống nước thải (kWh)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 180 },
    { data: 'ro_water_system_electric_kwh', title: 'Điện hệ thống RO (kWh)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 160 },
    { data: 'circulating_system_electric_kwh', title: 'Điện hệ thống tuần hoàn (kWh)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 180 },
    { data: 'dirty_water_system_flowmeter_output_m3', title: 'Lưu lượng nước thải (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 180 },
    { data: 'ro_water_system_flowmeter_output_m3', title: 'Lưu lượng RO (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 160 },
    { data: 'circulating_system_flowmeter_input_m3', title: 'Lưu lượng tuần hoàn (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 180 },
    { data: 'water_meter_clean_water_input_m3', title: 'Đầu vào nước sạch (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 160 },
    { data: 'water_meter_dirty_water_output', title: 'Đầu ra nước thải (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 160 },
    { data: 'water_meter_ro_output', title: 'Đầu ra RO (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 140 },
    { data: 'water_meter_ws2_circulation', title: 'Tuần hoàn WS2 (m³)', type: 'numeric', numericFormat: { pattern: '0,0.00' }, width: 160 }
];

/**
 * Initialize the application
 */
document.addEventListener('DOMContentLoaded', function() {
    initializeTabs();
    initializeSpreadsheet();
    initializeToolbarActions();
    initializeKeyboardShortcuts();
    loadWaterData();
});

/**
 * Initialize tab switching
 */
function initializeTabs() {
    const tabs = document.querySelectorAll('.tab-item');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', function() {
            const sheetName = this.getAttribute('data-sheet');
            switchSheet(sheetName);
        });
    });
}

/**
 * Switch between sheets
 */
function switchSheet(sheetName) {
    // Update active tab
    document.querySelectorAll('.tab-item').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`.tab-item[data-sheet="${sheetName}"]`).classList.add('active');
    
    // Update active sheet content
    document.querySelectorAll('.sheet-content').forEach(sheet => {
        sheet.classList.remove('active');
    });
    document.getElementById(`sheet-${sheetName}`).classList.add('active');
    
    currentSheet = sheetName;
    
    // Reinitialize spreadsheet for active sheet
    if (sheetName === 'water' && hotInstance) {
        hotInstance.render();
    }
}

/**
 * Initialize Handsontable spreadsheet
 */
function initializeSpreadsheet() {
    const container = document.getElementById('grid-water');
    
    hotInstance = new Handsontable(container, {
        data: [],
        columns: waterColumns,
        colHeaders: true,
        rowHeaders: true,
        height: 'auto',
        width: '100%',
        licenseKey: 'non-commercial-and-evaluation',
        stretchH: 'all',
        autoWrapRow: true,
        autoWrapCol: true,
        manualRowResize: true,
        manualColumnResize: true,
        manualRowMove: true,
        manualColumnMove: false,
        contextMenu: true,
        dropdownMenu: true,
        filters: true,
        columnSorting: true,
        multiColumnSorting: true,
        fixedColumnsLeft: 1,
        minSpareRows: 1,
        className: 'htCenter htMiddle',
        cells: function(row, col) {
            const cellProperties = {};
            
            // Make date column required
            if (col === 0) {
                cellProperties.className = 'date-column';
            }
            
            return cellProperties;
        },
        afterChange: function(changes, source) {
            if (source !== 'loadData') {
                isDataModified = true;
                updateStatusBar();
            }
        },
        afterSelection: function(row, col, row2, col2) {
            updateSelectionStatus(row, col, row2, col2);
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
        if (hotInstance && currentSheet === 'water') {
            const rowCount = hotInstance.countRows();
            hotInstance.alter('insert_row_below', rowCount - 1);
            showToast('Đã thêm dòng mới', 'success');
            updateStatusBar();
        }
    });
    
    // Delete row
    document.getElementById('btn-delete-row').addEventListener('click', function() {
        if (hotInstance && currentSheet === 'water') {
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
        if (hotInstance && currentSheet === 'water') {
            hotInstance.undo();
            showToast('Đã hoàn tác', 'success');
        }
    });
    
    // Redo
    document.getElementById('btn-redo').addEventListener('click', function() {
        if (hotInstance && currentSheet === 'water') {
            hotInstance.redo();
            showToast('Đã làm lại', 'success');
        }
    });
    
    // Refresh
    document.getElementById('btn-refresh').addEventListener('click', function() {
        if (currentSheet === 'water') {
            if (isDataModified) {
                if (confirm('Bạn có thay đổi chưa lưu. Tải lại dữ liệu sẽ mất các thay đổi này. Tiếp tục?')) {
                    loadWaterData();
                }
            } else {
                loadWaterData();
            }
        }
    });
    
    // Save data
    document.getElementById('btn-save-data').addEventListener('click', function() {
        saveData();
    });
    
    // Export data
    document.getElementById('btn-export-data').addEventListener('click', function() {
        exportToExcel();
    });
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
        // TODO: Replace with actual API endpoint
        // const response = await fetch('/api/operations/water');
        // const data = await response.json();
        
        // Mock data for development
        const mockData = [
            {
                log_date: '2025-12-24',
                dirty_water_system_electric_kwh: 150.5,
                ro_water_system_electric_kwh: 120.3,
                circulating_system_electric_kwh: 95.7,
                dirty_water_system_flowmeter_output_m3: 450.2,
                ro_water_system_flowmeter_output_m3: 380.5,
                circulating_system_flowmeter_input_m3: 420.8,
                water_meter_clean_water_input_m3: 500.0,
                water_meter_dirty_water_output: 460.5,
                water_meter_ro_output: 390.2,
                water_meter_ws2_circulation: 430.5
            },
            {
                log_date: '2025-12-23',
                dirty_water_system_electric_kwh: 148.2,
                ro_water_system_electric_kwh: 118.9,
                circulating_system_electric_kwh: 93.4,
                dirty_water_system_flowmeter_output_m3: 445.8,
                ro_water_system_flowmeter_output_m3: 375.2,
                circulating_system_flowmeter_input_m3: 415.3,
                water_meter_clean_water_input_m3: 495.5,
                water_meter_dirty_water_output: 455.2,
                water_meter_ro_output: 385.8,
                water_meter_ws2_circulation: 425.2
            }
        ];
        
        if (hotInstance) {
            hotInstance.loadData(mockData);
            isDataModified = false;
            updateStatusBar();
            showToast('Đã tải dữ liệu thành công', 'success');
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
 * Save data
 */
async function saveData() {
    if (!hotInstance || currentSheet !== 'water') return;
    
    const data = hotInstance.getData();
    const sourceData = hotInstance.getSourceData();
    
    // Validate data
    let hasError = false;
    sourceData.forEach((row, index) => {
        if (!row.log_date) {
            showToast(`Dòng ${index + 1}: Ngày ghi nhận không được để trống`, 'error');
            hasError = true;
            return;
        }
    });
    
    if (hasError) return;
    
    showLoadingOverlay();
    updateStatusMessage('Đang lưu dữ liệu...');
    
    try {
        // TODO: Replace with actual API endpoint
        // const response = await fetch('/api/operations/water', {
        //     method: 'POST',
        //     headers: {
        //         'Content-Type': 'application/json',
        //     },
        //     body: JSON.stringify({ data: sourceData })
        // });
        
        // if (response.ok) {
        //     isDataModified = false;
        //     showToast('Đã lưu dữ liệu thành công', 'success');
        // } else {
        //     throw new Error('Failed to save data');
        // }
        
        // Mock save for development
        await new Promise(resolve => setTimeout(resolve, 1000));
        isDataModified = false;
        showToast('Đã lưu dữ liệu thành công', 'success');
    } catch (error) {
        console.error('Error saving data:', error);
        showToast('Lỗi khi lưu dữ liệu', 'error');
    } finally {
        hideLoadingOverlay();
        updateStatusMessage('Sẵn sàng');
    }
}

/**
 * Export to Excel
 */
function exportToExcel() {
    if (!hotInstance || currentSheet !== 'water') return;
    
    const exportPlugin = hotInstance.getPlugin('exportFile');
    
    if (exportPlugin) {
        const today = new Date().toISOString().split('T')[0];
        exportPlugin.downloadFile('csv', {
            filename: `Water_Data_${today}`,
            columnHeaders: true,
            rowHeaders: true
        });
        
        showToast('Đã xuất dữ liệu thành công', 'success');
    }
}

/**
 * Update status bar
 */
function updateStatusBar() {
    if (hotInstance && currentSheet === 'water') {
        const rowCount = hotInstance.countRows() - 1; // Exclude spare row
        document.getElementById('status-rows').textContent = `${rowCount} dòng`;
    }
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

// Warn user before leaving if there are unsaved changes
window.addEventListener('beforeunload', function(e) {
    if (isDataModified) {
        e.preventDefault();
        e.returnValue = '';
    }
});
