/**
 * Water Report & Analytics - Frontend Controller
 */
(function () {
    'use strict';

    // ── Config ──────────────────────────────────────────────────────────────
    const API = {
        locationsSummary: '/water/api/report/all_locations_summary',
        yearlySummary:    '/water/api/report/yearly_summary',
        locations:        '/water/api/report/locations',
        dailyVolume:      '/water/api/report/daily_volume',
        monthlyVolume:    '/water/api/report/monthly_volume'
    };

    const COLORS = [
        '#4d9989', '#e69f44', '#4f90c9', '#a35f8f', '#80d35af8',
        '#a83838', '#4a6a82', '#9a7028', '#246c64', '#6e3838'
    ];

    // Name of the VSIP (source) location — must match the fm_location value in DB
    const VSIP_LOCATION = 'Total';

    // Manual offsets (m³) for meters installed mid-year that have no prior-year baseline.
    // Represents invoiced consumption BEFORE data collection started (Jan–Mar 2026).
    // Key = exact fm_location value in the database.
    const YEAR_OFFSETS = {
        'Total':   30465,   // VSIP
        'General': 2868     // ← verify this key matches the exact DB location name
    };

    const MONTH_NAMES = [
        'January','February','March','April','May','June',
        'July','August','September','October','November','December'
    ];

    // ── State ────────────────────────────────────────────────────────────────
    const state = {
        month: new Date().getMonth() + 1,
        year:  new Date().getFullYear(),
        locations: ['all'],
        viewMode: 'daily',
        colorMap: {},
        chart: null
    };

    // ── Bootstrap ────────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', async () => {
        initFilters();
        bindEvents();
        await Promise.all([loadCards(), loadLocationFilter()]);
        await loadChart();
    });

    // ── Filter Initialization ──────────────────────────────────────────────
    function initFilters() {
        const monthEl = document.getElementById('filter-month');
        if (monthEl) monthEl.value = state.month;

        const yearEl = document.getElementById('filter-year');
        if (yearEl) {
            const cur = state.year;
            let html = '';
            for (let y = cur + 1; y >= cur - 5; y--) {
                html += `<option value="${y}"${y === cur ? ' selected' : ''}>${y}</option>`;
            }
            yearEl.innerHTML = html;
        }
    }

    // ── Event Binding ─────────────────────────────────────────────────────
    function bindEvents() {
        el('refresh-all-cards')?.addEventListener('click', loadCards);

        el('filter-month')?.addEventListener('change', async () => {
            state.month = parseInt(el('filter-month').value);
            await Promise.all([loadCards(), loadChart()]);
        });

        el('filter-year')?.addEventListener('change', async () => {
            state.year = parseInt(el('filter-year').value);
            await Promise.all([loadCards(), loadChart()]);
        });

        el('filter-location')?.addEventListener('change', async (e) => {
            const v = e.target.value;
            state.locations = (v === 'all' || !v) ? ['all'] : [v];
            await loadChart();
        });

        el('btn-daily-view')?.addEventListener('click',   () => setViewMode('daily'));
        el('btn-monthly-view')?.addEventListener('click', () => setViewMode('monthly'));
    }

    function setViewMode(mode) {
        state.viewMode = mode;
        el('btn-daily-view')?.classList.toggle('active', mode === 'daily');
        el('btn-monthly-view')?.classList.toggle('active', mode === 'monthly');
        const titleEl = el('chart-title');
        if (titleEl) titleEl.textContent = mode === 'daily' ? 'Daily water usage' : 'Monthly water usage';
        loadChart();
    }

    // ── Cards ────────────────────────────────────────────────────────────────
    async function loadCards() {
        const grid = el('kpi-cards-grid');
        if (!grid) return;
        showSpinner(grid);

        try {
            const [summaryRes, yearlyRes] = await Promise.all([
                fetch(`${API.locationsSummary}?month=${state.month}&year=${state.year}`),
                fetch(`${API.yearlySummary}?year=${state.year}`)
            ]);
            const summaryData = await summaryRes.json();
            const yearlyData  = await yearlyRes.json();

            // Build yearly consumption map: DB value + manual invoice offset for new meters
            const yearlyMap = {};
            (yearlyData.locations || []).forEach(r => {
                yearlyMap[r.location] = Number(r.consume_m3 ?? 0) + (YEAR_OFFSETS[r.location] || 0);
            });
            // Apply offset for locations not yet present in yearly DB (meter installed mid-year)
            Object.entries(YEAR_OFFSETS).forEach(([loc, offset]) => {
                if (yearlyMap[loc] === undefined) yearlyMap[loc] = offset;
            });

            const rows = summaryData.locations || [];
            rows.forEach((row, i) => {
                if (!state.colorMap[row.location]) {
                    state.colorMap[row.location] = COLORS[i % COLORS.length];
                }
            });

            // VSIP card always first
            const sorted = [
                ...rows.filter(r => r.location === VSIP_LOCATION),
                ...rows.filter(r => r.location !== VSIP_LOCATION)
            ];

            renderCards(grid, sorted, yearlyMap);

            const periodLabel = `${MONTH_NAMES[state.month - 1]} ${state.year}`;
            const periodEl = el('kpi-period');
            if (periodEl) periodEl.textContent = periodLabel;
        } catch (err) {
            console.error('[Report] loadCards error', err);
            showError(grid);
        }
    }

    function renderCards(container, rows, yearlyMap = {}) {
        if (!rows.length) {
            container.innerHTML = '<div class="no-data">No data available</div>';
            return;
        }

        const fragment = document.createDocumentFragment();

        rows.forEach(row => {
            const isSource  = row.location === VSIP_LOCATION;
            const color     = state.colorMap[row.location] || COLORS[0];
            const name      = isSource ? 'VSIP' : escapeHtml(row.location);
            const consumeM3 = Number(row.consume_m3 ?? 0);
            const yearM3    = yearlyMap[row.location] ?? 0;

            const card = document.createElement('div');
            card.className = `location-card${isSource ? ' location-card--source' : ''}`;
            card.style.borderLeftColor = color;

            card.innerHTML = `
                <div class="location-card-header">
                    <i class="fas fa-${isSource ? 'water' : 'tint'} location-icon" style="color:${color}"></i>
                    <span class="location-name" style="color:${color}">${name}</span>
                </div>
                <div class="location-card-body">
                    <div class="metric-row">
                        <span class="metric-label">Month</span>
                        <span class="metric-value" style="color:${color}">${formatNum(consumeM3)}<span class="metric-unit"> m\u00b3</span></span>
                    </div>
                    <div class="metric-row metric-row--secondary">
                        <span class="metric-label">Year</span>
                        <span class="metric-value metric-value--secondary">${formatNum(yearM3)}<span class="metric-unit"> m\u00b3</span></span>
                    </div>
                </div>
            `;
            fragment.appendChild(card);
        });

        container.innerHTML = '';
        container.appendChild(fragment);
    }

    // ── Location Filter ───────────────────────────────────────────────────
    async function loadLocationFilter() {
        try {
            const res  = await fetch(API.locations);
            const data = await res.json();
            const locs = data.locations || [];
            const sel  = el('filter-location');
            if (!sel) return;

            const frag = document.createDocumentFragment();
            const all  = document.createElement('option');
            all.value = 'all'; all.textContent = 'All Locations';
            frag.appendChild(all);

            // VSIP (Total) first, then the rest
            const sorted = [
                ...locs.filter(l => l === VSIP_LOCATION),
                ...locs.filter(l => l !== VSIP_LOCATION)
            ];

            sorted.forEach(loc => {
                const opt = document.createElement('option');
                opt.value = loc;
                opt.textContent = loc === VSIP_LOCATION ? 'VSIP' : loc;
                frag.appendChild(opt);
            });

            sel.innerHTML = '';
            sel.appendChild(frag);
        } catch (err) {
            console.error('[Report] loadLocationFilter error', err);
        }
    }

    // ── Chart ────────────────────────────────────────────────────────────────
    async function loadChart() {
        if (typeof ApexCharts === 'undefined') {
            await loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
        }

        const chartDiv = el('volume-chart');
        if (!chartDiv) return;

        try {
            const locParam = state.locations.includes('all') ? 'all' : state.locations.join(',');

            if (state.viewMode === 'daily') {
                const res  = await fetch(`${API.dailyVolume}?month=${state.month}&year=${state.year}&locations=${locParam}`);
                const data = (await res.json()).data || [];
                renderDailyChart(chartDiv, data);
            } else {
                const res  = await fetch(`${API.monthlyVolume}?year=${state.year}&locations=${locParam}`);
                const data = (await res.json()).data || [];
                renderMonthlyChart(chartDiv, data);
            }
        } catch (err) {
            console.error('[Report] loadChart error', err);
            showError(chartDiv);
        }
    }

    function buildChartOptions(categories, series, xTitle) {
        return {
            series,
            chart: {
                type: 'bar',
                height: 400,
                fontFamily: 'Nunito, sans-serif',
                toolbar: { show: true, tools: { download: true, zoom: false, zoomin: true, zoomout: true, reset: true, selection: false, pan: false } }
            },
            plotOptions: { bar: { columnWidth: '70%', borderRadius: 4 } },
            dataLabels: { enabled: false },
            colors: series.map(s => {
                const key = s.name === 'VSIP' ? VSIP_LOCATION : s.name;
                return state.colorMap[key] || COLORS[0];
            }),
            xaxis: { categories, title: { text: xTitle } },
            yaxis: { title: { text: 'Volume (m\u00b3)' }, labels: { formatter: v => formatNum(v) } },
            tooltip: { shared: true, intersect: false, y: { formatter: v => formatNum(v) + ' m\u00b3' } },
            legend: { position: 'top', horizontalAlign: 'left' }
        };
    }

    function renderDailyChart(chartDiv, data) {
        if (!data.length) { showNoData(chartDiv); return; }

        const locMap = {};
        const datesSet = new Set();
        data.forEach(row => {
            locMap[row.location] = locMap[row.location] || {};
            locMap[row.location][row.date] = Number(row.consume_m3 ?? 0);
            datesSet.add(row.date);
        });

        const allDates = Array.from(datesSet).sort();
        // VSIP series first, then others
        const locKeys = [
            ...Object.keys(locMap).filter(k => k === VSIP_LOCATION),
            ...Object.keys(locMap).filter(k => k !== VSIP_LOCATION)
        ];
        const series = locKeys.map(loc => ({
            name: loc === VSIP_LOCATION ? 'VSIP' : loc,
            data: allDates.map(d => locMap[loc][d] ?? 0)
        }));

        const cats = allDates.map(d => {
            // Handle both 'YYYY-MM-DD' and ISO 'YYYY-MM-DDTHH:...' from SQL
            const ymd = d.substring(0, 10).split('-').map(Number);
            const dt  = new Date(ymd[0], ymd[1] - 1, ymd[2]);
            return `${dt.toLocaleString('en-US', { month: 'short' })} ${String(dt.getDate()).padStart(2, '0')}`;
        });

        applyChart(chartDiv, buildChartOptions(cats, series, 'Date'));
    }

    function renderMonthlyChart(chartDiv, data) {
        if (!data.length) { showNoData(chartDiv); return; }

        const locMap = {};
        const monthsSet = new Set();
        data.forEach(row => {
            const key = `${row.year}-${String(row.month).padStart(2, '0')}`;
            locMap[row.location] = locMap[row.location] || {};
            locMap[row.location][key] = Number(row.consume_m3 ?? 0);
            monthsSet.add(key);
        });

        const allMonths = Array.from(monthsSet).sort();
        // VSIP series first, then others
        const locKeys = [
            ...Object.keys(locMap).filter(k => k === VSIP_LOCATION),
            ...Object.keys(locMap).filter(k => k !== VSIP_LOCATION)
        ];
        const series = locKeys.map(loc => ({
            name: loc === VSIP_LOCATION ? 'VSIP' : loc,
            data: allMonths.map(m => locMap[loc][m] ?? 0)
        }));

        const cats = allMonths.map(m => {
            const [y, mo] = m.split('-');
            return `${MONTH_NAMES[parseInt(mo) - 1].slice(0, 3)} ${y}`;
        });

        applyChart(chartDiv, buildChartOptions(cats, series, 'Month'));
    }

    function applyChart(chartDiv, options) {
        if (state.chart) {
            state.chart.updateOptions(options, true);
        } else {
            chartDiv.innerHTML = '';
            state.chart = new ApexCharts(chartDiv, options);
            state.chart.render();
        }
    }

    // ── Utilities ────────────────────────────────────────────────────────────
    function el(id) { return document.getElementById(id); }

    function formatNum(v, dec = 2) {
        if (v === null || v === undefined || isNaN(v)) return '0';
        return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    }

    function escapeHtml(text) {
        const d = document.createElement('div');
        d.textContent = String(text);
        return d.innerHTML;
    }

    function showSpinner(container) {
        container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>Loading\u2026</p></div>';
    }

    function showNoData(container) {
        container.innerHTML = '<div class="no-data">No data available for selected period</div>';
    }

    function showError(container) {
        container.innerHTML = '<div class="error-message">Failed to load data</div>';
    }

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src; s.onload = resolve; s.onerror = reject;
            document.head.appendChild(s);
        });
    }

})();
