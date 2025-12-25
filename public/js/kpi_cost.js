/**
 * KPI & Cost Dashboard - Frontend Controller
 */

const KPI_CONFIG = {
    api: {
        locations: '/powermeter/api/pm_locations',
        costSummary: '/powermeter/api/kpi/cost_summary',
        dailyBreakdown: '/powermeter/api/kpi/daily_breakdown',
        periodBreakdown: '/powermeter/api/kpi/period_breakdown',
        hourlyBreakdown: '/powermeter/api/kpi/hourly_breakdown',
        monthlyDailyBreakdown: '/powermeter/api/kpi/monthly_daily_breakdown'
    },
    colors: {
        rushHour: '#C0392B', // Đỏ trầm (Brick Red) - Cảnh báo nhưng không chói
        normal:   '#27AE60', // Xanh lá đậm (Nephritis) - Ổn định
        offPeak:  '#2980B9'  // Xanh dương trầm (Belize Hole) - Nhẹ nhàng
    }
};

let todayChart = null;
let periodChart = null;
let hourlyChart = null;
let monthlyDailyChart = null;

// Utility: Format number with commas
function formatNumber(num) {
    return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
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

            // Set default location to 'Workshop 2' when available
            const defaultLoc = 'Workshop 2';
            const hasDefault = Array.from(locSelect.options).some(o => o.value === defaultLoc);
            if (hasDefault) {
                locSelect.value = defaultLoc;
            } else if (locSelect.options.length > 0) {
                locSelect.selectedIndex = 0;
            }
        }

        // Wire up refresh button
        document.getElementById('kpi-refresh').addEventListener('click', refreshData);

        // Load initial data
        await refreshData();
    } catch (err) {
        console.error('Init KPI Dashboard failed:', err);
    }
}

