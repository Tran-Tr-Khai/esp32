// Report & Data - Frontend Controller (Redesigned)
(function() {
    'use strict';

    // State
    let currentPage = 1;
    let totalPages = 1;
    let totalRows = 0;
    let currentFilters = {
        dateFrom: '',
        dateTo: '',
        timeFrom: '00:00',
        timeTo: '23:59',
        location: '', 
        name: ''
    };
    const pageSize = 50;
    let tableColumns = [];

    // Initialize on page load
    document.addEventListener('DOMContentLoaded', async function() {
        initializeDatePickers();
        loadLocationCards();
        await loadLocationFilter();
        await loadNameFilter();
        setupEventListeners();
        
        // Load initial table data
        loadTableData();
    });

    /**
     * Initialize Flatpickr date pickers
     */
    function initializeDatePickers() {
        const today = new Date();
        
        const formatDate = (date) => {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        };

        currentFilters.dateFrom = formatDate(today);
        currentFilters.dateTo = formatDate(today);

        document.getElementById('filter-date-from').value = currentFilters.dateFrom;
        document.getElementById('filter-date-to').value = currentFilters.dateTo;

        flatpickr('#filter-date-from', {
            dateFormat: 'Y-m-d',
            maxDate: 'today',
            onChange: function(selectedDates, dateStr) {
                currentFilters.dateFrom = dateStr;
            }
        });

        flatpickr('#filter-date-to', {
            dateFormat: 'Y-m-d',
            maxDate: 'today',
            onChange: function(selectedDates, dateStr) {
                currentFilters.dateTo = dateStr;
            }
        });
    }

    /**
     * Load location cards with monthly summary
     */
    async function loadLocationCards() {
        const container = document.getElementById('location-cards-grid');
        
        try {
            container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>Loading...</p></div>';
            
            const response = await fetch('/powermeter/api/report/all_locations_summary');
            const data = await response.json();

            if (data.locations && data.locations.length > 0) {
                container.innerHTML = '';
                data.locations.forEach(loc => {
                    const card = createLocationCard(loc);
                    container.appendChild(card);
                });
            } else {
                container.innerHTML = '<div class="no-data">No location data available</div>';
            }
        } catch (err) {
            console.error('Error loading location cards:', err);
            container.innerHTML = '<div class="error-message">Failed to load location data</div>';
        }
    }

    /**
     * Create a location card element
     */
    function createLocationCard(location) {
        const card = document.createElement('div');
        card.className = 'location-card';
        
        card.innerHTML = `
            <div class="location-card-header">
                <i class="fas fa-map-marker-alt location-icon"></i>
                <div class="location-name">${escapeHtml(location.location)}</div>
            </div>
            <div class="location-card-body">
                <div class="metric-row">
                    <span class="metric-label">Monthly Cost</span>
                    <span class="metric-value">${formatNumber(location.monthly_cost, 0)}<span class="metric-unit">VND</span></span>
                </div>
                <div class="metric-row">
                    <span class="metric-label">Consumption</span>
                    <span class="metric-value">${formatNumber(location.monthly_kwh, 2)}<span class="metric-unit">kWh</span></span>
                </div>
            </div>
        `;
        
        return card;
    }

    /**
     * Load locations for filter dropdown
     */
    async function loadLocationFilter() {
        try {
            const response = await fetch('/powermeter/api/pm_locations');
            const data = await response.json();
            
            const select = document.getElementById('filter-location');
            select.innerHTML = '<option value="">All Locations</option>';
            
            data.locations.forEach(loc => {
                // Skip EVN location for table filter
                if (!loc.includes('EVN')) {
                    const option = document.createElement('option');
                    option.value = loc;
                    option.textContent = loc;
                    select.appendChild(option);
                }
            });
            return;
        } catch (err) {
            console.error('Error loading location filter:', err);
        }
    }

    /**
     * Load device names for the name filter dropdown (optionally filtered by location)
     */
    async function loadNameFilter() {
        try {
            const select = document.getElementById('filter-name');
            const location = document.getElementById('filter-location').value || '';
            const url = location ? `/powermeter/api/pm_devices?location=${encodeURIComponent(location)}` : '/powermeter/api/pm_devices';

            const response = await fetch(url);
            const data = await response.json();

            select.innerHTML = '<option value="">All Names</option>';
            if (Array.isArray(data.devices)) {
                data.devices.forEach(d => {
                    const option = document.createElement('option');
                    // Use name as value so backend can filter by name
                    option.value = d.name || d.pm_name || '';
                    option.textContent = d.name || d.pm_name || option.value;
                    select.appendChild(option);
                });
            }

            // Reset currentFilters.name when reloading names
            currentFilters.name = '';
            select.value = '';
        } catch (err) {
            console.error('Error loading name filter:', err);
        }
    }

    /**
     * Setup event listeners
     */
    function setupEventListeners() {
        // Refresh all cards button
        document.getElementById('refresh-all-cards').addEventListener('click', loadLocationCards);

        // Filter inputs
        document.getElementById('filter-time-from').addEventListener('change', function(e) {
            currentFilters.timeFrom = e.target.value;
        });

        document.getElementById('filter-time-to').addEventListener('change', function(e) {
            currentFilters.timeTo = e.target.value;
        });

        document.getElementById('filter-location').addEventListener('change', function(e) {
            currentFilters.location = e.target.value;
            // reload available names for this location
            loadNameFilter();
        });

        document.getElementById('filter-name').addEventListener('change', function(e) {
            currentFilters.name = e.target.value;
        });

        // Apply filter button
        document.getElementById('btn-apply-filter').addEventListener('click', function() {
            currentPage = 1;
            loadTableData();
        });

        // Export button
        document.getElementById('btn-export-excel').addEventListener('click', exportToExcel);

        // Pagination buttons
        document.getElementById('btn-first-page').addEventListener('click', () => goToPage(1));
        document.getElementById('btn-prev-page').addEventListener('click', () => goToPage(currentPage - 1));
        document.getElementById('btn-next-page').addEventListener('click', () => goToPage(currentPage + 1));
        document.getElementById('btn-last-page').addEventListener('click', () => goToPage(totalPages));
    }

    /**
     * Load table data with filters and pagination
     */
    async function loadTableData() {
        const tableLoading = document.getElementById('table-loading');
        const tableContent = document.getElementById('table-content');

        try {
            tableLoading.style.display = 'block';
            tableContent.style.display = 'none';

            // Build query params
            const params = new URLSearchParams({
                dateFrom: currentFilters.dateFrom,
                dateTo: currentFilters.dateTo,
                timeFrom: currentFilters.timeFrom,
                timeTo: currentFilters.timeTo,
                page: currentPage,
                pageSize: pageSize
            });

            if (currentFilters.location) params.append('location', currentFilters.location);
            if (currentFilters.name) params.append('name', currentFilters.name);

            const response = await fetch(`/powermeter/api/report/detailed_history?${params}`);
            const result = await response.json();

            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';

            if (result.data && result.data.length > 0) {
                renderTable(result.data);
                updatePagination(result.pagination);
            } else {
                showNoData();
            }
        } catch (err) {
            console.error('Error loading table data:', err);
            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';
            showError('Failed to load table data: ' + err.message);
        }
    }

    /**
     * Render table with data
     */
    function renderTable(data) {
        if (data.length === 0) {
            showNoData();
            return;
        }

        // Extract column names from first row (excluding pm_id)
        const firstRow = data[0];
        tableColumns = Object.keys(firstRow);

        // Render headers
        const headerRow = document.getElementById('table-headers');
        headerRow.innerHTML = '';
        tableColumns.forEach(col => {
            const th = document.createElement('th');
            th.textContent = formatColumnName(col);
            headerRow.appendChild(th);
        });

        // Render body
        const tableBody = document.getElementById('table-body');
        tableBody.innerHTML = '';

        data.forEach(row => {
            const tr = document.createElement('tr');
            tableColumns.forEach(col => {
                const td = document.createElement('td');
                td.className = getColumnClass(col);
                td.textContent = formatCellValue(col, row[col]);
                tr.appendChild(td);
            });
            tableBody.appendChild(tr);
        });
    }

    /**
     * Format column name for display
     */
    function formatColumnName(col) {
        return col
            .replace(/_/g, ' ')
            .replace(/\b\w/g, l => l.toUpperCase());
    }

    /**
     * Get CSS class for column
     */
    function getColumnClass(col) {
        if (col === 'timestamp') return 'col-timestamp';
        if (col === 'pm_location') return 'col-location';
        if (col === 'pm_name') return 'col-name';
        if (col.includes('power') || col.includes('current') || col.includes('voltage') || col.includes('energy')) {
            return 'col-numeric';
        }
        return '';
    }

    /**
     * Format cell value based on column type
     */
    function formatCellValue(col, value) {
        if (value === null || value === undefined) return '--';

        if (col === 'timestamp') {
            return formatTimestamp(value);
        }

        if (col === 'power_factor') {
            return parseFloat(value).toFixed(3);
        }

        if (col.includes('power') || col.includes('current') || col.includes('voltage')) {
            return parseFloat(value).toFixed(2);
        }

        if (col.includes('energy')) {
            return parseFloat(value).toFixed(4);
        }

        return value;
    }

    /**
     * Update pagination controls
     */
    function updatePagination(pagination) {
        currentPage = pagination.page;
        totalPages = pagination.totalPages;
        totalRows = pagination.totalRows;

        document.getElementById('current-page').textContent = currentPage;
        document.getElementById('total-pages').textContent = totalPages;
        document.getElementById('total-rows').textContent = totalRows;

        document.getElementById('btn-first-page').disabled = currentPage === 1;
        document.getElementById('btn-prev-page').disabled = currentPage === 1;
        document.getElementById('btn-next-page').disabled = currentPage === totalPages;
        document.getElementById('btn-last-page').disabled = currentPage === totalPages;

        document.getElementById('table-pagination').style.display = 'flex';
    }

    /**
     * Navigate to specific page
     */
    function goToPage(page) {
        if (page >= 1 && page <= totalPages && page !== currentPage) {
            currentPage = page;
            loadTableData();
        }
    }

    /**
     * Export data to Excel
     */
    async function exportToExcel() {
        try {
            // Fetch all data (no pagination)
            const params = new URLSearchParams({
                dateFrom: currentFilters.dateFrom,
                dateTo: currentFilters.dateTo,
                timeFrom: currentFilters.timeFrom,
                timeTo: currentFilters.timeTo,
                page: 1,
                pageSize: 100000
            });

            if (currentFilters.location) params.append('location', currentFilters.location);
            if (currentFilters.name) params.append('name', currentFilters.name);
            const response = await fetch(`/powermeter/api/report/detailed_history?${params}`);
            const result = await response.json();

            if (!result.data || result.data.length === 0) {
                alert('No data to export');
                return;
            }

            const allData = result.data;
            const columns = Object.keys(allData[0]);

            // Create workbook
            const ws_data = [
                columns.map(formatColumnName),
                ...allData.map(row => columns.map(col => formatCellValue(col, row[col])))
            ];

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);

            // Auto-width columns
            const colWidths = columns.map((col, idx) => {
                const maxLen = Math.max(
                    formatColumnName(col).length,
                    ...allData.slice(0, 100).map(row => String(formatCellValue(col, row[col])).length)
                );
                return { wch: Math.min(maxLen + 2, 50) };
            });
            ws['!cols'] = colWidths;

            XLSX.utils.book_append_sheet(wb, ws, 'Power Meter Data');

            // Generate filename
            const filename = `pm_report_${currentFilters.dateFrom}_${currentFilters.dateTo}.xlsx`;
            XLSX.writeFile(wb, filename);
        } catch (err) {
            console.error('Error exporting Excel:', err);
            alert('Failed to export Excel: ' + err.message);
        }
    }

    /**
     * Show no data message
     */
    function showNoData() {
        const tableBody = document.getElementById('table-body');
        const colCount = tableColumns.length || 10;
        tableBody.innerHTML = `<tr><td colspan="${colCount}" class="no-data">No data found for selected filters</td></tr>`;
        document.getElementById('table-pagination').style.display = 'none';
    }

    /**
     * Show error message
     */
    function showError(message) {
        const tableBody = document.getElementById('table-body');
        const colCount = tableColumns.length || 10;
        tableBody.innerHTML = `<tr><td colspan="${colCount}" class="no-data" style="color: red;">${escapeHtml(message)}</td></tr>`;
        document.getElementById('table-pagination').style.display = 'none';
    }

    /**
     * Utility: Format number
     */
    function formatNumber(value, decimals = 0) {
        const num = parseFloat(value);
        if (isNaN(num)) return '--';
        return num.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
    }

    /**
     * Utility: Format timestamp
     */
    function formatTimestamp(timestamp) {
        if (!timestamp) return '--';
        const date = new Date(timestamp);
        return date.toLocaleString('en-GB', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
    }

    /**
     * Utility: Escape HTML
     */
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

})();
