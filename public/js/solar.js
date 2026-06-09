(function () {
    'use strict';

    const ESCO_PRICE_VND_PER_KWH = 1657.5;   
    const SAVING_PER_KWH = ESCO_PRICE_VND_PER_KWH / 3;   
    const SURPLUS_WASTE_RATE = 0.25;
    const SOLAR_API_BASE = '/api/solar';
    const POWER_CHART_COLORS = {
        total: {
            border: '#94a3b8',
            background: 'rgba(148,163,184,0.18)'
        },
        solar: {
            border: '#FFA726',
            background: 'rgba(255,193,7,0.22)'
        },
        evn: {
            border: '#60a5fa',
            background: 'rgba(96,165,250,0.18)'
        }
    };

    // ============ State ============
    let chartInstances = {};
    let kpiMode = 'day'; // 'day' | 'month' | 'year'
    let barState = {
        mode: 'daily',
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
                loadPower5MinChart(date)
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
            const resp = await fetch(`${SOLAR_API_BASE}/daily?date=${date}`);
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
            const resp = await fetch(`${SOLAR_API_BASE}/monthly?year=${year}&month=${month}`);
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
            const resp = await fetch(`${SOLAR_API_BASE}/yearly?year=${year}`);
            const json = await resp.json();
            if (!json.success || !json.data) { setKPIEmpty(); return; }
            renderKPICards(json.data);
        } catch (e) {
            console.error('loadYearlyKPI error:', e);
            setKPIEmpty();
        }
    }

    function renderKPICards(d) {
        const selfKwh    = d.self_consumption_kwh || 0;  // WS4 solar
        const surplusKwh = d.evn_export_kwh || 0;        // solar to other workshops
        const totalSolarKwh = selfKwh + surplusKwh;

        // --- Card 1: Total Solar Used ---
        setText('kpi-consumed-kwh', formatDecimal(totalSolarKwh));

        // --- Card 2: ESCO Payment (on total solar) ---
        setText('kpi-esco-cost', formatNumber(Math.round(totalSolarKwh * ESCO_PRICE_VND_PER_KWH)));

        // --- Card 3: Cost Savings (on total solar) ---
        setText('kpi-saving', formatNumber(Math.round(totalSolarKwh * SAVING_PER_KWH)));

        // --- Card 4: Workshop 4 ---
        setText('kpi-ws4-kwh', formatDecimal(selfKwh));
        setText('kpi-ws4-cost-sub', `Equivalent to ${formatNumber(Math.round(selfKwh * SAVING_PER_KWH))} VND saved`);

        // --- Card 5: Other Workshops ---
        setText('kpi-wasted', formatDecimal(surplusKwh));
        setText('kpi-wasted-cost-sub', `Equivalent to ${formatNumber(Math.round(surplusKwh * SAVING_PER_KWH))} VND saved`);

        const wastedCard = document.querySelector('.solar-kpi-wasted');
        if (wastedCard) {
            wastedCard.classList.toggle('kpi-wasted-alert', surplusKwh > 50);
        }
    }

    function setKPIEmpty() {
        setText('kpi-consumed-kwh', '--');
        setText('kpi-esco-cost', '--');
        setText('kpi-saving', '--');
        setText('kpi-ws4-kwh', '--');
        setText('kpi-ws4-cost-sub', 'Equivalent to -- VND saved');
        setText('kpi-wasted', '--');
        setText('kpi-wasted-cost-sub', 'Equivalent to -- VND saved');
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
        const $barYearMonthly = document.getElementById('bar-year-monthly');
        if ($barYear)       $barYear.innerHTML       = yearOpts.join('');
        if ($barYearMonthly) $barYearMonthly.innerHTML = yearOpts.join('');

        // Set current month
        const $barMonth = document.getElementById('bar-month');
        if ($barMonth) $barMonth.value = currentMonth;

        barState.month = currentMonth;
        barState.year  = currentYear;

        // Toggle mode buttons
        document.getElementById('bar-btn-daily').addEventListener('click', () => setBarMode('daily'));
        document.getElementById('bar-btn-monthly').addEventListener('click', () => setBarMode('monthly'));

        // Filter changes
        if ($barMonth) $barMonth.addEventListener('change', () => { barState.month = +$barMonth.value; loadBarChart(); });
        if ($barYear)  $barYear.addEventListener('change',  () => { barState.year  = +$barYear.value;  loadBarChart(); });
        if ($barYearMonthly) $barYearMonthly.addEventListener('change', () => { barState.year = +$barYearMonthly.value; loadBarChart(); });

        loadBarChart();
    }

    function setBarMode(mode) {
        barState.mode = mode;
        const $barMonth = document.getElementById('bar-month');
        const $barYear = document.getElementById('bar-year');
        const $barYearMonthly = document.getElementById('bar-year-monthly');

        if (mode === 'monthly') {
            barState.year = +$barYearMonthly.value;
        } else {
            barState.month = +$barMonth.value;
            barState.year = +$barYear.value;
        }

        document.getElementById('bar-btn-daily').classList.toggle('active', mode === 'daily');
        document.getElementById('bar-btn-monthly').classList.toggle('active', mode === 'monthly');
        const $dailyWrap = document.getElementById('bar-filter-daily-wrap');
        const $monthlyWrap = document.getElementById('bar-filter-monthly-wrap');
        const $yearGroup = document.getElementById('bar-year').closest('.solar-bar-filter-group');
        if ($dailyWrap)   $dailyWrap.style.display   = (mode === 'daily') ? '' : 'none';
        if ($yearGroup)   $yearGroup.style.display   = (mode === 'daily') ? '' : 'none';
        if ($monthlyWrap) $monthlyWrap.style.display = (mode === 'monthly') ? '' : 'none';
        loadBarChart();
    }

    async function loadBarChart() {
        try {
            let url;
            if (barState.mode === 'monthly') {
                url = `${SOLAR_API_BASE}/bar-chart?mode=monthly&year=${barState.year}`;
            } else {
                url = `${SOLAR_API_BASE}/bar-chart?mode=daily&year=${barState.year}&month=${barState.month}`;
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
                        label: 'Transformer 4',
                        data: solarUsed,
                        backgroundColor: 'rgba(255,193,7,0.45)',
                        borderColor: '#FFA726',
                        borderWidth: 1,
                        stack: 'solar'
                    },
                    {
                        label: 'Transformer 123',
                        data: surplus,
                        backgroundColor: 'rgba(148,163,184,0.35)',
                        borderColor: '#94a3b8',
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
                                return `Total: ${totalKwh} kWh\nCost: ${totalVnd} ₫\n`; 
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

    // ============ 5-Minute Power Line Chart ============
    async function loadPower5MinChart(date) {
        try {
            const resp = await fetch(`${SOLAR_API_BASE}/chart-5min?date=${date}`);
            const json = await resp.json();
            if (!json.success) {
                renderPower5MinChart({ labels: [], total: [], solar: [], evn: [] });
                return;
            }

            renderPower5MinChart(json);
        } catch (e) {
            console.error('loadPower5MinChart error:', e);
            renderPower5MinChart({ labels: [], total: [], solar: [], evn: [] });
        }
    }

    function renderPower5MinChart({ labels = [], total = [], solar = [], evn = [] }) {
        const canvas = document.getElementById('solar-power-5min-chart');
        if (!canvas) return;

        if (chartInstances.power5Min) {
            chartInstances.power5Min.destroy();
        }

        chartInstances.power5Min = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    createPowerDataset('total', total, POWER_CHART_COLORS.total, 2),
                    createPowerDataset('solar', solar, POWER_CHART_COLORS.solar, 2),
                    createPowerDataset('evn', evn, POWER_CHART_COLORS.evn, 2)
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                elements: {
                    point: { radius: 0, hoverRadius: 4 }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: {
                            color: '#94a3b8',
                            font: { size: 11 },
                            maxTicksLimit: 16
                        }
                    },
                    y: {
                        title: {
                            display: true,
                            text: 'Power (kW)',
                            font: { size: 12, weight: '600' },
                            color: '#64748b'
                        },
                        grid: {
                            color: ctx => ctx.tick.value === 0 ? 'rgba(15,23,42,0.28)' : 'rgba(0,0,0,0.05)',
                            lineWidth: ctx => ctx.tick.value === 0 ? 1.4 : 1
                        },
                        ticks: {
                            color: '#94a3b8',
                            font: { size: 11 },
                            callback: value => formatDecimal(value, 0)
                        }
                    }
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: '#334155',
                            font: { size: 12 },
                            usePointStyle: true
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(30,41,59,0.92)',
                        titleFont: { size: 13 },
                        bodyFont: { size: 12 },
                        padding: 12,
                        cornerRadius: 8,
                        callbacks: {
                            label: ctx => ` ${ctx.dataset.label}: ${formatDecimal(ctx.parsed.y, 1)} kW`
                        }
                    }
                }
            }
        });
    }

    function createPowerDataset(label, data, colors, borderWidth) {
        return {
            label,
            data,
            borderColor: colors.border,
            backgroundColor: colors.background,
            borderWidth,
            tension: 0.25,
            fill: true
        };
    }

    // ============ Tiện ích ============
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