// Refresh all data (no date parameters; server provides defaults)
async function refreshData() {
    const location = document.getElementById('kpi-location').value;

    if (!location) {
        alert('Please select location');
        return;
    }

    const btn = document.getElementById('kpi-refresh');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    btn.disabled = true;

    try {
        // Fetch all data in parallel, only passing location
        const [summary, dailyBreakdown, periodBreakdown, hourlyBreakdown, monthlyDailyBreakdown] = await Promise.all([
            fetchJson(`${KPI_CONFIG.api.costSummary}?location=${encodeURIComponent(location)}`),
            fetchJson(`${KPI_CONFIG.api.dailyBreakdown}?location=${encodeURIComponent(location)}`),
            fetchJson(`${KPI_CONFIG.api.periodBreakdown}?location=${encodeURIComponent(location)}`),
            fetchJson(`${KPI_CONFIG.api.hourlyBreakdown}?location=${encodeURIComponent(location)}`),
            fetchJson(`${KPI_CONFIG.api.monthlyDailyBreakdown}?location=${encodeURIComponent(location)}`)
        ]);

        // Update KPI cards
        document.getElementById('kpi-today-cost').textContent = formatNumber(summary.today || 0);
        document.getElementById('kpi-period-cost').textContent = formatNumber(summary.total || 0);

        // Render charts
        renderDailyChart(dailyBreakdown.breakdown || []);
        renderPeriodChart(periodBreakdown.breakdown || []);
        renderHourlyChart(hourlyBreakdown);
        renderMonthlyDailyChart(monthlyDailyBreakdown.breakdown || []);

    } catch (err) {
        console.error('Refresh data error:', err);
        alert('Error loading data. Please try again.');
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

// Render today's cost breakdown chart
function renderDailyChart(data) {
    const container = document.getElementById('today-chart');
    const legend = document.getElementById('today-legend');

    if (!data || data.length === 0) {
        container.innerHTML = '<div class="no-data">No data available</div>';
        legend.innerHTML = '';
        return;
    }

    // Prepare chart data
    const series = [];
    const labels = [];
    const colors = [];
    
    legend.innerHTML = '';
    
    data.forEach(item => {
        const label = item.timeFrame;
        const value = parseFloat(item.cost) || 0;
        
        series.push(value);
        labels.push(label);
        
        // Color mapping
        if (label.includes('Rush')) {
            colors.push(KPI_CONFIG.colors.rushHour);
        } else if (label.includes('Off')) {
            colors.push(KPI_CONFIG.colors.offPeak);
        } else {
            colors.push(KPI_CONFIG.colors.normal);
        }

        // Add legend item
        const legendItem = document.createElement('div');
        legendItem.className = 'legend-item';
        legendItem.innerHTML = `
            <div class="legend-color" style="background: ${colors[colors.length - 1]}"></div>
            <div class="legend-text">
                <span class="legend-label">${label}</span>
                <span class="legend-value">${item.hours}h | ${item.mwh} MWh | ${item.percent}%</span>
                <span class="legend-cost">${formatNumber(value)} VND</span>
            </div>
        `;
        legend.appendChild(legendItem);
    });

    // Chart options
    const options = {
        series: series,
        chart: {
            type: 'donut',
            height: 280,
            fontFamily: 'Nunito, sans-serif'
        },
        labels: labels,
        colors: colors,
        dataLabels: {
            enabled: true,
            formatter: function(val) {
                return val.toFixed(1) + '%';
            }
        },
        legend: {
            show: false
        },
        plotOptions: {
            pie: {
                donut: {
                    size: '65%'
                }
            }
        },
        tooltip: {
            y: {
                formatter: function(value) {
                    return formatNumber(value) + ' VND';
                }
            }
        }
    };

    // Destroy previous chart
    if (todayChart) {
        todayChart.destroy();
    }

    todayChart = new ApexCharts(container, options);
    todayChart.render();
}

// Render period cost breakdown chart
function renderPeriodChart(data) {
    const container = document.getElementById('period-chart');
    const legend = document.getElementById('period-legend');

    if (!data || data.length === 0) {
        container.innerHTML = '<div class="no-data">No data available</div>';
        legend.innerHTML = '';
        return;
    }

    // Prepare chart data
    const series = [];
    const labels = [];
    const colors = [];
    
    legend.innerHTML = '';
    
    data.forEach(item => {
        const label = item.timeFrame;
        const value = parseFloat(item.cost) || 0;
        
        series.push(value);
        labels.push(label);
        
        // Color mapping
        if (label.includes('Rush')) {
            colors.push(KPI_CONFIG.colors.rushHour);
        } else if (label.includes('Off')) {
            colors.push(KPI_CONFIG.colors.offPeak);
        } else {
            colors.push(KPI_CONFIG.colors.normal);
        }

        // Add legend item
        const legendItem = document.createElement('div');
        legendItem.className = 'legend-item';
        legendItem.innerHTML = `
            <div class="legend-color" style="background: ${colors[colors.length - 1]}"></div>
            <div class="legend-text">
                <span class="legend-label">${label}</span>
                <span class="legend-value">${item.mwh} MWh | ${item.percent}%</span>
                <span class="legend-cost">${formatNumber(value)} VND</span>
            </div>
        `;
        legend.appendChild(legendItem);
    });

    // Chart options
    const options = {
        series: series,
        chart: {
            type: 'donut',
            height: 280,
            fontFamily: 'Nunito, sans-serif'
        },
        labels: labels,
        colors: colors,
        dataLabels: {
            enabled: true,
            formatter: function(val) {
                return val.toFixed(1) + '%';
            }
        },
        legend: {
            show: false
        },
        plotOptions: {
            pie: {
                donut: {
                    size: '65%'
                }
            }
        },
        tooltip: {
            y: {
                formatter: function(value) {
                    return formatNumber(value) + ' VND';
                }
            }
        }
    };

    // Destroy previous chart
    if (periodChart) {
        periodChart.destroy();
    }

    periodChart = new ApexCharts(container, options);
    periodChart.render();
}

// Render hourly cost breakdown chart (stacked bar + line)
function renderHourlyChart(data) {
    const container = document.getElementById('hourly-chart');

    if (!data || !data.current || data.current.length === 0) {
        container.innerHTML = '<div class="no-data">No data available</div>';
        return;
    }

    // Organize data by hour
    const hours = Array.from({length: 24}, (_, i) => i);
    const offPeakData = Array(24).fill(0);
    const normalData = Array(24).fill(0);
    const rushHourData = Array(24).fill(0);
    const compareLineData = Array(24).fill(0);

    // Fill current day data (stacked bars)
    data.current.forEach(item => {
        const hour = item.hour;
        const cost = item.cost;
        if (item.timeFrame.includes('Off')) {
            offPeakData[hour] += cost;
        } else if (item.timeFrame.includes('Rush')) {
            rushHourData[hour] += cost;
        } else {
            normalData[hour] += cost;
        }
    });

    // Fill comparison line data
    if (data.compare && data.compare.length > 0) {
        data.compare.forEach(item => {
            const hour = item.hour;
            compareLineData[hour] += item.cost;
        });
    }

    const options = {
        series: [
            {
                name: 'Off-peak',
                type: 'column',
                data: offPeakData
            },
            {
                name: 'Normal',
                type: 'column',
                data: normalData
            },
            {
                name: 'Rush Hour',
                type: 'column',
                data: rushHourData
            },
            {
                name: 'Yesterday',
                type: 'line',
                data: compareLineData
            }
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
                text: 'Cost (VND)'
            },
            labels: {
                formatter: function(val) {
                    return formatNumber(val);
                }
            }
        },
        tooltip: {
            shared: true,
            intersect: false,
            y: {
                formatter: function(val) {
                    return formatNumber(val) + ' VND';
                }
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
            const cost = item.cost;
            if (item.timeFrame.includes('Off')) {
                offPeakData[dateIndex] += cost;
            } else if (item.timeFrame.includes('Rush')) {
                rushHourData[dateIndex] += cost;
            } else {
                normalData[dateIndex] += cost;
            }
        }
    });

    // Calculate average daily cost for target line
    const dailyTotals = dates.map((_, i) => offPeakData[i] + normalData[i] + rushHourData[i]);
    const avgCost = dailyTotals.reduce((a, b) => a + b, 0) / dailyTotals.length;
    const targetLine = Array(dates.length).fill(avgCost);

    const options = {
        series: [
            {
                name: 'Off-peak',
                type: 'column',
                data: offPeakData
            },
            {
                name: 'Normal',
                type: 'column',
                data: normalData
            },
            {
                name: 'Rush Hour',
                type: 'column',
                data: rushHourData
            },
            {
                name: 'Average',
                type: 'line',
                data: targetLine
            }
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
                text: 'Cost (VND)'
            },
            labels: {
                formatter: function(val) {
                    return formatNumber(val);
                }
            }
        },
        tooltip: {
            shared: true,
            intersect: false,
            y: {
                formatter: function(val) {
                    return formatNumber(val) + ' VND';
                }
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
