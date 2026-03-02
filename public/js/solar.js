(function () {
    'use strict';

    const ESCO_PRICE_VND_PER_KWH = 1657.5;   
    const SAVING_PER_KWH = ESCO_PRICE_VND_PER_KWH / 3;   
    const SURPLUS_WASTE_RATE = 0.25;

    // ============ State ============
    let chartInstances = {};
    let kpiMode = 'day'; // 'day' | 'month' | 'year'
    let barState = {
        mode: 'monthly',
        month: new Date().getMonth() + 1,
        year:  new Date().getFullYear()
    };

    // ============ DOM Elements ============
    const $date = document.getElementById('solar-date');
    const $refreshBtn = document.getElementById('solar-refresh-btn');

    // ============ Khởi tạo ============
    function init() {
        $date.value = new Date().toISOString().slice(0, 10);

        $date.addEventListener('change', () => loadAll());
        $refreshBtn.addEventListener('click', () => {
            $refreshBtn.classList.add('spinning');
            loadAll().finally(() => {
                setTimeout(() => $refreshBtn.classList.remove('spinning'), 600);
            });
        });

        initBarControls();
        initKPIPeriodBtns();
        loadAll();
    }

    async function loadAll() {
        const date = $date.value;
        try {
            await Promise.all([
                loadKPI(date),
                load5MinChart(date)
            ]);
        } catch (e) {
            console.error('loadAll error:', e);
        }
    }

    // ============ KPI Period Buttons ============
    function initKPIPeriodBtns() {
        const btns = {
            day:   document.getElementById('kpi-btn-day'),
            month: document.getElementById('kpi-btn-month'),
            year:  document.getElementById('kpi-btn-year')
        };
        Object.entries(btns).forEach(([mode, btn]) => {
            if (!btn) return;
            btn.addEventListener('click', () => {
                if (kpiMode === mode) return;
                kpiMode = mode;
                Object.values(btns).forEach(b => b && b.classList.remove('active'));
                btn.classList.add('active');
                loadKPI($date.value);
            });
        });
    }

    function updateKPIPeriodLabel(date) {
        const el = document.getElementById('kpi-period-label');
        if (!el) return;
        const [year, month] = date.split('-').map(Number);
        const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        if (kpiMode === 'day')   el.textContent = date;
        else if (kpiMode === 'month') el.textContent = `${MONTHS[month - 1]} ${year}`;
        else if (kpiMode === 'year')  el.textContent = `${year}`;
    }

    async function loadKPI(date) {
        const [year, month] = date.split('-').map(Number);
        updateKPIPeriodLabel(date);
        if (kpiMode === 'month')     await loadMonthlyKPI(year, month);
        else if (kpiMode === 'year') await loadYearlyKPI(year);
        else                         await loadDailyKPI(date);
    }

    // ============ KPI Cards ============
    async function loadDailyKPI(date) {
        try {
            const resp = await fetch(`/solar/api/daily?date=${date}`);
            const json = await resp.json();
            if (!json.success || !json.data) { setKPIEmpty(); return; }
            renderKPICards(json.data);
        } catch (e) {
            console.error('loadDailyKPI error:', e);
            setKPIEmpty();
        }
    }

    async function loadMonthlyKPI(year, month) {
        try {
            const resp = await fetch(`/solar/api/monthly?year=${year}&month=${month}`);
            const json = await resp.json();
            if (!json.success || !json.data) { setKPIEmpty(); return; }
            const d = json.data;
            const meterProd = d.total_meter_kwh || 0;
            const evnExport = d.total_evn_export || 0;
            const evnImport = d.total_evn_import || 0;
            const selfConsumption = Math.max(0, meterProd - evnExport);
            const totalDemand = selfConsumption + evnImport;
            renderKPICards({
                self_consumption_kwh: Math.round(selfConsumption * 100) / 100,
                self_sufficiency_pct: totalDemand > 0 ? Math.round(selfConsumption / totalDemand * 10000) / 100 : 0,
                evn_export_kwh: Math.round(evnExport * 100) / 100
            });
        } catch (e) {
            console.error('loadMonthlyKPI error:', e);
            setKPIEmpty();
        }
    }

    async function loadYearlyKPI(year) {
        try {
            const resp = await fetch(`/solar/api/yearly?year=${year}`);
            const json = await resp.json();
            if (!json.success || !json.data) { setKPIEmpty(); return; }
            renderKPICards(json.data);
        } catch (e) {
            console.error('loadYearlyKPI error:', e);
            setKPIEmpty();
        }
    }

    function renderKPICards(d) {
        // --- Card 1 ---
        const selfKwh = d.self_consumption_kwh || 0;
        const escoCost = selfKwh * ESCO_PRICE_VND_PER_KWH;
        setText('kpi-consumed-kwh', formatDecimal(selfKwh));
        setText('kpi-esco-cost', formatNumber(Math.round(escoCost)));

        // --- Card 2 ---
        const saving = selfKwh * SAVING_PER_KWH;
        setText('kpi-saving', formatNumber(Math.round(saving)));

        // --- Card 3 ---
        const ssr = d.self_sufficiency_pct || 0;
        setText('kpi-ssr', formatDecimal(ssr));

        // --- Card 4: Surplus kWh ---
        const wasted = d.evn_export_kwh || 0;
        setText('kpi-wasted', formatDecimal(wasted));

        // --- Surplus Cost sub-text ---
        const wastedCost = wasted * ESCO_PRICE_VND_PER_KWH * SURPLUS_WASTE_RATE;
        setText('kpi-wasted-cost-sub', `Equivalent to ${formatNumber(Math.round(wastedCost))} VND`);

        // Highlight wasted card nếu dư lớn
        const wastedCard = document.querySelector('.solar-kpi-wasted');
        if (wastedCard) {
            wastedCard.classList.toggle('kpi-wasted-alert', wasted > 50);
        }
    }

    function setKPIEmpty() {
        setText('kpi-consumed-kwh', '--');
        setText('kpi-esco-cost', '--');
        setText('kpi-saving', '--');
        setText('kpi-ssr', '--');
        setText('kpi-wasted', '--');
        setText('kpi-wasted-cost-sub', 'Equivalent to -- VND');
    }

    // ============ Bar Chart Controls ============
    function initBarControls() {
        const now = new Date();
        const currentYear  = now.getFullYear();
        const currentMonth = now.getMonth() + 1;

        // Populate year selects
        const yearOpts = [];
        for (let y = currentYear + 1; y >= currentYear - 4; y--) {
            yearOpts.push(`<option value="${y}"${y === currentYear ? ' selected' : ''}>${y}</option>`);
        }
        const $barYear = document.getElementById('bar-year');
        const $barYearYearly = document.getElementById('bar-year-yearly');
        if ($barYear)       $barYear.innerHTML       = yearOpts.join('');
        if ($barYearYearly) $barYearYearly.innerHTML = yearOpts.join('');

        // Set current month
        const $barMonth = document.getElementById('bar-month');
        if ($barMonth) $barMonth.value = currentMonth;

        barState.month = currentMonth;
        barState.year  = currentYear;

        // Toggle mode buttons
        document.getElementById('bar-btn-monthly').addEventListener('click', () => setBarMode('monthly'));
        document.getElementById('bar-btn-yearly').addEventListener('click',  () => setBarMode('yearly'));

        // Filter changes
        if ($barMonth) $barMonth.addEventListener('change', () => { barState.month = +$barMonth.value; loadBarChart(); });
        if ($barYear)  $barYear.addEventListener('change',  () => { barState.year  = +$barYear.value;  loadBarChart(); });
        if ($barYearYearly) $barYearYearly.addEventListener('change', () => { barState.year = +$barYearYearly.value; loadBarChart(); });

        loadBarChart();
    }

    function setBarMode(mode) {
        barState.mode = mode;
        document.getElementById('bar-btn-monthly').classList.toggle('active', mode === 'monthly');
        document.getElementById('bar-btn-yearly').classList.toggle('active',  mode === 'yearly');
        const $monthWrap = document.getElementById('bar-filter-monthly-wrap');
        const $yearlyWrap = document.getElementById('bar-filter-yearly-wrap');
        const $yearGroup = document.getElementById('bar-year').closest('.solar-bar-filter-group');
        if ($monthWrap)  $monthWrap.style.display  = (mode === 'monthly') ? '' : 'none';
        if ($yearGroup)  $yearGroup.style.display   = (mode === 'monthly') ? '' : 'none';
        if ($yearlyWrap) $yearlyWrap.style.display  = (mode === 'yearly')  ? '' : 'none';
        loadBarChart();
    }

    async function loadBarChart() {
        try {
            let url;
            if (barState.mode === 'yearly') {
                url = `/solar/api/bar-chart?mode=yearly&year=${barState.year}`;
            } else {
                url = `/solar/api/bar-chart?mode=monthly&year=${barState.year}&month=${barState.month}`;
            }
            const resp = await fetch(url);
            const json = await resp.json();
            if (!json.success) return;
            renderBarChart(json);
        } catch (e) {
            console.error('loadBarChart error:', e);
        }
    }

    function renderBarChart({ labels, solarUsed, surplus, solarTotal }) {
        const canvas = document.getElementById('solar-bar-chart');
        if (!canvas) return;

        if (chartInstances.bar) {
            chartInstances.bar.destroy();
        }

        chartInstances.bar = new Chart(canvas, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Used',
                        data: solarUsed,
                        backgroundColor: 'rgba(255,193,7,0.45)',
                        borderColor: '#FFA726',
                        borderWidth: 1,
                        stack: 'solar'
                    },
                    {
                        label: 'Surplus',
                        data: surplus,
                        backgroundColor: 'rgba(33,150,243,0.3)',
                        borderColor: '#26C6DA',
                        borderWidth: 1,
                        stack: 'solar'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        stacked: true,
                        grid: { display: false },
                        ticks: { font: { size: 11 }, color: '#94a3b8' }
                    },
                    y: {
                        stacked: true,
                        beginAtZero: true,
                        title: { display: true, text: 'Energy (kWh)', font: { size: 12, weight: '600' }, color: '#64748b' },
                        grid: { color: 'rgba(0,0,0,0.04)' },
                        ticks: { font: { size: 11 }, color: '#94a3b8' }
                    }
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: { font: { size: 12 }, color: '#334155', usePointStyle: true }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(30,41,59,0.92)', // Màu nền tối chuyên nghiệp
                        titleFont: { size: 13 },
                        bodyFont: { size: 12 },
                        padding: 12,
                        cornerRadius: 8,
                        callbacks: {
                            // Chỉ show Tổng kWh và Tổng Tiền ở Header của Tooltip
                            afterTitle: function(items) {
                                if (!items.length) return '';
                                const i = items[0].dataIndex;
                                const total = (solarTotal && solarTotal[i] !== undefined) ? solarTotal[i] : null;
                                
                                if (total === null) return 'Total: --';
                                
                                const totalKwh = total.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
                                const totalVnd = Math.round(total * ESCO_PRICE_VND_PER_KWH).toLocaleString('vi-VN');
                                
                                // Format gọn gàng, cách dòng với phần body
                                return `Total: ${totalKwh} kWh\nEst. Cost: ${totalVnd} ₫\n`; 
                            },
                            // Body chỉ tập trung vào thông số kỹ thuật (kWh)
                            label: function(ctx) {
                                const val = ctx.parsed.y;
                                const kwhStr = val.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
                                return ` ${ctx.dataset.label}: ${kwhStr} kWh`;
                            }
                        }
                    }
                }
            }
        });
    }

    // ============ 5-min Chart ============
    async function load5MinChart(date) {
        try {
            const resp = await fetch(`/solar/api/chart-5min?date=${date}`);
            const json = await resp.json();

            if (!json.success || !json.data || json.data.length === 0) {
                if (chartInstances.fiveMin) {
                    chartInstances.fiveMin.destroy();
                    chartInstances.fiveMin = null;
                }
                return;
            }

            render5MinChart(json.data);
        } catch (e) {
            console.error('load5MinChart error:', e);
        }
    }

    function render5MinChart(records) {
        const canvas = document.getElementById('solar-5min-chart');

        if (chartInstances.fiveMin) {
            chartInstances.fiveMin.destroy();
        }

        const labels = records.map(r => {
            const s = r.record_datetime;
            // Extract HH:MM directly from ISO string to avoid timezone conversion (+7h shift)
            if (typeof s === 'string' && s.length >= 16) return s.substring(11, 16);
            const dt = new Date(s);
            return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        });

        const solarData  = records.map(r => (r.total_solar_power || 0) / 1000); // W â†’ kW
        const gridData   = records.map(r => (r.total_grid_power  || 0) / 1000);
        const totalLoad  = records.map((_, i) => solarData[i] + gridData[i]);

        chartInstances.fiveMin = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'PNS Chun',
                        data: totalLoad,
                        borderColor: '#4B4B4B',
                        backgroundColor: 'rgba(75,75,75,0.08)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.3,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        order: 3
                    },
                    {
                        label: 'Solar',
                        data: solarData,
                        borderColor: '#FFC107',
                        backgroundColor: 'rgba(255,193,7,0.32)',
                        borderWidth: 2.5,
                        fill: true,
                        tension: 0.3,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        order: 1
                    },
                    {
                        label: 'EVN',
                        data: gridData,
                        borderColor: '#2196F3',
                        backgroundColor: 'rgba(33,150,243,0.15)',
                        borderWidth: 1.5,
                        fill: true,
                        tension: 0.3,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        order: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { maxTicksLimit: 24, font: { size: 11 }, color: '#94a3b8' }
                    },
                    y: {
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: 'Power (kW)',
                            font: { size: 12, weight: '600' },
                            color: '#64748b'
                        },
                        grid: { color: 'rgba(0,0,0,0.04)' },
                        ticks: { font: { size: 11 }, color: '#94a3b8' }
                    }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(30,41,59,0.92)',
                        titleFont: { size: 13 },
                        bodyFont: { size: 12 },
                        padding: 12,
                        cornerRadius: 8,
                        callbacks: {
                            label: ctx => `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)} kW`
                        }
                    }
                }
            }
        });
    }

    // ============ Tiá»‡n Ã­ch ============
    function setText(id, val) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }

    function formatNumber(num) {
        if (num === null || num === undefined || isNaN(num)) return '--';
        return Math.round(num).toLocaleString('vi-VN');
    }

    function formatDecimal(num, digits = 1) {
        if (num === null || num === undefined || isNaN(num)) return '--';
        return Number(num).toLocaleString('vi-VN', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
        });
    }

    // ============ Start ============
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
