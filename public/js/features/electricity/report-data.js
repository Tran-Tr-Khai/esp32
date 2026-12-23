import { pushFilters } from '../../core/url-state.js';
import { createElectricityApiClient, getElectricitySourceForLocation } from './api-client.js';
import { toLocalDateKey } from '../../core/date-formatters.js';
import { formatMeterCellValue } from './report-transformers.js';

const t = (value) => window.AppI18n?.t?.(value) || value;

const METER_COLUMNS = [
    'timestamp',
    'pm_name',
    'pm_location',
    'power_total',
    'power_A',
    'power_B',
    'power_C',
    'current_A',
    'current_B',
    'current_C',
    'current_avg',
    'voltage_AB',
    'voltage_BC',
    'voltage_CA',
    'voltage_LL_avg',
    'voltage_AN',
    'voltage_BN',
    'voltage_CN',
    'voltage_LN_avg',
    'power_factor',
    'energy_kWh'
];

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
    let tableColumns = [...METER_COLUMNS];
    let tableSource;
    let filterVersion = 0;
    let evnPage = 1;
    let evnTotalPages = 1;
    let evnFilters = { dateFrom: '', dateTo: '', timeFrom: '00:00', timeTo: '23:59' };
    const evnPageSize = 50;
    let started = false;
    let evnInitialized = false;
    let locationsReady;
    let meterInitialized = false;
    let namesVersion = 0;
    let tableLoadToken = 0;
    let evnLoadToken = 0;

    function getEl(id) {
        if (root === document) {
            return document.getElementById(id);
        }
        return root.querySelector(`#${id}`);
    }

    function formatColumnName(col) {
        return col.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
    }

    function renderMeterTableHeaders(columns = tableColumns) {
        const headerRow = getEl('table-headers');
        if (!headerRow) return;

        headerRow.replaceChildren();
        columns.forEach((column) => {
            const th = document.createElement('th');
            th.textContent = formatColumnName(column);
            headerRow.appendChild(th);
        });
    }

    function getColumnClass(col) {
        if (col === 'timestamp') return 'col-timestamp';
        if (col === 'pm_location') return 'col-location';
        if (col === 'pm_name') return 'col-name';
        if (
            col.includes('power') ||
            col.includes('current') ||
            col.includes('voltage') ||
            col.includes('energy')
        ) {
            return 'col-numeric';
        }
        return '';
    }

    function createOption(value, label) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
    }

    function normalizePagination(pagination, fallbackPage) {
        const page = Math.max(1, Number(pagination?.page) || fallbackPage);
        const totalPages = Math.max(page, Number(pagination?.totalPages) || 1);
        return {
            page,
            totalPages,
            totalRows: Math.max(0, Number(pagination?.totalRows) || 0)
        };
    }

    async function fetchAllPages(fetchPage, filters, pageSize = 500) {
        const firstPage = await fetchPage({ ...filters, page: 1, pageSize });
        const rows = Array.isArray(firstPage?.data) ? [...firstPage.data] : [];
        const totalPages = Math.max(1, Number(firstPage?.pagination?.totalPages) || 1);

        for (let firstPageNumber = 2; firstPageNumber <= totalPages; firstPageNumber += 4) {
            const pageNumbers = Array.from(
                { length: Math.min(4, totalPages - firstPageNumber + 1) },
                (_, index) => firstPageNumber + index
            );
            const responses = await Promise.all(
                pageNumbers.map((page) => fetchPage({ ...filters, page, pageSize }))
            );
            responses.forEach((response) => {
                if (Array.isArray(response?.data)) rows.push(...response.data);
            });
        }
        return rows;
    }

    function renderTableMessage(tableBody, columnCount, message, { isError = false } = {}) {
        if (!tableBody) return;

        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = columnCount;
        cell.className = 'no-data mro-table-empty-cell';
        cell.textContent = message;
        if (isError) cell.style.color = 'red';
        row.appendChild(cell);
        tableBody.replaceChildren(row);
    }

    function initTableTabs() {
        getEl('tab-iot')?.addEventListener('click', () => switchTableSource('iot'));
        getEl('tab-evn')?.addEventListener('click', () => switchTableSource('evn'));
    }

    function saveHistoryFilters() {
        const filters = tableSource === 'iot' ? currentFilters : evnFilters;
        pushFilters({
            source: tableSource, from: filters.dateFrom, to: filters.dateTo,
            start: filters.timeFrom, end: filters.timeTo,
            location: filters.location, name: filters.name
        });
    }

    function restorePeriod(url, filters, prefix) {
        const today = toLocalDateKey();
        const from = url.date('from', today);
        const to = url.date('to', today);
        const valid = from <= to && to <= today;
        filters.dateFrom = valid ? from : today;
        filters.dateTo = valid ? to : today;
        for (const side of ['From', 'To']) {
            const id = prefix + '-date-' + side.toLowerCase();
            const input = getEl(id);
            const date = filters['date' + side];
            if (input._flatpickr) input._flatpickr.setDate(date, false);
            else input.value = date;
            const time = getEl(prefix + '-time-' + side.toLowerCase());
            const isStart = side === 'From';
            time.value = url.time(isStart ? 'start' : 'end', isStart ? '00:00' : '23:59');
            filters['time' + side] = time.value;
        }
    }

    async function switchTableSource(source, url) {
        if (!url && tableSource === source) return;
        const version = ++filterVersion;
        tableSource = source;
        ++tableLoadToken;
        ++evnLoadToken;

        const iotBtn = getEl('tab-iot');
        const evnBtn = getEl('tab-evn');
        iotBtn?.classList.toggle('is-active', source === 'iot');
        evnBtn?.classList.toggle('is-active', source === 'evn');
        iotBtn?.setAttribute('aria-selected', String(source === 'iot'));
        evnBtn?.setAttribute('aria-selected', String(source === 'evn'));

        const iotFilters = getEl('filters-iot');
        const evnFilters = getEl('filters-evn');
        const tableContent = getEl('table-content');
        const evnTableContent = getEl('evn-table-content');
        if (iotFilters) iotFilters.style.display = source === 'iot' ? '' : 'none';
        if (evnFilters) evnFilters.style.display = source === 'evn' ? '' : 'none';
        if (tableContent) tableContent.style.display = 'none';
        if (evnTableContent) evnTableContent.style.display = 'none';

        if (source === 'iot') {
            if (!meterInitialized) {
                meterInitialized = true;
                renderMeterTableHeaders();
                initializeDatePickers();
                setupEventListeners();
            }
            locationsReady ??= loadLocationFilter();
            await locationsReady;
            if (version !== filterVersion) return;
            if (url) {
                restorePeriod(url, currentFilters, 'filter');
                currentFilters.location = url.select('location', getEl('filter-location'), '');
            } else saveHistoryFilters();
            const name = currentFilters.name;
            await loadNameFilter();
            if (version !== filterVersion) return;
            const select = getEl('filter-name');
            if (url) url.select('name', select, '');
            else select.value = name;
            currentFilters.name = select.value;
            currentPage = 1;
            loadTableData();
        } else {
            initEVNTable();
            if (url) restorePeriod(url, evnFilters, 'evn');
            else saveHistoryFilters();
            evnPage = 1;
            loadEVNTable();
        }
    }

    function initializeDatePickers() {
        const today = toLocalDateKey();
        currentFilters.dateFrom = today;
        currentFilters.dateTo = today;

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
            const data = await api.meters.locations();
            const select = getEl('filter-location');
            if (!select) return;

            select.replaceChildren(createOption('', 'All Locations'));
            (data.locations || []).forEach((loc) => {
                if (getElectricitySourceForLocation(loc) !== 'evn') {
                    const option = document.createElement('option');
                    option.value = loc;
                    option.textContent = loc;
                    select.appendChild(option);
                }
            });
        } catch (error) {
            locationsReady = null;
            console.error('Error loading location filter:', error);
        }
    }

    async function loadNameFilter() {
        const version = ++namesVersion;
        try {
            const select = getEl('filter-name');
            if (!select) return;

            const location = getEl('filter-location')?.value || '';
            const data = await api.meters.list(location || null);
            if (version !== namesVersion) return;

            select.replaceChildren(createOption('', 'All Names'));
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
            currentFilters.name = '';
            getEl('filter-name').value = '';
            loadNameFilter();
        });
        getEl('filter-name')?.addEventListener('change', (e) => {
            currentFilters.name = e.target.value;
        });

        getEl('btn-apply-filter')?.addEventListener('click', () => {
            saveHistoryFilters();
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

        const loadToken = ++tableLoadToken;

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

            const result = await api.reports.meterHistory(Object.fromEntries(params));
            if (loadToken !== tableLoadToken) return;

            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';
            const rows = Array.isArray(result?.data) ? result.data : [];
            if (rows.length > 0) {
                renderTable(rows);
                updatePagination(result?.pagination);
            } else {
                showNoData();
            }
        } catch (error) {
            if (loadToken !== tableLoadToken) return;
            console.error('Error loading table data:', error);
            tableLoading.style.display = 'none';
            tableContent.style.display = 'block';
            showError(`${t('Failed to load table data')}: ${error.message}`);
        }
    }

    function renderTable(data) {
        if (!data.length) {
            showNoData();
            return;
        }
        const firstRow = data[0];
        tableColumns = Object.keys(firstRow);

        const tableBody = getEl('table-body');
        if (!tableBody) return;

        renderMeterTableHeaders(tableColumns);

        tableBody.replaceChildren();
        data.forEach((row) => {
            const tr = document.createElement('tr');
            tableColumns.forEach((col) => {
                const td = document.createElement('td');
                td.className = getColumnClass(col);
                td.textContent = formatMeterCellValue(col, row[col]);
                tr.appendChild(td);
            });
            tableBody.appendChild(tr);
        });
    }

    function updatePagination(pagination) {
        const normalized = normalizePagination(pagination, currentPage);
        currentPage = normalized.page;
        totalPages = normalized.totalPages;
        totalRows = normalized.totalRows;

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
            const filters = {
                dateFrom: currentFilters.dateFrom,
                dateTo: currentFilters.dateTo,
                timeFrom: currentFilters.timeFrom,
                timeTo: currentFilters.timeTo,
                ...(currentFilters.location ? { location: currentFilters.location } : {}),
                ...(currentFilters.name ? { name: currentFilters.name } : {})
            };

            const allData = await fetchAllPages(
                (params) => api.reports.meterHistory(params),
                filters
            );
            if (!allData.length) {
                alert(t('No data to export'));
                return;
            }

            const columns = Object.keys(allData[0]);
            const ws_data = [
                columns.map(formatColumnName),
                ...allData.map((row) => columns.map((col) => formatMeterCellValue(col, row[col])))
            ];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);
            const colWidths = columns.map((col) => {
                const maxLen = Math.max(
                    formatColumnName(col).length,
                    ...allData
                        .slice(0, 100)
                        .map((row) => String(formatMeterCellValue(col, row[col])).length)
                );
                return { wch: Math.min(maxLen + 2, 50) };
            });
            ws['!cols'] = colWidths;
            XLSX.utils.book_append_sheet(wb, ws, 'Power Meter Data');
            XLSX.writeFile(
                wb,
                `pm_report_${currentFilters.dateFrom}_${currentFilters.dateTo}.xlsx`
            );
        } catch (error) {
            console.error('Error exporting Excel:', error);
            alert(`${t('Failed to export Excel')}: ${error.message}`);
        }
    }

    function showNoData() {
        const tableBody = getEl('table-body');
        const colCount = tableColumns.length || 10;
        if (tableBody) {
            renderTableMessage(tableBody, colCount, t('No data found for selected filters'));
        }
        getEl('table-pagination') && (getEl('table-pagination').style.display = 'none');
    }

    function showError(message) {
        const tableBody = getEl('table-body');
        const colCount = tableColumns.length || 10;
        if (tableBody) {
            renderTableMessage(tableBody, colCount, message, { isError: true });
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

        const today = toLocalDateKey();
        evnFilters.dateFrom = today;
        evnFilters.dateTo = today;
        getEl('evn-date-from') && (getEl('evn-date-from').value = evnFilters.dateFrom);
        getEl('evn-date-to') && (getEl('evn-date-to').value = evnFilters.dateTo);

        getEl('evn-date-from')?.addEventListener('change', (e) => {
            evnFilters.dateFrom = e.target.value;
        });
        getEl('evn-date-to')?.addEventListener('change', (e) => {
            evnFilters.dateTo = e.target.value;
        });
        getEl('evn-time-from')?.addEventListener('change', (e) => {
            evnFilters.timeFrom = e.target.value;
        });
        getEl('evn-time-to')?.addEventListener('change', (e) => {
            evnFilters.timeTo = e.target.value;
        });

        getEl('btn-evn-apply')?.addEventListener('click', () => {
            saveHistoryFilters();
            evnPage = 1;
            loadEVNTable();
        });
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

    }

    async function loadEVNTable() {
        const loading = getEl('table-loading');
        const content = getEl('evn-table-content');
        const body = getEl('evn-table-body');
        if (!loading || !content || !body) return;

        const loadToken = ++evnLoadToken;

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
            const result = await api.reports.evnHistory(Object.fromEntries(params));
            if (loadToken !== evnLoadToken) return;
            loading.style.display = 'none';
            content.style.display = 'block';
            const rows = Array.isArray(result?.data) ? result.data : [];
            if (rows.length > 0) {
                renderEVNTable(rows);
                updateEVNPagination(result?.pagination);
            } else {
                renderTableMessage(
                    body,
                    EVN_COLUMNS.length,
                    t('No EVN data found for selected filters')
                );
                getEl('evn-table-pagination') &&
                    (getEl('evn-table-pagination').style.display = 'none');
            }
        } catch (error) {
            if (loadToken !== evnLoadToken) return;
            console.error('loadEVNTable error:', error);
            loading.style.display = 'none';
            content.style.display = 'block';
            renderTableMessage(body, EVN_COLUMNS.length, t('Failed to load EVN data'), {
                isError: true
            });
        }
    }

    function renderEVNTable(data) {
        const tbody = getEl('evn-table-body');
        if (!tbody) return;
        tbody.replaceChildren();
        data.forEach((row) => {
            const tr = document.createElement('tr');
            EVN_COLUMNS.forEach((column) => {
                const td = document.createElement('td');
                td.className = column.key === 'timestamp' ? 'col-timestamp' : 'col-numeric';
                td.textContent = formatMeterCellValue(column.key, row[column.key]);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
    }

    function updateEVNPagination(pagination) {
        const normalized = normalizePagination(pagination, evnPage);
        evnPage = normalized.page;
        evnTotalPages = normalized.totalPages;
        getEl('evn-current-page') && (getEl('evn-current-page').textContent = evnPage);
        getEl('evn-total-pages') && (getEl('evn-total-pages').textContent = evnTotalPages);
        getEl('evn-total-rows') && (getEl('evn-total-rows').textContent = normalized.totalRows);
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
            const filters = {
                dateFrom: evnFilters.dateFrom,
                dateTo: evnFilters.dateTo,
                timeFrom: evnFilters.timeFrom,
                timeTo: evnFilters.timeTo
            };
            const allData = await fetchAllPages(
                (params) => api.reports.evnHistory(params),
                filters
            );
            if (!allData.length) {
                alert(t('No EVN data to export'));
                return;
            }

            const ws_data = [
                EVN_COLUMNS.map((column) => column.label),
                ...allData.map((row) =>
                    EVN_COLUMNS.map((column) => formatMeterCellValue(column.key, row[column.key]))
                )
            ];
            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.aoa_to_sheet(ws_data);
            ws['!cols'] = EVN_COLUMNS.map((column) => ({
                wch: Math.min(column.label.length + 4, 30)
            }));
            XLSX.utils.book_append_sheet(wb, ws, 'EVN Meter Data');
            XLSX.writeFile(wb, `evn_report_${evnFilters.dateFrom}_${evnFilters.dateTo}.xlsx`);
        } catch (error) {
            console.error('exportEVNExcel error:', error);
            alert(`${t('Failed to export')}: ${error.message}`);
        }
    }

    function activate(url) {
        start();
        return switchTableSource(url.choice('source', ['iot'], 'evn'), url);
    }

    function start() {
        if (started) return;
        started = true;
        initTableTabs();
    }

    return { activate };
}
