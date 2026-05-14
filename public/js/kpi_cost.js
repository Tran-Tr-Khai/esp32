/**
 * KPI & Cost Dashboard - Frontend Controller
 */

const KPI_CONFIG = {
    api: {
        locations: '/powermeter/api/pm_locations',
        costSummary: '/powermeter/api/kpi/cost_summary',
        hourlyBreakdown: '/powermeter/api/kpi/hourly_breakdown',
        monthlyDailyBreakdown: '/powermeter/api/kpi/monthly_daily_breakdown',
        yearlyCostHistory: '/powermeter/api/kpi/yearly_cost_history'
    },
    colors: {
        rushHour: '#C0392B', // Đỏ trầm (Brick Red) - Cảnh báo nhưng không chói
        normal:   '#27AE60', // Xanh lá đậm (Nephritis) - Ổn định
        offPeak:  '#2980B9'  // Xanh dương trầm (Belize Hole) - Nhẹ nhàng
    }
};

let hourlyChart = null;
let monthlyDailyChart = null;
let yearlyChart = null;
let currentUnit = 'vnd';

// Utility: Format number with commas
function formatNumber(num) {
    return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Utility: Format currency in Vietnamese locale (VND)
function formatCurrencyVND(value) {
    try {
        return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Math.round(value));
    } catch (err) {
        // Fallback
        return formatNumber(value) + ' ₫';
    }
}

// Utility: Fetch JSON
async function fetchJson(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`API Error: ${resp.statusText}`);
    return resp.json();
}

// Initialize dashboard
async function initKPIDashboard() {
    try {
        // Load ApexCharts if needed
        if (typeof ApexCharts === 'undefined') {
            await loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
        }

        // Populate location dropdown
        const locResp = await fetchJson(KPI_CONFIG.api.locations);
        const locSelect = document.getElementById('kpi-location');
        if (locSelect && locResp.locations) {
            locSelect.innerHTML = locResp.locations.map(l => `<option value="${l}">${l}</option>`).join('');

            // Set default location from URL query param, fallback to 'Workshop 2'
            const urlLoc = new URLSearchParams(window.location.search).get('location');
            const defaultLoc = urlLoc || 'Workshop 2';
            const hasDefault = Array.from(locSelect.options).some(o => o.value === defaultLoc);
            if (hasDefault) {
                locSelect.value = defaultLoc;
            } else if (locSelect.options.length > 0) {
                locSelect.selectedIndex = 0;
            }
        }

        // Initialize date picker to today
        const dateInput = document.getElementById('kpi-date');
        if (dateInput) {
            const today = new Date().toISOString().slice(0, 10);
            dateInput.value = today;
            dateInput.max = today;
        }

        // Wire up refresh button
        document.getElementById('kpi-refresh').addEventListener('click', refreshData);

        // Load initial data
        await refreshData();
    } catch (err) {
        console.error('Init KPI Dashboard failed:', err);
    }
}

