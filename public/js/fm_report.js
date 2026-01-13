// Water Report & Data - Frontend Controller
(function() {
    'use strict';

    // State
    let currentLocations = [];
    let allLocations = [];
    let dailyChart = null;
    let monthlyChart = null;
    let colorMapGlobal = null; // shared color map to keep card/chart colors consistent

    // Initialize on page load
    document.addEventListener('DOMContentLoaded', async function() {
        await loadLocationCards();
        await loadLocationFilter();
        setupEventListeners();
        
        // Load initial charts with current month
        const today = new Date();
        const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
        loadDailyChart(formatDate(firstDay), formatDate(today));
        loadMonthlyChart(today.getFullYear());
    });

    /**
     * Setup event listeners
     */
    function setupEventListeners() {
        // Refresh cards button
        const refreshBtn = document.getElementById('refresh-all-cards');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                loadLocationCards();
            });
        }

        // Location filter change
        const locationFilter = document.getElementById('filter-location');
        if (locationFilter) {
            locationFilter.addEventListener('change', (e) => {
                const selectedValue = e.target.value;
                if (selectedValue === 'all') {
                    currentLocations = ['all'];
                } else if (selectedValue) {
                    // For single selection, create array with that location
                    currentLocations = [selectedValue];
                } else {
                    currentLocations = [];
                }
                updateCharts();
            });
        }

        // Time period buttons
        const dailyBtn = document.getElementById('btn-daily-view');
        const monthlyBtn = document.getElementById('btn-monthly-view');
        
        if (dailyBtn) {
            dailyBtn.addEventListener('click', () => {
                document.getElementById('daily-chart-section').style.display = 'block';
                document.getElementById('monthly-chart-section').style.display = 'none';
                dailyBtn.classList.add('active');
                monthlyBtn.classList.remove('active');
                updateCharts();
            });
        }

        if (monthlyBtn) {
            monthlyBtn.addEventListener('click', () => {
                document.getElementById('daily-chart-section').style.display = 'none';
                document.getElementById('monthly-chart-section').style.display = 'block';
                monthlyBtn.classList.add('active');
                dailyBtn.classList.remove('active');
                updateCharts();
            });
        }
    }

    /**
     * Update both charts based on current filter
     */
    function updateCharts() {
        const today = new Date();
        const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
        loadDailyChart(formatDate(firstDay), formatDate(today));
        loadMonthlyChart(today.getFullYear());
    }

    /**
     * Load location cards with monthly summary
     */
    async function loadLocationCards() {
        const container = document.getElementById('location-cards-grid');
        
        try {
            container.innerHTML = '<div class="loading-spinner"><i class="fas fa-spinner fa-spin fa-2x"></i><p>Loading...</p></div>';
            
            console.log('[Water Report] Fetching location summary...');
            const response = await fetch('/water/api/report/all_locations_summary');
            
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            const data = await response.json();
            console.log('[Water Report] Location summary received:', data);

            if (data.locations && data.locations.length > 0) {
                console.log('[Water Report] Rendering', data.locations.length, 'location cards');
                // Generate color map for all locations
                const colorMap = generateLocationColorMap(data.locations);
                colorMapGlobal = colorMap;

                container.innerHTML = '';
                data.locations.forEach(loc => {
                    const color = colorMap[loc.location] || '#3498db';
                    const card = createLocationCard(loc, color);
                    container.appendChild(card);
                });
            } else {
                console.warn('[Water Report] No location data in response');
                container.innerHTML = '<div class="no-data">No location data available</div>';
            }
        } catch (err) {
            console.error('[Water Report] Error loading location cards:', err);
            container.innerHTML = '<div class="error-message">Failed to load location data: ' + err.message + '</div>';
        }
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

    /**
     * Load location filter dropdown
     */
    async function loadLocationFilter() {
        try {
            console.log('[Water Report] Fetching locations for filter...');
            const response = await fetch('/water/api/report/locations');
            const data = await response.json();
            console.log('[Water Report] Locations received:', data);
            
            const select = document.getElementById('filter-location');
            if (select && data.locations) {
                allLocations = data.locations;
                
                // Clear and add options
                select.innerHTML = '<option value="all">All Locations</option>';
                data.locations.forEach(loc => {
                    const option = document.createElement('option');
                    option.value = loc;
                    option.textContent = loc;
                    select.appendChild(option);
                });

                // Set default to "all"
                currentLocations = ['all'];
                console.log('[Water Report] Filter initialized with', data.locations.length, 'locations');
            }
        } catch (err) {
            console.error('[Water Report] Error loading location filter:', err);
        }
    }

    /**
     * Load daily volume chart
     */
    async function loadDailyChart(fromDate, toDate) {
        try {
            const locationsParam = currentLocations.includes('all') || currentLocations.length === 0 
                ? 'all' 
                : currentLocations.join(',');
            
            console.log('[Water Report] Loading daily chart:', { fromDate, toDate, locationsParam });
            const response = await fetch(`/water/api/report/daily_volume?from=${fromDate}&to=${toDate}&locations=${locationsParam}`);
            const result = await response.json();
            console.log('[Water Report] Daily volume data received:', result);

            if (result.data && result.data.length > 0) {
                renderDailyChart(result.data);
            } else {
                console.warn('[Water Report] No daily data for period');
                const chartDiv = document.getElementById('daily-volume-chart');
                if (chartDiv) {
                    chartDiv.innerHTML = '<div class="no-data">No data available for selected period</div>';
                }
            }
        } catch (err) {
            console.error('[Water Report] Error loading daily chart:', err);
            const chartDiv = document.getElementById('daily-volume-chart');
            if (chartDiv) {
                chartDiv.innerHTML = '<div class="error-message">Failed to load chart: ' + err.message + '</div>';
            }
        }
    }

    /**
     * Load monthly volume chart
     */
    async function loadMonthlyChart(year) {
        try {
            const locationsParam = currentLocations.includes('all') || currentLocations.length === 0 
                ? 'all' 
                : currentLocations.join(',');
            
            console.log('[Water Report] Loading monthly chart:', { year, locationsParam });
            const response = await fetch(`/water/api/report/monthly_volume?year=${year}&locations=${locationsParam}`);
            const result = await response.json();
            console.log('[Water Report] Monthly volume data received:', result);

            if (result.data && result.data.length > 0) {
                renderMonthlyChart(result.data);
            } else {
                console.warn('[Water Report] No monthly data for year');
                const chartDiv = document.getElementById('monthly-volume-chart');
                if (chartDiv) {
                    chartDiv.innerHTML = '<div class="no-data">No data available for selected year</div>';
                }
            }
        } catch (err) {
            console.error('[Water Report] Error loading monthly chart:', err);
            const chartDiv = document.getElementById('monthly-volume-chart');
            if (chartDiv) {
                chartDiv.innerHTML = '<div class="error-message">Failed to load chart: ' + err.message + '</div>';
            }
        }
    }

    /**
     * Render daily volume bar chart
     * When "all" is selected, show all locations as separate bars
     */
    function renderDailyChart(data) {
        const chartDiv = document.getElementById('daily-volume-chart');
        if (!chartDiv) {
            console.error('[Water Report] Chart div not found');
            return;
        }
        
        if (!window.Plotly) {
            console.error('[Water Report] Plotly not loaded');
            chartDiv.innerHTML = '<div class="error-message">Chart library not loaded</div>';
            return;
        }
        
        console.log('[Water Report] Rendering daily chart with', data.length, 'records');

        // Clear any loading spinner / previous content and purge previous Plotly plot
        try {
            if (window.Plotly && chartDiv.data) {
                Plotly.purge(chartDiv);
            }
        } catch (e) {
            console.warn('[Water Report] Error purging previous plot (continuing)', e);
        }
        chartDiv.innerHTML = '';

        // Group data by location
        const locationMap = {};
        data.forEach(row => {
            if (!locationMap[row.location]) {
                locationMap[row.location] = { dates: [], volumes: [] };
            }
            locationMap[row.location].dates.push(row.date);
            // use consume_m3 (delta) returned by backend; keep fallback for older alias
            locationMap[row.location].volumes.push(row.consume_m3 ?? row.total_volume_m3 ?? 0);
        });

        // Create traces for each location
        const traces = [];
        const colorMap = colorMapGlobal || generateLocationColorMap(allLocations.map(loc => ({ location: loc })));
        
        Object.keys(locationMap).forEach(location => {
            traces.push({
                name: location,
                x: locationMap[location].dates,
                y: locationMap[location].volumes,
                type: 'bar',
                marker: {
                    color: colorMap[location] || '#3498db'
                }
            });
        });

        const layout = {
            title: 'Daily Water Volume by Location',
            xaxis: { title: 'Date', type: 'date', tickformat: '%b %d' }, // show 'Jan 12' (no year)
            yaxis: { title: 'Volume (m³)' },
            barmode: currentLocations.includes('all') ? 'group' : 'stack',
            showlegend: true,
            legend: { orientation: 'h', y: -0.2 }
        };

        Plotly.newPlot(chartDiv, traces, layout, {
            responsive: true,
            displaylogo: false,
            modeBarButtons: [[ 'zoomIn2d', 'zoomOut2d', 'toImage' ]]
        });
        dailyChart = chartDiv;
    }

    /**
     * Render monthly volume bar chart
     * When "all" is selected, show all locations as separate bars
     */
    function renderMonthlyChart(data) {
        const chartDiv = document.getElementById('monthly-volume-chart');
        if (!chartDiv) {
            console.error('[Water Report] Chart div not found');
            return;
        }
        
        if (!window.Plotly) {
            console.error('[Water Report] Plotly not loaded');
            chartDiv.innerHTML = '<div class="error-message">Chart library not loaded</div>';
            return;
        }
        
        console.log('[Water Report] Rendering monthly chart with', data.length, 'records');

        // Clear any loading spinner / previous content and purge previous Plotly plot
        try {
            if (window.Plotly && chartDiv.data) {
                Plotly.purge(chartDiv);
            }
        } catch (e) {
            console.warn('[Water Report] Error purging previous plot (continuing)', e);
        }
        chartDiv.innerHTML = '';

        // Group data by location
        const locationMap = {};
        data.forEach(row => {
            if (!locationMap[row.location]) {
                locationMap[row.location] = { months: [], volumes: [] };
            }
            // use first day of month so Plotly treats value as a date (avoid showing time)
            locationMap[row.location].months.push(`${row.year}-${String(row.month).padStart(2, '0')}-01`);
            // use consume_m3 (delta) returned by backend; keep fallback for older alias
            locationMap[row.location].volumes.push(row.consume_m3 ?? row.total_volume_m3 ?? 0);
        });

        // Create traces for each location
        const traces = [];
        const colorMap = colorMapGlobal || generateLocationColorMap(allLocations.map(loc => ({ location: loc })));
        
        Object.keys(locationMap).forEach(location => {
            traces.push({
                name: location,
                x: locationMap[location].months,
                y: locationMap[location].volumes,
                type: 'bar',
                marker: {
                    color: colorMap[location] || '#3498db'
                }
            });
        });

        const layout = {
            title: 'Monthly Water Volume by Location',
            xaxis: { title: 'Month', type: 'date', tickformat: '%b %Y' }, // show 'Jan 2026', no time
            yaxis: { title: 'Volume (m³)' },
            barmode: currentLocations.includes('all') ? 'group' : 'stack',
            showlegend: true,
            legend: { orientation: 'h', y: -0.2 }
        };

        Plotly.newPlot(chartDiv, traces, layout, {
            responsive: true,
            displaylogo: false,
            modeBarButtons: [[ 'zoomIn2d', 'zoomOut2d', 'toImage' ]]
        });
        monthlyChart = chartDiv;
    }

    /**
     * Generate consistent color map for locations
     */
    function generateLocationColorMap(locations) {
        const colors = [
            '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
            '#1abc9c', '#34495e', '#e67e22', '#16a085', '#c0392b'
        ];
        
        const colorMap = {};
        locations.forEach((loc, index) => {
            const locationName = typeof loc === 'string' ? loc : loc.location;
            colorMap[locationName] = colors[index % colors.length];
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

})();
