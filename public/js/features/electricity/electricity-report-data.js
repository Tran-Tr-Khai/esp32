import { createElectricityApiClient } from './electricity-api-client.js';

export function createElectricityReportDataModule({
    api = createElectricityApiClient(),
    root = document
} = {}) {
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
    let tableSource = 'evn';
    let evnPage = 1;
    let evnTotalPages = 1;
    let evnFilters = { dateFrom: '', dateTo: '', timeFrom: '00:00', timeTo: '23:59' };
    const evnPageSize = 50;
    let started = false;
    let evnInitialized = false;

    function getEl(id) {
        if (root === document) {
            return document.getElementById(id);
        }
        return root.querySelector(`#${id}`);
    }

    function formatColumnName(col) {
        return col
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (l) => l.toUpperCase());
    }

    function getColumnClass(col) {
        if (col === 'timestamp') return 'col-timestamp';
        if (col === 'pm_location') return 'col-location';
        if (col === 'pm_name') return 'col-name';
        if (col.includes('power') || col.includes('current') || col.includes('voltage') || col.includes('energy')) {
            return 'col-numeric';
        }
        return '';
    }

    function formatCellValue(col, value) {
        if (value === null || value === undefined) return '--';
        if (col === 'timestamp') return formatTimestamp(value);
        if (col === 'power_factor') return parseFloat(value).toFixed(3);
        if (col.includes('power') || col.includes('current') || col.includes('voltage')) {
            return parseFloat(value).toFixed(2);
        }
        if (col.includes('energy')) {
            return parseFloat(value).toFixed(4);
        }
        return value;
    }

    function formatEVNCell(key, val) {
        if (val === null || val === undefined) return '--';
        if (key === 'timestamp') return formatTimestamp(val);
        if (key === 'power_factor') return parseFloat(val).toFixed(3);
        if (key === 'power_total' || key === 'current_avg' || key === 'voltage_LN_avg') return parseFloat(val).toFixed(2);
        if (key.startsWith('energy_')) return parseFloat(val).toFixed(4);
        return val;
    }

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

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    function initTableTabs() {
        getEl('tab-iot')?.addEventListener('click', () => switchTableSource('iot'));
        getEl('tab-evn')?.addEventListener('click', () => switchTableSource('evn'));
    }

    const TAB_ACTIVE_STYLE = 'background:#fff3e0; border:1px solid #FFA726; color:#e65100; font-weight:600;';
    const TAB_INACTIVE_STYLE = 'background:#fff; border:1px solid #dee2e6; color:#6c757d; font-weight:normal;';

    function switchTableSource(source) {
        if (tableSource === source) return;
        tableSource = source;

        const iotBtn = getEl('tab-iot');
        const evnBtn = getEl('tab-evn');
        iotBtn?.setAttribute('style', `font-size:13px; padding:5px 14px; ${source === 'iot' ? TAB_ACTIVE_STYLE : TAB_INACTIVE_STYLE}`);
        evnBtn?.setAttribute('style', `font-size:13px; padding:5px 14px; ${source === 'evn' ? TAB_ACTIVE_STYLE : TAB_INACTIVE_STYLE}`);

        const iotFilters = getEl('filters-iot');
        const evnFilters = getEl('filters-evn');
        const tableContent = getEl('table-content');
        const evnTableContent = getEl('evn-table-content');
        if (iotFilters) iotFilters.style.display = source === 'iot' ? '' : 'none';
        if (evnFilters) evnFilters.style.display = source === 'evn' ? '' : 'none';
        if (tableContent) tableContent.style.display = 'none';
        if (evnTableContent) evnTableContent.style.display = 'none';

        if (source === 'iot') {
            currentPage = 1;
            loadTableData();
        } else {
            evnPage = 1;
            loadEVNTable();
        }
    }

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

        const dateFrom = getEl('filter-date-from');
        const dateTo = getEl('filter-date-to');
        if (dateFrom) dateFrom.value = currentFilters.dateFrom;
        if (dateTo) dateTo.value = currentFilters.dateTo;

        flatpickr('#filter-date-from', {
            dateFormat: 'Y-m-d',
            maxDate: 'today',
            onChange: (_selectedDates, dateStr) => {
                currentFilters.dateFrom = dateStr;
            }
        });

        flatpickr('#filter-date-to', {
            dateFormat: 'Y-m-d',
            maxDate: 'today',
            onChange: (_selectedDates, dateStr) => {
                currentFilters.dateTo = dateStr;
            }
        });
    }

    async function loadLocationFilter() {
        try {
            const data = await api.getPmLocations();
            const select = getEl('filter-location');
            if (!select) return;

            select.innerHTML = '<option value="">All Locations</option>';
            (data.locations || []).forEach((loc) => {
                if (!String(loc || '').includes('EVN')) {
                    const option = document.createElement('option');
                    option.value = loc;
                    option.textContent = loc;
                    select.appendChild(option);
                }
            });
        } catch (error) {
            console.error('Error loading location filter:', error);
        }
    }

    async function loadNameFilter() {
        try {
            const select = getEl('filter-name');
            if (!select) return;

            const location = getEl('filter-location')?.value || '';
            const data = await api.getPmDevices(location || null);

            select.innerHTML = '<option value="">All Names</option>';
            if (Array.isArray(data.devices)) {
                data.devices.forEach((d) => {
                    const option = document.createElement('option');
                    option.value = d.name || d.pm_name || '';
                    option.textContent = d.name || d.pm_name || option.value;
                    select.appendChild(option);
                });
            }

            currentFilters.name = '';
            select.value = '';
        } catch (error) {
            console.error('Error loading name filter:', error);
        }
    }

    function setupEventListeners() {
        getEl('filter-time-from')?.addEventListener('change', (e) => {
            currentFilters.timeFrom = e.target.value;
        });
        getEl('filter-time-to')?.addEventListener('change', (e) => {
            currentFilters.timeTo = e.target.value;
        });
        getEl('filter-location')?.addEventListener('change', (e) => {
            currentFilters.location = e.target.value;
            loadNameFilter();
        });
        getEl('filter-name')?.addEventListener('change', (e) => {
            currentFilters.name = e.target.value;
        });

        getEl('btn-apply-filter')?.addEventListener('click', () => {
            currentPage = 1;
            loadTableData();
        });
        getEl('btn-export-excel')?.addEventListener('click', exportToExcel);

        getEl('btn-first-page')?.addEventListener('click', () => goToPage(1));
        getEl('btn-prev-page')?.addEventListener('click', () => goToPage(currentPage - 1));
        getEl('btn-next-page')?.addEventListener('click', () => goToPage(currentPage + 1));
        getEl('btn-last-page')?.addEventListener('click', () => goToPage(totalPages));
    }

    async function loadTableData() {
        const tableLoading = getEl('table-loading');
        const tableContent = getEl('table-content');
        if (!tableLoading || !tableContent) return;

        try {
            tableLoading.style.display = 'block';
            tableContent.style.display = 'none';

            const params = new URLSearchParams({
                dateFrom: currentFilters.dateFrom,
                dateTo: currentFilters.dateTo,
                timeFrom: currentFilters.timeFrom,
                timeTo: currentFilters.timeTo,
                page: currentPage,
                pageSize
            });
            if (currentFilters.location) params.append('location', currentFilters.location);
            if (currentFilters.name) params.append('name', currentFilters.name);

            const result = await api.getReportDetailedHistory(Object.fromEntries(new URLSearchParams(params)));

            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';
            if (result.data && result.data.length > 0) {
                renderTable(result.data);
                updatePagination(result.pagination);
            } else {
                showNoData();
            }
        } catch (error) {
            console.error('Error loading table data:', error);
            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';
            showError('Failed to load table data: ' + error.message);
        }
    }

    function renderTable(data) {
        if (!data.length) {
            showNoData();
            return;
        }
        const firstRow = data[0];
        tableColumns = Object.keys(firstRow);

        const headerRow = getEl('table-headers');
        const tableBody = getEl('table-body');
        if (!headerRow || !tableBody) return;

        headerRow.innerHTML = '';
        tableColumns.forEach((col) => {
            const th = document.createElement('th');
            th.textContent = formatColumnName(col);
            headerRow.appendChild(th);
        });

        tableBody.innerHTML = '';
        data.forEach((row) => {
            const tr = document.createElement('tr');
            tableColumns.forEach((col) => {
                const td = document.createElement('td');
                td.className = getColumnClass(col);
                td.textContent = formatCellValue(col, row[col]);
                tr.appendChild(td);
            });
            tableBody.appendChild(tr);
        });
    }

    function updatePagination(pagination) {
        currentPage = pagination.page;
        totalPages = pagination.totalPages;
        totalRows = pagination.totalRows;

        getEl('current-page') && (getEl('current-page').textContent = currentPage);
        getEl('total-pages') && (getEl('total-pages').textContent = totalPages);
        getEl('total-rows') && (getEl('total-rows').textContent = totalRows);

        getEl('btn-first-page') && (getEl('btn-first-page').disabled = currentPage === 1);
        getEl('btn-prev-page') && (getEl('btn-prev-page').disabled = currentPage === 1);
        getEl('btn-next-page') && (getEl('btn-next-page').disabled = currentPage === totalPages);
        getEl('btn-last-page') && (getEl('btn-last-page').disabled = currentPage === totalPages);
        getEl('table-pagination') && (getEl('table-pagination').style.display = 'flex');
    }

    function goToPage(page) {
        if (page >= 1 && page <= totalPages && page !== currentPage) {
            currentPage = page;
            loadTableData();
        }
    }

    async function exportToExcel() {
        try {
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

            const result = await api.getReportDetailedHistory(Object.fromEntries(new URLSearchParams(params)));
            if (!result.data || result.data.length === 0) {
                alert('No data to export');
                return;
            }

            const allData = result.data;
            const columns = Object.keys(allData[0]);
            const ws_data = [
                columns.map(formatColumnName),
                ...allData.map((row) => columns.map((col) => formatCellValue(col, row[col])))
            ];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);
            const colWidths = columns.map((col) => {
                const maxLen = Math.max(
                    formatColumnName(col).length,
                    ...allData.slice(0, 100).map((row) => String(formatCellValue(col, row[col])).length)
                );
                return { wch: Math.min(maxLen + 2, 50) };
            });
            ws['!cols'] = colWidths;
            XLSX.utils.book_append_sheet(wb, ws, 'Power Meter Data');
            XLSX.writeFile(wb, `pm_report_${currentFilters.dateFrom}_${currentFilters.dateTo}.xlsx`);
        } catch (error) {
            console.error('Error exporting Excel:', error);
            alert('Failed to export Excel: ' + error.message);
        }
    }

    function showNoData() {
        const tableBody = getEl('table-body');
        const colCount = tableColumns.length || 10;
        if (tableBody) {
            tableBody.innerHTML = `<tr><td colspan="${colCount}" class="no-data">No data found for selected filters</td></tr>`;
        }
        getEl('table-pagination') && (getEl('table-pagination').style.display = 'none');
    }

    function showError(message) {
        const tableBody = getEl('table-body');
        const colCount = tableColumns.length || 10;
        if (tableBody) {
            tableBody.innerHTML = `<tr><td colspan="${colCount}" class="no-data" style="color: red;">${escapeHtml(message)}</td></tr>`;
        }
        getEl('table-pagination') && (getEl('table-pagination').style.display = 'none');
    }

    const EVN_COLUMNS = [
        { key: 'timestamp', label: 'Timestamp' },
        { key: 'power_total', label: 'Power Total (kW)' },
        { key: 'current_avg', label: 'Current Avg (A)' },
        { key: 'voltage_LN_avg', label: 'Voltage LN Avg (V)' },
        { key: 'power_factor', label: 'Power Factor' },
        { key: 'energy_kWh', label: 'Energy kWh' },
        { key: 'energy_bt', label: 'Energy Off-Peak' },
        { key: 'energy_cd', label: 'Energy Normal' },
        { key: 'energy_td', label: 'Energy Peak' }
    ];

    function initEVNTable() {
        if (evnInitialized) return;
        evnInitialized = true;

        const today = new Date();
        const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        evnFilters.dateFrom = fmt(today);
        evnFilters.dateTo = fmt(today);
        getEl('evn-date-from') && (getEl('evn-date-from').value = evnFilters.dateFrom);
        getEl('evn-date-to') && (getEl('evn-date-to').value = evnFilters.dateTo);

        getEl('evn-date-from')?.addEventListener('change', (e) => { evnFilters.dateFrom = e.target.value; });
        getEl('evn-date-to')?.addEventListener('change', (e) => { evnFilters.dateTo = e.target.value; });
        getEl('evn-time-from')?.addEventListener('change', (e) => { evnFilters.timeFrom = e.target.value; });
        getEl('evn-time-to')?.addEventListener('change', (e) => { evnFilters.timeTo = e.target.value; });

        getEl('btn-evn-apply')?.addEventListener('click', () => { evnPage = 1; loadEVNTable(); });
        getEl('btn-evn-export')?.addEventListener('click', exportEVNExcel);

        getEl('evn-btn-first')?.addEventListener('click', () => goEVNPage(1));
        getEl('evn-btn-prev')?.addEventListener('click', () => goEVNPage(evnPage - 1));
        getEl('evn-btn-next')?.addEventListener('click', () => goEVNPage(evnPage + 1));
        getEl('evn-btn-last')?.addEventListener('click', () => goEVNPage(evnTotalPages));

        const headerRow = getEl('evn-table-headers');
        if (headerRow && !headerRow.children.length) {
            EVN_COLUMNS.forEach((column) => {
                const th = document.createElement('th');
                th.textContent = column.label;
                headerRow.appendChild(th);
            });
        }

        loadEVNTable();
    }

    async function loadEVNTable() {
        const loading = getEl('table-loading');
        const content = getEl('evn-table-content');
        const body = getEl('evn-table-body');
        if (!loading || !content || !body) return;

        loading.style.display = 'block';
        content.style.display = 'none';
        try {
            const params = new URLSearchParams({
                dateFrom: evnFilters.dateFrom,
                dateTo: evnFilters.dateTo,
                timeFrom: evnFilters.timeFrom,
                timeTo: evnFilters.timeTo,
                page: evnPage,
                pageSize: evnPageSize
            });
            const result = await api.getReportEvnHistory(Object.fromEntries(new URLSearchParams(params)));
            loading.style.display = 'none';
            content.style.display = 'block';
            if (result.data && result.data.length > 0) {
                renderEVNTable(result.data);
                updateEVNPagination(result.pagination);
            } else {
                body.innerHTML = `<tr><td colspan="${EVN_COLUMNS.length}" class="no-data">No EVN data found for selected filters</td></tr>`;
                getEl('evn-table-pagination') && (getEl('evn-table-pagination').style.display = 'none');
            }
        } catch (error) {
            console.error('loadEVNTable error:', error);
            loading.style.display = 'none';
            content.style.display = 'block';
            body.innerHTML = `<tr><td colspan="${EVN_COLUMNS.length}" class="no-data" style="color:red;">Failed to load EVN data</td></tr>`;
        }
    }

    function renderEVNTable(data) {
        const tbody = getEl('evn-table-body');
        if (!tbody) return;
        tbody.innerHTML = '';
        data.forEach((row) => {
            const tr = document.createElement('tr');
            EVN_COLUMNS.forEach((column) => {
                const td = document.createElement('td');
                td.className = column.key === 'timestamp' ? 'col-timestamp' : 'col-numeric';
                td.textContent = formatEVNCell(column.key, row[column.key]);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
    }

    function updateEVNPagination(pagination) {
        evnPage = pagination.page;
        evnTotalPages = pagination.totalPages;
        getEl('evn-current-page') && (getEl('evn-current-page').textContent = evnPage);
        getEl('evn-total-pages') && (getEl('evn-total-pages').textContent = evnTotalPages);
        getEl('evn-total-rows') && (getEl('evn-total-rows').textContent = pagination.totalRows);
        getEl('evn-btn-first') && (getEl('evn-btn-first').disabled = evnPage === 1);
        getEl('evn-btn-prev') && (getEl('evn-btn-prev').disabled = evnPage === 1);
        getEl('evn-btn-next') && (getEl('evn-btn-next').disabled = evnPage === evnTotalPages);
        getEl('evn-btn-last') && (getEl('evn-btn-last').disabled = evnPage === evnTotalPages);
        getEl('evn-table-pagination') && (getEl('evn-table-pagination').style.display = 'flex');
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
                dateTo: evnFilters.dateTo,
                timeFrom: evnFilters.timeFrom,
                timeTo: evnFilters.timeTo,
                page: 1,
                pageSize: 100000
            });
            const result = await api.getReportEvnHistory(Object.fromEntries(new URLSearchParams(params)));
            if (!result.data || result.data.length === 0) {
                alert('No EVN data to export');
                return;
            }

            const ws_data = [
                EVN_COLUMNS.map((column) => column.label),
                ...result.data.map((row) => EVN_COLUMNS.map((column) => formatEVNCell(column.key, row[column.key])))
            ];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);
            ws['!cols'] = EVN_COLUMNS.map((column) => ({ wch: Math.min(column.label.length + 4, 30) }));
            XLSX.utils.book_append_sheet(wb, ws, 'EVN Meter Data');
            XLSX.writeFile(wb, `evn_report_${evnFilters.dateFrom}_${evnFilters.dateTo}.xlsx`);
        } catch (error) {
            console.error('exportEVNExcel error:', error);
            alert('Failed to export: ' + error.message);
        }
    }

    function activate() {
        if (!started) {
            start();
        }
        if (!evnInitialized) {
            initEVNTable();
        }
    }

    function start() {
        if (started) return;
        started = true;
        initializeDatePickers();
        initTableTabs();
        loadLocationFilter();
        loadNameFilter();
        setupEventListeners();
    }

    function setVisible(isVisible) {
        if (isVisible) {
            activate();
        }
    }

    return {
        start,
        activate,
        setVisible
    };
}
