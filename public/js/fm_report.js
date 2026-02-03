/**
 * Water Report & Data - Frontend Controller (Refactored)
 * Performance optimized with parallel API calls and ApexCharts
 */
(function() {
    'use strict';

    // ==================== CONFIGURATION ====================
    const CONFIG = {
        api: {
            locationsSummary: '/water/api/report/all_locations_summary',
            locations: '/water/api/report/locations',
            dailyVolume: '/water/api/report/daily_volume',
            monthlyVolume: '/water/api/report/monthly_volume'
        },
        colors: {
            palette: [
                '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
                '#1abc9c', '#34495e', '#e67e22', '#16a085', '#c0392b'
            ]
        },
        chart: {
            height: 380,
            fontFamily: 'Nunito, sans-serif'
        }
    };

    // ==================== STATE MANAGEMENT ====================
    const state = {
        filters: {
            locations: ['all'],
            viewMode: 'daily', // 'daily' or 'monthly'
            month: new Date().getMonth() + 1, // 1-12
            year: new Date().getFullYear()
        },
        data: {
            allLocations: [],
            colorMap: null
        },
        charts: {
            daily: null,
            monthly: null
        },
        loading: {
            cards: false,
            charts: false
        }
    };

    // ==================== INITIALIZATION ====================
    document.addEventListener('DOMContentLoaded', async function() {
        console.log('[Water Report] Initializing dashboard...');
        
        initializeDateFilters();
        setupEventListeners();
        
        // Load all initial data in parallel
        await Promise.all([
            loadLocationCards(),
            loadLocationFilter()
        ]);
        
        // Load initial charts
        await loadCharts();
        
        console.log('[Water Report] Dashboard ready');
    });

    // ==================== DATE FILTERS INITIALIZATION ====================
    function initializeDateFilters() {
        const currentMonth = new Date().getMonth() + 1;
        const currentYear = new Date().getFullYear();
        
        // Set current month
        const monthFilter = document.getElementById('filter-month');
        if (monthFilter) {
            monthFilter.value = currentMonth;
        }
        
        // Populate year dropdowns (last 5 years + current year + next year)
        const yearFilter = document.getElementById('filter-year');
        const yearFilterMonthly = document.getElementById('filter-year-monthly');
        
        const startYear = currentYear - 5;
        const endYear = currentYear + 1;
        
        const yearOptions = [];
        for (let year = endYear; year >= startYear; year--) {
            yearOptions.push(`<option value="${year}"${year === currentYear ? ' selected' : ''}>${year}</option>`);
        }
        
        if (yearFilter) {
            yearFilter.innerHTML = yearOptions.join('');
        }
        if (yearFilterMonthly) {
            yearFilterMonthly.innerHTML = yearOptions.join('');
        }
    }

    // ==================== EVENT LISTENERS ====================
    function setupEventListeners() {
        // Refresh cards button
        const refreshBtn = document.getElementById('refresh-all-cards');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', handleRefreshCards);
        }

        // Location filter change - handle both daily and monthly selects
        const locationFilter = document.getElementById('filter-location');
        const locationFilterMonthly = document.getElementById('filter-location-monthly');
        
        if (locationFilter) {
            locationFilter.addEventListener('change', handleLocationChange);
        }
        if (locationFilterMonthly) {
            locationFilterMonthly.addEventListener('change', handleLocationChange);
        }

        // Time period buttons - daily section
        const dailyBtn = document.getElementById('btn-daily-view');
        const monthlyBtn = document.getElementById('btn-monthly-view');
        
        if (dailyBtn) {
            dailyBtn.addEventListener('click', () => handleViewModeChange('daily'));
        }
        if (monthlyBtn) {
            monthlyBtn.addEventListener('click', () => handleViewModeChange('monthly'));
        }

        // Time period buttons - monthly section
        const dailyBtnMonthly = document.getElementById('btn-daily-view-monthly');
        const monthlyBtnMonthly = document.getElementById('btn-monthly-view-monthly');
        
        if (dailyBtnMonthly) {
            dailyBtnMonthly.addEventListener('click', () => handleViewModeChange('daily'));
        }
        if (monthlyBtnMonthly) {
            monthlyBtnMonthly.addEventListener('click', () => handleViewModeChange('monthly'));
        }

        // Month and year filters
        const monthFilter = document.getElementById('filter-month');
        const yearFilter = document.getElementById('filter-year');
        const yearFilterMonthly = document.getElementById('filter-year-monthly');
        
        if (monthFilter) {
            monthFilter.addEventListener('change', handleMonthYearChange);
        }
        if (yearFilter) {
            yearFilter.addEventListener('change', handleMonthYearChange);
        }
        if (yearFilterMonthly) {
            yearFilterMonthly.addEventListener('change', handleYearChangeMonthly);
        }
    }

    // ==================== EVENT HANDLERS ====================
    async function handleRefreshCards() {
        await loadLocationCards();
    }

    async function handleLocationChange(e) {
        const selectedValue = e.target.value;
        
        if (selectedValue === 'all') {
            state.filters.locations = ['all'];
        } else if (selectedValue) {
            state.filters.locations = [selectedValue];
        } else {
            state.filters.locations = [];
        }
        
        // Sync both dropdowns
        const selectDaily = document.getElementById('filter-location');
        const selectMonthly = document.getElementById('filter-location-monthly');
        
        if (selectDaily && selectDaily.value !== selectedValue) {
            selectDaily.value = selectedValue;
        }
        if (selectMonthly && selectMonthly.value !== selectedValue) {
            selectMonthly.value = selectedValue;
        }
        
        await loadCharts();
    }

    async function handleViewModeChange(mode) {
        state.filters.viewMode = mode;
        
        // Toggle UI
        const dailySection = document.getElementById('daily-chart-section');
        const monthlySection = document.getElementById('monthly-chart-section');
        
        // Update buttons in both sections
        const dailyBtn = document.getElementById('btn-daily-view');
        const monthlyBtn = document.getElementById('btn-monthly-view');
        const dailyBtnMonthly = document.getElementById('btn-daily-view-monthly');
        const monthlyBtnMonthly = document.getElementById('btn-monthly-view-monthly');
        
        if (mode === 'daily') {
            dailySection.style.display = 'block';
            monthlySection.style.display = 'none';
            
            if (dailyBtn) dailyBtn.classList.add('active');
            if (monthlyBtn) monthlyBtn.classList.remove('active');
            if (dailyBtnMonthly) dailyBtnMonthly.classList.add('active');
            if (monthlyBtnMonthly) monthlyBtnMonthly.classList.remove('active');
        } else {
            dailySection.style.display = 'none';
            monthlySection.style.display = 'block';
            
            if (monthlyBtn) monthlyBtn.classList.add('active');
            if (dailyBtn) dailyBtn.classList.remove('active');
            if (monthlyBtnMonthly) monthlyBtnMonthly.classList.add('active');
            if (dailyBtnMonthly) dailyBtnMonthly.classList.remove('active');
        }
        
        await loadCharts();
    }

    async function handleMonthYearChange() {
        const monthFilter = document.getElementById('filter-month');
        const yearFilter = document.getElementById('filter-year');
        
        if (monthFilter && yearFilter) {
            state.filters.month = parseInt(monthFilter.value);
            state.filters.year = parseInt(yearFilter.value);
            
            console.log('[Water Report] Month/Year changed:', state.filters.month, state.filters.year);
            
            // Reload both cards and charts
            await Promise.all([
                loadLocationCards(),
                loadCharts()
            ]);
        }
    }

    async function handleYearChangeMonthly() {
        const yearFilterMonthly = document.getElementById('filter-year-monthly');
        
        if (yearFilterMonthly) {
            state.filters.year = parseInt(yearFilterMonthly.value);
            
            console.log('[Water Report] Year changed:', state.filters.year);
            
            // Also sync with daily year filter
            const yearFilter = document.getElementById('filter-year');
            if (yearFilter && yearFilter.value !== yearFilterMonthly.value) {
                yearFilter.value = yearFilterMonthly.value;
            }
            
            if (state.filters.viewMode === 'monthly') {
                await loadCharts();
            }
        }
    }

    // ==================== DATA FETCHING ====================
    /**
     * Load location cards with monthly summary
     */
    async function loadLocationCards() {
        const container = document.getElementById('location-cards-grid');
        if (!container) return;
        
        try {
            state.loading.cards = true;
            showLoadingState(container, 'Loading location data...');
            
            // Fetch with month and year filters
            const month = state.filters.month;
            const year = state.filters.year;
            console.log('[Water Report] Fetching location summary for:', month, '/', year);
            const response = await fetch(`${CONFIG.api.locationsSummary}?month=${month}&year=${year}`);
            
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const data = await response.json();
            console.log('[Water Report] Location summary received:', data);

            if (data.locations && data.locations.length > 0) {
                // Generate color map for consistency
                state.data.colorMap = generateLocationColorMap(data.locations);
                
                // Render cards
                renderLocationCards(container, data.locations);
                
                console.log('[Water Report] Rendered', data.locations.length, 'location cards');
            } else {
                showNoDataState(container, 'No location data available');
            }
        } catch (err) {
            console.error('[Water Report] Error loading location cards:', err);
            showErrorState(container, 'Failed to load location data: ' + err.message);
        } finally {
            state.loading.cards = false;
        }
    }

    /**
     * Load location filter dropdown
     */
    async function loadLocationFilter() {
        try {
            console.log('[Water Report] Fetching locations for filter...');
            const response = await fetch(CONFIG.api.locations);
            const data = await response.json();
            console.log('[Water Report] Locations received:', data);
            
            // Update both daily and monthly selects
            const selectDaily = document.getElementById('filter-location');
            const selectMonthly = document.getElementById('filter-location-monthly');
            
            if (data.locations) {
                state.data.allLocations = data.locations;
                
                // Render options for both selects
                if (selectDaily) {
                    renderLocationFilter(selectDaily, data.locations);
                }
                if (selectMonthly) {
                    renderLocationFilter(selectMonthly, data.locations);
                }
                
                console.log('[Water Report] Filter initialized with', data.locations.length, 'locations');
            }
        } catch (err) {
            console.error('[Water Report] Error loading location filter:', err);
        }
    }

    /**
     * Load both charts in parallel
     */
    async function loadCharts() {
        state.loading.charts = true;
        
        // Load ApexCharts library if needed
        if (typeof ApexCharts === 'undefined') {
            await loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
        }
        
        try {
            // Fetch both datasets in parallel
            const [dailyData, monthlyData] = await Promise.all([
                fetchDailyVolume(state.filters.month, state.filters.year),
                fetchMonthlyVolume(state.filters.year)
            ]);
            
            // Render charts (only update the visible one)
            if (state.filters.viewMode === 'daily') {
                renderDailyChart(dailyData);
            } else {
                renderMonthlyChart(monthlyData);
            }
            
        } catch (err) {
            console.error('[Water Report] Error loading charts:', err);
        } finally {
            state.loading.charts = false;
        }
    }

    /**
     * Fetch daily volume data
     */
    async function fetchDailyVolume(month, year) {
        const locationsParam = state.filters.locations.includes('all') || state.filters.locations.length === 0 
            ? 'all' 
            : state.filters.locations.join(',');
        
        console.log('[Water Report] Fetching daily volume:', { month, year, locationsParam });
        
        const response = await fetch(
            `${CONFIG.api.dailyVolume}?month=${month}&year=${year}&locations=${locationsParam}`
        );
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const result = await response.json();
        console.log('[Water Report] Daily volume data received:', result);
        
        return result.data || [];
    }

    /**
     * Fetch monthly volume data
     */
    async function fetchMonthlyVolume(year) {
        const locationsParam = state.filters.locations.includes('all') || state.filters.locations.length === 0 
            ? 'all' 
            : state.filters.locations.join(',');
        
        console.log('[Water Report] Fetching monthly volume:', { year, locationsParam });
        
        const response = await fetch(
            `${CONFIG.api.monthlyVolume}?year=${year}&locations=${locationsParam}`
        );
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const result = await response.json();
        console.log('[Water Report] Monthly volume data received:', result);
        
        return result.data || [];
    }

    /**
     * Create a location card element with assigned color
     */
    function createLocationCard(location, color) {
        const card = document.createElement('div');
        card.className = 'location-card';
        card.style.borderLeft = `4px solid ${color}`;
        
        // Safe value extraction with defaults
        const locationName = location.location || 'Unknown';
        // Determine available numeric fields. 'total' may be provided by backend; 'monthly_volume_m3' is consumed volume.
        const totalValue = Number(location.total ?? location.total_m3 ?? location.total_volume_m3 ?? location.cumulative_total ?? 0);
        const consumeValue = Number(location.consume_m3 ?? location.monthly_volume_m3 ?? location.total_volume_m3 ?? 0);

        card.innerHTML = `
            <div class="location-card-header">
                <i class="fas fa-tint location-icon" style="color: ${color};"></i>
                <div class="location-name" style="color: ${color}; font-weight: 700;">${escapeHtml(locationName)}</div>
            </div>
            <div class="location-card-body">
                <div class="metric-row">
                    <span class="metric-label">Total</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(totalValue, 2)}<span class="metric-unit">m³</span></span>
                </div>
                <div class="metric-row">
                    <span class="metric-label">Consume</span>
                    <span class="metric-value" style="color: ${color};">${formatNumber(consumeValue, 2)}<span class="metric-unit">m³</span></span>
                </div>
            </div>
        `;
        
        return card;
    }

    // ==================== RENDERING ====================
    /**
     * Render location cards efficiently
     */
    function renderLocationCards(container, locations) {
        const fragment = document.createDocumentFragment();
        
        locations.forEach(loc => {
            const color = state.data.colorMap[loc.location] || '#3498db';
            const card = createLocationCard(loc, color);
            fragment.appendChild(card);
        });
        
        container.innerHTML = '';
        container.appendChild(fragment);
    }

    /**
     * Render location filter options
     */
    function renderLocationFilter(select, locations) {
        const fragment = document.createDocumentFragment();
        
        // Add "All" option
        const allOption = document.createElement('option');
        allOption.value = 'all';
        allOption.textContent = 'All Locations';
        fragment.appendChild(allOption);
        
        // Add location options
        locations.forEach(loc => {
            const option = document.createElement('option');
            option.value = loc;
            option.textContent = loc;
            fragment.appendChild(option);
        });
        
        select.innerHTML = '';
        select.appendChild(fragment);
    }

    /**
     * Render daily volume chart using ApexCharts
     */
    function renderDailyChart(data) {
        const chartDiv = document.getElementById('daily-volume-chart');
        if (!chartDiv) {
            console.error('[Water Report] Daily chart div not found');
            return;
        }
        
        console.log('[Water Report] Rendering daily chart with', data.length, 'records');

        if (!data || data.length === 0) {
            showNoDataState(chartDiv, 'No data available for selected period');
            return;
        }

        // Group data by location and collect all unique dates
        const locationMap = {};
        const allDatesSet = new Set();
        
        data.forEach(row => {
            if (!locationMap[row.location]) {
                locationMap[row.location] = { dates: [], volumes: [] };
            }
            locationMap[row.location].dates.push(row.date);
            locationMap[row.location].volumes.push(row.consume_m3 ?? row.total_volume_m3 ?? 0);
            allDatesSet.add(row.date);
        });

        // Sort dates chronologically
        const allDates = Array.from(allDatesSet).sort();

        // Create series for each location aligned with all dates
        const series = Object.keys(locationMap).map(location => {
            const locationData = locationMap[location];
            const dataArray = allDates.map(date => {
                const idx = locationData.dates.indexOf(date);
                return idx >= 0 ? locationData.volumes[idx] : 0;
            });
            
            return {
                name: location,
                data: dataArray
            };
        });

        const options = {
            series: series,
            chart: {
                type: 'bar',
                height: CONFIG.chart.height,
                fontFamily: CONFIG.chart.fontFamily,
                toolbar: {
                    show: true,
                    tools: {
                        download: true,
                        selection: false,
                        zoom: false,
                        zoomin: true,
                        zoomout: true,
                        pan: false,
                        reset: true
                    }
                }
            },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: state.filters.locations.includes('all') ? '70%' : '85%',
                    borderRadius: 4
                }
            },
            dataLabels: {
                enabled: false
            },
            colors: Object.keys(locationMap).map((loc, index) => 
                state.data.colorMap?.[loc] || CONFIG.colors.palette[index % CONFIG.colors.palette.length]
            ),
            xaxis: {
                categories: allDates.map(d => {
                    const date = new Date(d);
                    const month = date.toLocaleString('en-US', { month: 'short' });
                    const day = String(date.getDate()).padStart(2, '0');
                    return `${month} ${day}`;
                }),
                title: {
                    text: 'Date'
                },
                labels: {
                    rotate: 0,
                    rotateAlways: false
                }
            },
            yaxis: {
                title: {
                    text: 'Volume (m³)'
                },
                labels: {
                    formatter: function(val) {
                        return formatNumber(val, 2);
                    }
                }
            },
            tooltip: {
                shared: true,
                intersect: false,
                x: {
                    format: 'dd MMM yyyy'
                },
                y: {
                    formatter: function(val) {
                        return formatNumber(val, 2) + ' m³';
                    }
                }
            },
            legend: {
                position: 'top',
                horizontalAlign: 'left'
            }
        };

        // Update or create chart
        if (state.charts.daily) {
            state.charts.daily.updateOptions(options, true);
        } else {
            chartDiv.innerHTML = '';
            state.charts.daily = new ApexCharts(chartDiv, options);
            state.charts.daily.render();
        }
    }

    /**
     * Render monthly volume chart using ApexCharts
     */
    function renderMonthlyChart(data) {
        const chartDiv = document.getElementById('monthly-volume-chart');
        if (!chartDiv) {
            console.error('[Water Report] Monthly chart div not found');
            return;
        }
        
        console.log('[Water Report] Rendering monthly chart with', data.length, 'records');

        if (!data || data.length === 0) {
            showNoDataState(chartDiv, 'No data available for selected year');
            return;
        }

        // Group data by location and collect all unique months
        const locationMap = {};
        const allMonthsSet = new Set();
        
        data.forEach(row => {
            if (!locationMap[row.location]) {
                locationMap[row.location] = { months: [], volumes: [] };
            }
            const monthStr = `${row.year}-${String(row.month).padStart(2, '0')}`;
            locationMap[row.location].months.push(monthStr);
            locationMap[row.location].volumes.push(row.consume_m3 ?? row.total_volume_m3 ?? 0);
            allMonthsSet.add(monthStr);
        });

        // Sort months chronologically
        const allMonths = Array.from(allMonthsSet).sort();

        // Create series for each location aligned with all months
        const series = Object.keys(locationMap).map(location => {
            const locationData = locationMap[location];
            const dataArray = allMonths.map(month => {
                const idx = locationData.months.indexOf(month);
                return idx >= 0 ? locationData.volumes[idx] : 0;
            });
            
            return {
                name: location,
                data: dataArray
            };
        });

        const options = {
            series: series,
            chart: {
                type: 'bar',
                height: CONFIG.chart.height,
                fontFamily: CONFIG.chart.fontFamily,
                toolbar: {
                    show: true,
                    tools: {
                        download: true,
                        selection: false,
                        zoom: false,
                        zoomin: true,
                        zoomout: true,
                        pan: false,
                        reset: true
                    }
                }
            },
            plotOptions: {
                bar: {
                    horizontal: false,
                    columnWidth: state.filters.locations.includes('all') ? '70%' : '85%',
                    borderRadius: 4
                }
            },
            dataLabels: {
                enabled: false
            },
            colors: Object.keys(locationMap).map((loc, index) => 
                state.data.colorMap?.[loc] || CONFIG.colors.palette[index % CONFIG.colors.palette.length]
            ),
            xaxis: {
                categories: allMonths.map(m => {
                    const [year, month] = m.split('-');
                    const date = new Date(year, parseInt(month) - 1);
                    const monthName = date.toLocaleString('en-US', { month: 'short' });
                    return `${monthName} ${year}`;
                }),
                title: {
                    text: 'Month'
                }
            },
            yaxis: {
                title: {
                    text: 'Volume (m³)'
                },
                labels: {
                    formatter: function(val) {
                        return formatNumber(val, 2);
                    }
                }
            },
            tooltip: {
                shared: true,
                intersect: false,
                x: {
                    format: 'MMM yyyy'
                },
                y: {
                    formatter: function(val) {
                        return formatNumber(val, 2) + ' m³';
                    }
                }
            },
            legend: {
                position: 'top',
                horizontalAlign: 'left'
            }
        };

        // Update or create chart
        if (state.charts.monthly) {
            state.charts.monthly.updateOptions(options, true);
        } else {
            chartDiv.innerHTML = '';
            state.charts.monthly = new ApexCharts(chartDiv, options);
            state.charts.monthly.render();
        }
    }

    // ==================== UI STATE HELPERS ====================
    /**
     * Show loading state
     */
    function showLoadingState(container, message = 'Loading...') {
        container.innerHTML = `
            <div class="loading-spinner">
                <i class="fas fa-spinner fa-spin fa-2x"></i>
                <p>${message}</p>
            </div>
        `;
    }

    /**
     * Show no data state
     */
    function showNoDataState(container, message = 'No data available') {
        container.innerHTML = `<div class="no-data">${escapeHtml(message)}</div>`;
    }

    /**
     * Show error state
     */
    function showErrorState(container, message) {
        container.innerHTML = `<div class="error-message">${escapeHtml(message)}</div>`;
    }

    // ==================== UTILITIES ====================
    /**
     * Generate consistent color map for locations
     */
    function generateLocationColorMap(locations) {
        const colorMap = {};
        locations.forEach((loc, index) => {
            const locationName = typeof loc === 'string' ? loc : loc.location;
            colorMap[locationName] = CONFIG.colors.palette[index % CONFIG.colors.palette.length];
        });
        return colorMap;
    }

    /**
     * Format date as YYYY-MM-DD
     */
    function formatDate(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    /**
     * Format number with commas and decimal places
     */
    function formatNumber(value, decimals = 2) {
        if (value === null || value === undefined || isNaN(value)) return '0';
        return Number(value).toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
    }

    /**
     * Escape HTML to prevent XSS
     */
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Load external script dynamically
     */
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }

})();
