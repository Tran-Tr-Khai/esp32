import { createChartJsFactory } from '/js/charts/chart-factory.js';
import { CHART_COLORS } from '/js/charts/chart-theme.js';
import { createApiClient } from '/js/core/api-client.js';
import {
    buildLocationColorMap,
    createDonutLegendMarkup,
    createElectricityReportCardElement,
    createKwhDonutConfig,
    formatKwh,
    donutCenterTextPlugin
    } from './electricity-report-shared.js';
import { createElectricityApiClient } from './electricity-api-client.js';

// Report & Data - Frontend Controller (Redesigned)
(function() {
    'use strict';

    const charts = createChartJsFactory();
    const api = createApiClient();
    const electricityApi = createElectricityApiClient();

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
    let tableSource = 'evn'; // 'iot' | 'evn'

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
        initTableTabs();
        initEVNTable(); // default tab
    });

    /**
     * Table source tab toggle (IoT / EVN)
     */
    function initTableTabs() {
        document.getElementById('tab-iot').addEventListener('click', () => switchTableSource('iot'));
        document.getElementById('tab-evn').addEventListener('click', () => switchTableSource('evn'));
    }

    const TAB_ACTIVE_STYLE   = 'background:#fff3e0; border:1px solid #FFA726; color:#e65100; font-weight:600;';
    const TAB_INACTIVE_STYLE = 'background:#fff; border:1px solid #dee2e6; color:#6c757d; font-weight:normal;';

    function switchTableSource(source) {
        if (tableSource === source) return;
        tableSource = source;

        const iotBtn = document.getElementById('tab-iot');
        const evnBtn = document.getElementById('tab-evn');
        iotBtn.setAttribute('style', `font-size:13px; padding:5px 14px; ${source === 'iot' ? TAB_ACTIVE_STYLE : TAB_INACTIVE_STYLE}`);
        evnBtn.setAttribute('style', `font-size:13px; padding:5px 14px; ${source === 'evn' ? TAB_ACTIVE_STYLE : TAB_INACTIVE_STYLE}`);

        document.getElementById('filters-iot').style.display = source === 'iot' ? '' : 'none';
        document.getElementById('filters-evn').style.display = source === 'evn' ? '' : 'none';

        document.getElementById('table-content').style.display     = 'none';
        document.getElementById('evn-table-content').style.display = 'none';

        if (source === 'iot') {
            currentPage = 1;
            loadTableData();
        } else {
            evnPage = 1;
            loadEVNTable();
        }
    }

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
            const data = await electricityApi.getReportAllLocationsSummary({
                month: cardsMonth,
                year: cardsYear
            });

            if (data.locations && data.locations.length > 0) {
                const todayDate = new Date().toISOString().slice(0, 10);
                const solarTodayKwh = await loadSolarTodayKwh(todayDate);
                const todaySummaryResults = await Promise.all(
                    data.locations.map((loc) => {
                        const location = loc.location || '';
                        return electricityApi.getKpiCostSummary({ location, date: todayDate });
                    })
                );
                
                // Compute Other as EVN+Solar minus known sub-locations (exclude EVN & Solar from sum)
                let otherCost = 0;
                let otherKwh = 0;
                let otherTodayKwh = 0;
                const evnLoc = data.locations.find(l => l.location && l.location.toString().toLowerCase().includes('evn'));
                const solarLoc = data.locations.find(l => l.location && l.location.toString().toLowerCase().includes('solar'));
                if (evnLoc || solarLoc) {
                    const sumKnown = data.locations.reduce((acc, item) => {
                        if (!item || !item.location) return acc;
                        const name = item.location.toString().toLowerCase();
                        if (name.includes('evn')) return acc;
                        if (name.includes('solar')) return acc;
                        acc.cost += Number(item.monthly_cost || 0);
                        acc.kwh += Number(item.monthly_kwh || 0);
                        return acc;
                    }, { cost: 0, kwh: 0 });
                    const evnCost = Number(evnLoc ? evnLoc.monthly_cost : 0);
                    const evnKwh = Number(evnLoc ? evnLoc.monthly_kwh : 0);
                    const solarCost = Number(solarLoc ? solarLoc.monthly_cost : 0);
                    const solarKwh = Number(solarLoc ? solarLoc.monthly_kwh : 0);
                    const evnTodayKwh = Number(
                        todaySummaryResults[data.locations.findIndex((item) => item?.location && item.location.toString().toLowerCase().includes('evn'))]?.todayKwh || 0
                    );
                    const otherTodayBase = evnTodayKwh + solarTodayKwh;
                    const otherTodayUsed = data.locations.reduce((acc, item, index) => {
                        if (!item || !item.location) return acc;
                        const name = item.location.toString().toLowerCase();
                        if (name.includes('evn')) return acc;
                        if (name.includes('solar')) return acc;
                        return acc + Number(todaySummaryResults[index]?.todayKwh || 0);
                    }, 0);
                    // Other is portion of EVN+Solar not attributed to known sub-locations. Solar is included in total but not shown as a slice.
                    otherCost = Math.max(0, Math.round((evnCost + solarCost) - sumKnown.cost));
                    otherKwh = Math.max(0, (evnKwh + solarKwh) - sumKnown.kwh);
                    otherTodayKwh = Math.max(0, otherTodayBase - otherTodayUsed);
                }

                // Build location list with Other for chart
                const locsWithOther = data.locations.map((item, index) => ({
                    ...item,
                    today_kwh: Number(todaySummaryResults[index]?.todayKwh || 0)
                }));
                // Ensure 'Other' entry exists so the card is always shown (value may be 0)
                const existingOther = locsWithOther.find(l => l && l.location && l.location.toString().toLowerCase() === 'other');
                if (existingOther) {
                    existingOther.monthly_cost = otherCost;
                    existingOther.monthly_kwh = otherKwh;
                    existingOther.today_kwh = otherTodayKwh;
                } else {
                    locsWithOther.push({ location: 'Other', monthly_cost: otherCost, monthly_kwh: otherKwh, today_kwh: otherTodayKwh });
                }

                // Generate color map for all locations (including Other)
                const colorMap = buildLocationColorMap(locsWithOther);

                container.innerHTML = '';
                data.locations.forEach((loc, index) => {
                    const color = colorMap[loc.location] || '#95a5a6';
                    const card = createLocationCard({
                        ...loc,
                        today_kwh: Number(todaySummaryResults[index]?.todayKwh || 0)
                    }, color);
                    container.appendChild(card);
                });

                // Add Other card with its assigned color (always show)
                const otherColor = colorMap['Other'] || '#95a5a6';
                const otherCard = createOtherCardComputed(otherCost, otherKwh, otherTodayKwh, otherColor);
                container.appendChild(otherCard);

                // Render donut with kWh total and color map (donut slices exclude EVN and Solar)
                try {
                    const evnTotal = evnLoc ? Number(evnLoc.monthly_kwh || 0) : 0;
                    const solarTotal = solarLoc ? Number(solarLoc.monthly_kwh || 0) : 0;
                    const donutTotal = evnTotal + solarTotal;
                    // For donut display, exclude EVN and Solar entries (donut shows sub-locations + Other)
                    const donutLocations = locsWithOther.filter(l => l && l.location && !l.location.toString().toLowerCase().includes('evn') && !l.location.toString().toLowerCase().includes('solar'));
                    renderCostDistributionChart(donutLocations, donutTotal, colorMap);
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
        return createElectricityReportCardElement({
            location: escapeHtml(location.location),
            color,
            rank: '',
            monthValue: location.monthly_kwh,
            todayValue: location.today_kwh
        });
    }

    async function loadSolarTodayKwh(date) {
        try {
            const json = await api.get(`/solar/api/daily?date=${encodeURIComponent(date)}`);
            if (json && json.success !== false && json.data) {
                const selfKwh = Number(json.data.self_consumption_kwh || 0);
                const surplusKwh = Number(json.data.evn_export_kwh || 0);
                const total = selfKwh + surplusKwh;
                if (total > 0) return total;
            }

            const generation = await api.get(`/solar/api/generation/today?date=${encodeURIComponent(date)}`);
            if (generation && generation.total !== undefined) {
                return Math.max(0, Number(generation.total || 0));
            }

            return 0;
        } catch (err) {
            console.warn('Error loading solar today kWh:', err);
            return 0;
        }
    }

    /**
     * Create an "Other" card using computed kWh only (no cost shown)
     */
    function createOtherCardComputed(monthlyCost, monthlyKwh, todayKwh, color) {
        return createElectricityReportCardElement({
            location: 'Other',
            color,
            rank: '',
            monthValue: monthlyKwh,
            todayValue: todayKwh
        });
    }

    function formatDecimal(num, digits = 1) {
        if (num === null || num === undefined || isNaN(num)) return '--';
        return Number(num).toLocaleString('vi-VN', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
        });
    }

    function setCostDistributionNoData(container, message) {
        charts.destroy('cost-distribution');
        container.innerHTML = `<div class="no-data">${message}</div>`;
    }

    function prepareCostDistributionCanvas(container) {
        container.innerHTML = '<canvas id="cost-distribution-chart-canvas"></canvas>';
    }

    // Render donut using Chart.js; expects array with Other included, EVN total, and color map
    function renderCostDistributionChart(locations, evnTotal, colorMap) {
        const container = document.getElementById('cost-distribution-chart');
        if (!container) return;

        container.classList.add('popup-electric-report__chart--donut');

        // Match the popup chart: only real site locations, no EVN / Solar / Other slices.
        const subs = (locations || []).filter((l) => {
            if (!l || !l.location) return false;
            const name = l.location.toString().toLowerCase();
            return !name.includes('evn') && !name.includes('solar') && name !== 'other';
        });

        if (subs.length === 0) {
            setCostDistributionNoData(container, 'No sub-location data available');
            return;
        }

        // Prepare {label, kwh} and sort descending
        const items = subs.map(l => ({ label: l.location, kwh: Number(l.monthly_kwh || 0) })).filter(i => i.kwh > 0);
        if (items.length === 0) {
            setCostDistributionNoData(container, 'No consumption data available');
            return;
        }

        items.sort((a, b) => b.kwh - a.kwh);

        const labels = items.map(i => i.label);

        // Use color map
        const colors = labels.map(label => colorMap[label] || '#95a5a6');

        prepareCostDistributionCanvas(container);
        container.insertAdjacentHTML(
            'beforeend',
            createDonutLegendMarkup(
                items.map((item) => ({ location: item.label, monthly_kwh: item.kwh })),
                colorMap,
                evnTotal
            )
        );
        const config = createKwhDonutConfig(
            items.map((item) => ({ location: item.label, monthly_kwh: item.kwh })),
            Object.fromEntries(labels.map((label, index) => [label, colors[index]])),
            evnTotal
        );
        config.plugins = [donutCenterTextPlugin];
        config.options.plugins.donutCenterText = {
            display: true,
            value: formatKwh(evnTotal)
        };

        charts.create('cost-distribution', 'cost-distribution-chart-canvas', config);
    }

    /**
     * Load locations for filter dropdown
     */
    async function loadLocationFilter() {
        try {
            const data = await electricityApi.getPmLocations();
            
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
            const data = await electricityApi.getPmDevices(location || null);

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

            const result = await electricityApi.getReportDetailedHistory(Object.fromEntries(new URLSearchParams(params)));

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
            const result = await electricityApi.getReportDetailedHistory(Object.fromEntries(new URLSearchParams(params)));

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

    // ============================================================
    // EVN Table
    // ============================================================
    const EVN_COLUMNS = [
        { key: 'timestamp',      label: 'Timestamp' },
        { key: 'power_total',    label: 'Power Total (kW)' },
        { key: 'current_avg',    label: 'Current Avg (A)' },
        { key: 'voltage_LN_avg', label: 'Voltage LN Avg (V)' },
        { key: 'power_factor',   label: 'Power Factor' },
        { key: 'energy_kWh',     label: 'Energy kWh' },
        { key: 'energy_bt',      label: 'Energy Off-Peak' },
        { key: 'energy_cd',      label: 'Energy Normal' },
        { key: 'energy_td',      label: 'Energy Peak' }
    ];

    let evnPage = 1;
    let evnTotalPages = 1;
    let evnFilters = { dateFrom: '', dateTo: '', timeFrom: '00:00', timeTo: '23:59' };
    const evnPageSize = 50;

    function initEVNTable() {
        const today = new Date();
        const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        evnFilters.dateFrom = fmt(today);
        evnFilters.dateTo   = fmt(today);
        document.getElementById('evn-date-from').value = evnFilters.dateFrom;
        document.getElementById('evn-date-to').value   = evnFilters.dateTo;

        document.getElementById('evn-date-from').addEventListener('change', e => { evnFilters.dateFrom = e.target.value; });
        document.getElementById('evn-date-to').addEventListener('change',   e => { evnFilters.dateTo   = e.target.value; });
        document.getElementById('evn-time-from').addEventListener('change', e => { evnFilters.timeFrom = e.target.value; });
        document.getElementById('evn-time-to').addEventListener('change',   e => { evnFilters.timeTo   = e.target.value; });

        document.getElementById('btn-evn-apply').addEventListener('click', () => { evnPage = 1; loadEVNTable(); });
        document.getElementById('btn-evn-export').addEventListener('click', exportEVNExcel);

        document.getElementById('evn-btn-first').addEventListener('click', () => goEVNPage(1));
        document.getElementById('evn-btn-prev').addEventListener('click',  () => goEVNPage(evnPage - 1));
        document.getElementById('evn-btn-next').addEventListener('click',  () => goEVNPage(evnPage + 1));
        document.getElementById('evn-btn-last').addEventListener('click',  () => goEVNPage(evnTotalPages));

        // Render static headers
        const headerRow = document.getElementById('evn-table-headers');
        EVN_COLUMNS.forEach(c => {
            const th = document.createElement('th');
            th.textContent = c.label;
            headerRow.appendChild(th);
        });

        loadEVNTable();
    }

    async function loadEVNTable() {
        const loading = document.getElementById('table-loading');
        const content = document.getElementById('evn-table-content');
        loading.style.display = 'block';
        content.style.display = 'none';
        try {
            const params = new URLSearchParams({
                dateFrom: evnFilters.dateFrom,
                dateTo:   evnFilters.dateTo,
                timeFrom: evnFilters.timeFrom,
                timeTo:   evnFilters.timeTo,
                page:     evnPage,
                pageSize: evnPageSize
            });
            const result = await electricityApi.getReportEvnHistory(Object.fromEntries(new URLSearchParams(params)));
            loading.style.display = 'none';
            content.style.display = 'block';
            if (result.data && result.data.length > 0) {
                renderEVNTable(result.data);
                updateEVNPagination(result.pagination);
            } else {
                document.getElementById('evn-table-body').innerHTML =
                    `<tr><td colspan="${EVN_COLUMNS.length}" class="no-data">No EVN data found for selected filters</td></tr>`;
                document.getElementById('evn-table-pagination').style.display = 'none';
            }
        } catch (err) {
            console.error('loadEVNTable error:', err);
            loading.style.display = 'none';
            content.style.display = 'block';
            document.getElementById('evn-table-body').innerHTML =
                `<tr><td colspan="${EVN_COLUMNS.length}" class="no-data" style="color:red;">Failed to load EVN data</td></tr>`;
        }
    }

    function renderEVNTable(data) {
        const tbody = document.getElementById('evn-table-body');
        tbody.innerHTML = '';
        data.forEach(row => {
            const tr = document.createElement('tr');
            EVN_COLUMNS.forEach(c => {
                const td = document.createElement('td');
                td.className = c.key === 'timestamp' ? 'col-timestamp' : 'col-numeric';
                td.textContent = formatEVNCell(c.key, row[c.key]);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
    }

    function formatEVNCell(key, val) {
        if (val === null || val === undefined) return '--';
        if (key === 'timestamp') return formatTimestamp(val);
        if (key === 'power_factor') return parseFloat(val).toFixed(3);
        if (key === 'power_total' || key === 'current_avg' || key === 'voltage_LN_avg') return parseFloat(val).toFixed(2);
        if (key.startsWith('energy_')) return parseFloat(val).toFixed(4);
        return val;
    }

    function updateEVNPagination(pagination) {
        evnPage       = pagination.page;
        evnTotalPages = pagination.totalPages;
        document.getElementById('evn-current-page').textContent = evnPage;
        document.getElementById('evn-total-pages').textContent  = evnTotalPages;
        document.getElementById('evn-total-rows').textContent   = pagination.totalRows;
        document.getElementById('evn-btn-first').disabled = evnPage === 1;
        document.getElementById('evn-btn-prev').disabled  = evnPage === 1;
        document.getElementById('evn-btn-next').disabled  = evnPage === evnTotalPages;
        document.getElementById('evn-btn-last').disabled  = evnPage === evnTotalPages;
        document.getElementById('evn-table-pagination').style.display = 'flex';
    }

    function goEVNPage(page) {
        if (page >= 1 && page <= evnTotalPages && page !== evnPage) {
            evnPage = page;
            loadEVNTable();
        }
    }

    async function exportEVNExcel() {
        try {
            const params = new URLSearchParams({
                dateFrom: evnFilters.dateFrom,
                dateTo:   evnFilters.dateTo,
                timeFrom: evnFilters.timeFrom,
                timeTo:   evnFilters.timeTo,
                page: 1,
                pageSize: 100000
            });
            const result = await electricityApi.getReportEvnHistory(Object.fromEntries(new URLSearchParams(params)));
            if (!result.data || result.data.length === 0) { alert('No EVN data to export'); return; }

            const ws_data = [
                EVN_COLUMNS.map(c => c.label),
                ...result.data.map(row => EVN_COLUMNS.map(c => formatEVNCell(c.key, row[c.key])))
            ];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);
            ws['!cols'] = EVN_COLUMNS.map(c => ({ wch: Math.min(c.label.length + 4, 30) }));
            XLSX.utils.book_append_sheet(wb, ws, 'EVN Meter Data');
            XLSX.writeFile(wb, `evn_report_${evnFilters.dateFrom}_${evnFilters.dateTo}.xlsx`);
        } catch (err) {
            console.error('exportEVNExcel error:', err);
            alert('Failed to export: ' + err.message);
        }
    }

})();