// Refresh all data based on selected date
async function refreshData() {
    const location = document.getElementById('kpi-location').value;
    const selectedDate = document.getElementById('kpi-date').value || new Date().toISOString().slice(0, 10);
    const yearMonth = selectedDate.slice(0, 7);

    if (!location) {
        alert('Please select location');
        return;
    }

    const btn = document.getElementById('kpi-refresh');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    btn.disabled = true;

    try {
        const [summary, hourlyBreakdown, monthlyDailyBreakdown] = await Promise.all([
            fetchJson(`${KPI_CONFIG.api.costSummary}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.hourlyBreakdown}?location=${encodeURIComponent(location)}&date=${selectedDate}`),
            fetchJson(`${KPI_CONFIG.api.monthlyDailyBreakdown}?location=${encodeURIComponent(location)}&yearMonth=${yearMonth}`)
        ]);

        // Yearly history is static (no date filter)
        let yearlyHistory = null;
        if (KPI_CONFIG.api.yearlyCostHistory) {
            try {
                const resp = await fetch(`${KPI_CONFIG.api.yearlyCostHistory}?location=${encodeURIComponent(location)}`);
                if (resp.ok) {
                    yearlyHistory = await resp.json();
                } else {
                    console.warn('Yearly cost history fetch failed:', resp.status);
                }
            } catch (err) {
                console.warn('Yearly cost history fetch error:', err.message);
            }
        }

        // Read selected unit
        currentUnit = document.getElementById('kpi-unit').value || 'vnd';

        const isKwh = currentUnit === 'kwh';
        const unitLabel = isKwh ? 'kWh' : 'VND';

        // Update KPI cards
        document.getElementById('kpi-today-cost').textContent = isKwh
            ? (summary.todayKwh || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
            : formatNumber(summary.today || 0);
        document.getElementById('kpi-period-cost').textContent = isKwh
            ? (summary.totalKwh || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
            : formatNumber(summary.total || 0);

        const todayUnit = document.getElementById('kpi-today-unit');
        if (todayUnit) todayUnit.textContent = unitLabel;
        const periodUnit = document.getElementById('kpi-period-unit');
        if (periodUnit) periodUnit.textContent = unitLabel;

        document.getElementById('kpi-today-date').textContent = selectedDate;
        document.getElementById('kpi-period-month').textContent = yearMonth;

        // Update chart subtitles
        const hourlySub = document.getElementById('hourly-subtitle');
        if (hourlySub) hourlySub.textContent = `Date: ${selectedDate}`;
        const dailySub = document.getElementById('monthly-daily-subtitle');
        if (dailySub) dailySub.textContent = `Month: ${yearMonth}`;

        renderHourlyChart(hourlyBreakdown);
        renderMonthlyDailyChart(monthlyDailyBreakdown.breakdown || []);
        renderYearlyCostHistory(yearlyHistory);

    } catch (err) {
        console.error('Refresh data error:', err);
        alert('Error loading data. Please try again.');
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

// Render hourly cost breakdown chart (stacked bar + line)
function renderHourlyChart(data) {
    const container = document.getElementById('hourly-chart');

    if (!data || !data.current || data.current.length === 0) {
        container.innerHTML = '<div class="no-data">No data available</div>';
        return;
    }

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const formatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatNumber(val) + ' VND';

    // Organize data by hour
    const hours = Array.from({length: 24}, (_, i) => i);
    const offPeakData = Array(24).fill(0);
    const normalData = Array(24).fill(0);
    const rushHourData = Array(24).fill(0);
    const compareLineData = Array(24).fill(0);

    // Fill current day data (stacked bars)
    data.current.forEach(item => {
        const hour = item.hour;
        const value = item[valueKey] || 0;
        if (item.timeFrame.includes('Off')) {
            offPeakData[hour] += value;
        } else if (item.timeFrame.includes('Rush')) {
            rushHourData[hour] += value;
        } else {
            normalData[hour] += value;
        }
    });

    // Fill comparison line data
    if (data.compare && data.compare.length > 0) {
        data.compare.forEach(item => {
            const hour = item.hour;
            compareLineData[hour] += item[valueKey] || 0;
        });
    }

    const options = {
        series: [
            { name: 'Off-peak', type: 'column', data: offPeakData },
            { name: 'Normal', type: 'column', data: normalData },
            { name: 'Rush Hour', type: 'column', data: rushHourData },
            { name: 'Yesterday', type: 'line', data: compareLineData }
        ],
        chart: {
            height: 350,
            type: 'line',
            stacked: true,
            fontFamily: 'Nunito, sans-serif',
            toolbar: {
                show: true,
                tools: {
                    download: true,
                    selection: false,
                    zoom: false,
                    zoomin: false,
                    zoomout: false,
                    pan: false,
                    reset: true,
                    customIcons: []
                }
            },
            zoom: {
                enabled: false,
                type: 'x'
            }
        },
        stroke: {
            width: [0, 0, 0, 3],
            curve: 'smooth'
        },
        plotOptions: {
            bar: {
                columnWidth: '80%'
            }
        },
        colors: [KPI_CONFIG.colors.offPeak, KPI_CONFIG.colors.normal, KPI_CONFIG.colors.rushHour, '#95a5a6'],
        xaxis: {
            categories: hours.map(h => h.toString().padStart(2, '0') + ':00'),
            title: {
                text: 'Hour of Day'
            },
            labels: {
                rotate: -45,
                rotateAlways: true,
                style: {
                    fontSize: '11px'
                }
            }
        },
        yaxis: {
            title: {
                text: yTitle
            },
            labels: {
                formatter: function(val) {
                    return isKwh
                        ? val.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
                        : formatNumber(val);
                }
            }
        },
        tooltip: {
            shared: true,
            intersect: false,
            y: {
                formatter: formatter
            }
        },
        legend: {
            position: 'top',
            horizontalAlign: 'left'
        }
    };

    if (hourlyChart) {
        hourlyChart.destroy();
    }

    hourlyChart = new ApexCharts(container, options);
    hourlyChart.render();
}

// Render monthly daily cost breakdown chart (stacked bar + optional target line)
function renderMonthlyDailyChart(data) {
    const container = document.getElementById('monthly-daily-chart');

    if (!data || data.length === 0) {
        container.innerHTML = '<div class="no-data">No data available</div>';
        return;
    }

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const formatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatNumber(val) + ' VND';

    // Get all unique dates
    const dates = [...new Set(data.map(d => d.date))].sort();
    
    // Initialize data arrays
    const offPeakData = Array(dates.length).fill(0);
    const normalData = Array(dates.length).fill(0);
    const rushHourData = Array(dates.length).fill(0);

    // Fill data
    data.forEach(item => {
        const dateIndex = dates.indexOf(item.date);
        if (dateIndex >= 0) {
            const value = item[valueKey] || 0;
            if (item.timeFrame.includes('Off')) {
                offPeakData[dateIndex] += value;
            } else if (item.timeFrame.includes('Rush')) {
                rushHourData[dateIndex] += value;
            } else {
                normalData[dateIndex] += value;
            }
        }
    });

    // Calculate average daily value for target line
    const dailyTotals = dates.map((_, i) => offPeakData[i] + normalData[i] + rushHourData[i]);
    const avgVal = dailyTotals.reduce((a, b) => a + b, 0) / dailyTotals.length;
    const targetLine = Array(dates.length).fill(avgVal);

    const options = {
        series: [
            { name: 'Off-peak', type: 'column', data: offPeakData },
            { name: 'Normal', type: 'column', data: normalData },
            { name: 'Rush Hour', type: 'column', data: rushHourData },
            { name: 'Average', type: 'line', data: targetLine }
        ],
        chart: {
            height: 350,
            type: 'line',
            stacked: true,
            fontFamily: 'Nunito, sans-serif',
            toolbar: {
                show: true,
                tools: {
                    download: true,
                    selection: false,
                    zoom: false,
                    zoomin: false,
                    zoomout: false,
                    pan: false,
                    reset: true,
                    customIcons: []
                }
            },
            zoom: {
                enabled: false,
                type: 'x'
            }
        },
        stroke: {
            width: [0, 0, 0, 3],
            curve: 'smooth',
            dashArray: [0, 0, 0, 5]
        },
        plotOptions: {
            bar: {
                columnWidth: '70%'
            }
        },
        colors: [KPI_CONFIG.colors.offPeak, KPI_CONFIG.colors.normal, KPI_CONFIG.colors.rushHour, '#e67e22'],
        xaxis: {
            categories: dates.map(d => d.split('-')[2]),
            title: {
                text: 'Day of Month'
            }
        },
        yaxis: {
            title: {
                text: yTitle
            },
            labels: {
                formatter: function(val) {
                    return isKwh
                        ? val.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
                        : formatNumber(val);
                }
            }
        },
        tooltip: {
            shared: true,
            intersect: false,
            y: {
                formatter: formatter
            }
        },
        legend: {
            position: 'top',
            horizontalAlign: 'left'
        }
    };

    if (monthlyDailyChart) {
        monthlyDailyChart.destroy();
    }

    monthlyDailyChart = new ApexCharts(container, options);
    monthlyDailyChart.render();
}

// Render Yearly Cost History (Grouped Bar: Last Year vs Current Year)
function renderYearlyCostHistory(response) {
    const container = document.getElementById('yearly-cost-history-chart');

    if (!container) return; // No placeholder in DOM

    const isKwh = currentUnit === 'kwh';
    const valueKey = isKwh ? 'kwh' : 'cost';
    const yTitle = isKwh ? 'Energy (kWh)' : 'Cost (VND)';
    const tooltipFormatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' kWh'
        : (val) => formatCurrencyVND(val);
    const axisFormatter = isKwh
        ? (val) => val.toLocaleString('vi-VN', { maximumFractionDigits: 0 })
        : (val) => formatCurrencyVND(val);

    // Normalize response shapes
    let lastYearArr = [];
    let currYearArr = [];
    let lastLabel = 'Last Year';
    let currLabel = 'Current Year';

    // If no response, optionally render mock data for local preview when enabled.
    if (!response) {
        if (window.KPI_MOCK_YEARLY) {
            // generate simple mock: last year slightly lower than current year
            const gen = (base) => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, cost: Math.round(base * (0.6 + Math.random() * 0.8)), kwh: Math.round(base / 2000 * (0.6 + Math.random() * 0.8)) }));
            response = {
                lastYear: gen(6000000),
                currentYear: gen(8000000),
                lastYearLabel: (new Date().getFullYear() - 1).toString(),
                currentYearLabel: (new Date().getFullYear()).toString()
            };
        } else {
            container.innerHTML = '<div class="no-data">No data available</div>';
            return;
        }
    }

    if (Array.isArray(response)) {
        currYearArr = response;
    } else {
        lastYearArr = response.lastYear || response.previousYear || response.last || response.prev || [];
        currYearArr = response.currentYear || response.thisYear || response.current || response.curr || [];
        if (response.lastYearLabel) lastLabel = response.lastYearLabel;
        if (response.currentYearLabel) currLabel = response.currentYearLabel;
    }

    // Helper to build month-indexed array length 12
    const buildMonthArray = (arr) => {
        const out = Array(12).fill(0);
        if (!Array.isArray(arr)) return out;
        arr.forEach(item => {
            const m = Number(item.month);
            const v = Number(item[valueKey]) || 0;
            if (m >= 1 && m <= 12) out[m - 1] = v;
        });
        return out;
    };

    const lastVals = buildMonthArray(lastYearArr);
    const currVals = buildMonthArray(currYearArr);

    const labels = Array.from({ length: 12 }, (_, i) => 'T' + (i + 1));

    const options = {
        series: [
            { name: lastLabel, data: lastVals },
            { name: currLabel, data: currVals }
        ],
        chart: {
            type: 'bar',
            height: 360,
            fontFamily: 'Nunito, sans-serif',
            toolbar: { show: true }
        },
        plotOptions: {
            bar: {
                horizontal: false,
                columnWidth: '45%',
                borderRadius: 6
            }
        },
        colors: ['#afb4bbff', '#3b82f6'],
        dataLabels: { enabled: false },
        xaxis: {
            categories: labels,
            title: { text: 'Month' }
        },
        yaxis: {
            title: { text: yTitle },
            labels: {
                formatter: axisFormatter
            }
        },
        tooltip: {
            y: {
                formatter: tooltipFormatter
            }
        },
        legend: {
            position: 'top',
            horizontalAlign: 'left'
        }
    };

    if (yearlyChart) {
        yearlyChart.destroy();
    }

    yearlyChart = new ApexCharts(container, options);
    yearlyChart.render();
}

// Load external script
function loadScript(src) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', initKPIDashboard);
