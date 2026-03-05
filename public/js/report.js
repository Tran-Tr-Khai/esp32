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

    // Cards month filter (month=1-12, year=YYYY; null = current month)
    let cardsMonth = null;
    let cardsYear = null;

    // Initialize on page load
    document.addEventListener('DOMContentLoaded', async function() {
        initializeDatePickers();
        initializeMonthPicker();
        loadLocationCards();
        await loadLocationFilter();
        await loadNameFilter();
        setupEventListeners();
        
        // Load initial table data
        loadTableData();
    });

    /**
     * Initialize the month picker for location cards / donut chart
     */
    function initializeMonthPicker() {
        const picker = document.getElementById('cards-month-picker');
        if (!picker) return;
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        picker.value = `${yyyy}-${mm}`;
        cardsMonth = now.getMonth() + 1;
        cardsYear = now.getFullYear();

        picker.addEventListener('change', function() {
            if (this.value) {
                const [y, m] = this.value.split('-');
                cardsMonth = parseInt(m);
                cardsYear = parseInt(y);
            } else {
                cardsMonth = null;
                cardsYear = null;
            }
            loadLocationCards();
        });
    }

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
            
            const cardParams = new URLSearchParams();
            if (cardsMonth) cardParams.set('month', cardsMonth);
            if (cardsYear) cardParams.set('year', cardsYear);
            const cardUrl = '/powermeter/api/report/all_locations_summary' + (cardParams.toString() ? '?' + cardParams.toString() : '');
            const response = await fetch(cardUrl);
            const data = await response.json();

            if (data.locations && data.locations.length > 0) {
                const evnLoc = data.locations.find(l => l.location && l.location.toString().toLowerCase().includes('evn'));
                
                // Compute Other if EVN exists
                let otherCost = 0;
                let otherKwh = 0;
                if (evnLoc) {
                    const sumKnown = data.locations.reduce((acc, item) => {
                        if (!item || !item.location) return acc;
                        if (item.location.toString().toLowerCase().includes('evn')) return acc;
                        acc.cost += Number(item.monthly_cost || 0);
                        acc.kwh += Number(item.monthly_kwh || 0);
                        return acc;
                    }, { cost: 0, kwh: 0 });
                    otherCost = Math.max(0, Math.round(Number(evnLoc.monthly_cost || 0) - sumKnown.cost));
                    otherKwh = Math.max(0, (Number(evnLoc.monthly_kwh || 0) - sumKnown.kwh));
                }

                // Build location list with Other for chart
                const locsWithOther = [...data.locations];
                if (otherCost > 0 || otherKwh > 0) {
                    locsWithOther.push({ location: 'Other', monthly_cost: otherCost, monthly_kwh: otherKwh });
                }

                // Generate color map for all locations (including Other)
                const colorMap = generateLocationColorMap(locsWithOther);

                container.innerHTML = '';
                data.locations.forEach(loc => {
                    const color = colorMap[loc.location] || '#95a5a6';
                    const card = createLocationCard(loc, color);
                    container.appendChild(card);
                });

                // Add Other card with its assigned color
                if (otherCost > 0 || otherKwh > 0) {
                    const otherColor = colorMap['Other'] || '#95a5a6';
                    const otherCard = createOtherCardComputed(otherCost, otherKwh, otherColor);
                    container.appendChild(otherCard);
                }

                // Render donut with EVN total and color map
                try {
                    const evnTotal = evnLoc ? Number(evnLoc.monthly_cost || 0) : 0;
                    renderCostDistributionChart(locsWithOther, evnTotal, colorMap);
                } catch (e) {
                    console.warn('Cost distribution chart failed:', e);
                }
            } else {
                container.innerHTML = '<div class="no-data">No location data available</div>';
            }
        } catch (err) {
            console.error('Error loading location cards:', err);
            container.innerHTML = '<div class="error-message">Failed to load location data</div>';
        }
    }

    /**
     * Create a location card element with assigned color
     */
    function createLocationCard(location, color) {
        const card = document.createElement('div');
        card.className = 'location-card';
        card.style.borderLeft = `4px solid ${color}`;
        
        card.innerHTML = `
            <div class="location-card-header">
                <i class="fas fa-map-marker-alt location-icon" style="color: ${color};"></i>
                <div class="location-name" style="color: ${color}; font-weight: 700;">${escapeHtml(location.location)}</div>
            </div>
            <div class="location-card-body">
                <div class="metric-row">
                    <span class="metric-label">Monthly Cost</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(location.monthly_cost, 0)}<span class="metric-unit">VND</span></span>
                </div>
                <div class="metric-row">
                    <span class="metric-label">Consumption</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(location.monthly_kwh, 2)}<span class="metric-unit">kWh</span></span>
                </div>
            </div>
        `;
        
        return card;
    }

    /**
     * Create an "Other" card using computed cost and kwh with assigned color
     */
    function createOtherCardComputed(monthlyCost, monthlyKwh, color) {
        const card = document.createElement('div');
        card.className = 'location-card other-card';
        card.style.borderLeft = `4px solid ${color}`;

        card.innerHTML = `
            <div class="location-card-header">
                <i class="fas fa-map-marker-alt location-icon" style="color: ${color};"></i>
                <div class="location-name" style="color: ${color}; font-weight: 700;">Other</div>
            </div>
            <div class="location-card-body">
                <div class="metric-row">
                    <span class="metric-label">Monthly Cost</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(monthlyCost, 0)}<span class="metric-unit">VND</span></span>
                </div>
                <div class="metric-row">
                    <span class="metric-label">Consumption</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(monthlyKwh, 2)}<span class="metric-unit">kWh</span></span>
                </div>
            </div>
        `;

        return card;
    }

    // --- Cost Distribution Chart (Donut) ---
    let costDistributionChart = null;

    // Load script helper
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
        });
    }

    // Format currency VND
    function formatCurrencyVND(value) {
        try {
            return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Math.round(value));
        } catch (err) {
            return formatNumber(value, 0) + ' ₫';
        }
    }

    // Generate color map for all locations (excluding EVN)
    function generateLocationColorMap(locations) {
        const palette = ['#2E86AB', '#F39C12', '#8E44AD', '#27AE60', '#E74C3C', '#5D6D7E', '#16A085', '#D35400', '#7D3C98', '#3498DB'];
        const subs = (locations || []).filter(l => l && l.location && !l.location.toString().toLowerCase().includes('evn'));
        const sorted = subs.map(l => ({ label: l.location, cost: Number(l.monthly_cost || 0) })).sort((a, b) => b.cost - a.cost);
        
        const colorMap = {};
        sorted.forEach((item, idx) => {
            colorMap[item.label] = palette[idx % palette.length];
        });
        return colorMap;
    }

    // Render donut using ApexCharts; expects array with Other included, EVN total, and color map
    async function renderCostDistributionChart(locations, evnTotal, colorMap) {
        const container = document.getElementById('cost-distribution-chart');
        if (!container) return;

        // Filter out EVN master record
        const subs = (locations || []).filter(l => l && l.location && !l.location.toString().toLowerCase().includes('evn'));

        if (subs.length === 0) {
            container.innerHTML = '<div class="no-data">No sub-location data available</div>';
            return;
        }

        // Prepare {label, cost} and sort descending
        const items = subs.map(l => ({ label: l.location, cost: Number(l.monthly_cost || 0) })).filter(i => i.cost > 0);
        if (items.length === 0) {
            container.innerHTML = '<div class="no-data">No cost data available</div>';
            return;
        }

        items.sort((a, b) => b.cost - a.cost);

        const labels = items.map(i => i.label);
        const series = items.map(i => i.cost);

        // Use color map
        const colors = labels.map(label => colorMap[label] || '#95a5a6');

        // Load ApexCharts if needed
        if (typeof ApexCharts === 'undefined') {
            await loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
        }

        const options = {
            series: series,
            chart: {
                type: 'donut',
                height: 420,
                fontFamily: 'Nunito, sans-serif'
            },
            labels: labels,
            colors: colors,
            legend: {
                position: 'bottom',
                horizontalAlign: 'center',
                floating: false,
                offsetY: 8,
                itemMargin: { horizontal: 8, vertical: 6 },
                formatter: function(label, opts) {
                    const val = series[opts.seriesIndex] || 0;
                    return label + ' — ' + formatCurrencyVND(val);
                }
            },
            plotOptions: {
                pie: {
                    donut: {
                        size: '70%',
                        labels: {
                            show: true,
                            name: {
                                show: true,
                                fontSize: '14px'
                            },
                            value: {
                                show: true,
                                formatter: function(val) {
                                    return formatCurrencyVND(val);
                                }
                            },
                            total: {
                                show: true,
                                label: 'Total',
                                formatter: function(w) {
                                    return formatCurrencyVND(evnTotal);
                                }
                            }
                        }
                    }
                }
            },
            dataLabels: {
                enabled: false
            },
            tooltip: {
                y: {
                    formatter: function(val, opts) {
                        const pct = evnTotal > 0 ? ((val / evnTotal) * 100) : 0;
                        return formatCurrencyVND(val) + ' (' + pct.toFixed(1) + '%)';
                    }
                }
            }
        };

        // Destroy previous
        if (costDistributionChart) costDistributionChart.destroy();

        costDistributionChart = new ApexCharts(container, options);
        costDistributionChart.render();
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

        // Month picker is wired in initializeMonthPicker()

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
