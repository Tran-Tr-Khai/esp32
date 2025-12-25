/**
 * Water Analytics Dashboard JavaScript (Modular Version)
 * Coordinates tab switching, data fetching, and delegates rendering to modules
 */

// Global chart instances
let charts = {};

// Current active tab
let currentTab = 'raw-data';

// Current loaded data
let currentData = null;

/**
 * Initialize on page load
 */
document.addEventListener('DOMContentLoaded', function() {
    initializeTabs();
    // initializeDateFilters(); // Commented out as requested
    
    // Add event listener to refresh button
    /* Commented out as requested
    const refreshBtn = document.getElementById('water-refresh-btn');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', loadWaterAnalytics);
    }
    */
});

/**
 * Initialize tab switching functionality
 */
function initializeTabs() {
    const tabButtons = document.querySelectorAll('.water-nav .nav-tab');
    
    tabButtons.forEach(button => {
        button.addEventListener('click', function() {
            const targetTab = this.getAttribute('data-tab');
            
            // Update active button
            tabButtons.forEach(btn => btn.classList.remove('active'));
            this.classList.add('active');
            
            // Update active content
            document.querySelectorAll('.tab-content').forEach(content => {
                content.classList.remove('active');
            });
            
            const targetContent = document.getElementById(targetTab + '-tab');
            if (targetContent) {
                targetContent.classList.add('active');
                currentTab = targetTab;
                
                // Load data when switching to analytics tabs
                if (targetTab !== 'raw-data') {
                    if (currentData) {
                        renderCurrentTab();
                    } else {
                        loadWaterAnalytics();
                    }
                }
            }
        });
    });
}

/**
 * Initialize date filters with default values
 */
/* Commented out as requested
function initializeDateFilters() {
    const toDateInput = document.getElementById('water-to-date');
    const fromDateInput = document.getElementById('water-from-date');
    
    if (toDateInput && fromDateInput) {
        // Set default to date (today)
        const today = new Date();
        toDateInput.value = formatDate(today);
        
        // Set default from date (30 days ago)
        const thirtyDaysAgo = new Date(today);
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        fromDateInput.value = formatDate(thirtyDaysAgo);
    }
}
*/

/**
 * Format date to YYYY-MM-DD
 */
function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Load water analytics data from API
 */
async function loadWaterAnalytics() {
    // const fromDate = document.getElementById('water-from-date')?.value;
    // const toDate = document.getElementById('water-to-date')?.value;
    
    // Default to last 30 days since filters are commented out
    const today = new Date();
    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const fromDate = formatDate(thirtyDaysAgo);
    const toDate = formatDate(today);
    
    const refreshBtn = document.getElementById('water-refresh-btn');
    
    /* Commented out as requested
    if (!fromDate || !toDate) {
        alert('Please select both from and to dates');
        return;
    }
    */
    
    // Show loading state
    if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
    }
    
    try {
        const response = await fetch(`/cms/api/water-analytics?fromDate=${fromDate}&toDate=${toDate}`);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        currentData = data;
        
        // Update common UI elements (alerts and KPIs shared across tabs)
        // updateAlerts(data.alerts); // Commented out as requested
        updateKPIs(data.kpis);
        
        // Render current tab
        renderCurrentTab();
        
    } catch (error) {
        console.error('Error loading water analytics:', error);
        showError('Failed to load water analytics data. Please check console for details.');
    } finally {
        // Reset button state
        if (refreshBtn) {
            refreshBtn.disabled = false;
            refreshBtn.innerHTML = '<i class="fas fa-sync-alt"></i> Refresh Data';
        }
    }
}

/**
 * Render current active tab
 */
function renderCurrentTab() {
    if (!currentData || !currentData.logs) {
        showEmptyState();
        return;
    }

    // Destroy existing charts
    destroyAllCharts();

    // Render based on active tab
    switch(currentTab) {
        case 'ro-system':
            window.ROSystem.init(currentData.logs, charts);
            break;
        case 'wastewater':
            window.WastewaterTreatment.init(currentData.logs, charts);
            break;
        case 'cost-energy':
            window.CostEnergy.init(currentData.logs, charts);
            break;
    }
}

/**
 * Destroy all existing charts
 */
function destroyAllCharts() {
    Object.values(charts).forEach(chart => {
        if (chart && typeof chart.destroy === 'function') {
            chart.destroy();
        }
    });
    charts = {};
}

/**
 * Update alert cards
 */
/* Commented out as requested
function updateAlerts(alerts) {
    const alertCards = document.getElementById('alert-cards');
    if (!alertCards) return;
    
    if (!alerts || alerts.length === 0) {
        alertCards.innerHTML = `
            <div class="alert-placeholder">
                <i class="fas fa-check-circle"></i>
                All systems operating normally
            </div>
        `;
        return;
    }
    
    alertCards.innerHTML = alerts.map(alert => `
        <div class="alert-card ${alert.type}">
            <div class="alert-icon">
                <i class="${alert.icon}"></i>
            </div>
            <div class="alert-content">
                <div class="alert-category">${alert.category}</div>
                <div class="alert-message">${alert.message}</div>
                <div class="alert-detail">${alert.detail}</div>
            </div>
        </div>
    `).join('');
}
*/

/**
 * Update KPI cards with latest known values and timestamps
 */
function updateKPIs(kpis) {
    if (!kpis) return;
    
    // Water Loss
    updateKPICard('kpi-water-loss', 'kpi-water-status', 'kpi-water-timestamp', null,
        kpis.water_loss.value, 'm³',
        kpis.water_loss.value <= 50 ? 'excellent' :
        kpis.water_loss.value <= 100 ? 'good' : 'warning',
        kpis.water_loss.value <= 50 ? 'Normal' :
        kpis.water_loss.value <= 100 ? 'Acceptable' : 'High Loss',
        kpis.water_loss.date
    );
    
    // Energy Intensity
    updateKPICard('kpi-energy-intensity', 'kpi-energy-status', 'kpi-energy-timestamp', null,
        kpis.energy_intensity.value, 'kWh/m³',
        kpis.energy_intensity.value <= 2 ? 'excellent' :
        kpis.energy_intensity.value <= 4 ? 'good' : 'warning',
        kpis.energy_intensity.value <= 2 ? 'Efficient' :
        kpis.energy_intensity.value <= 4 ? 'Normal' : 'High Usage',
        kpis.energy_intensity.date
    );
    
    // PAC Dosage
    const pacStatus = kpis.pac_change !== null && Math.abs(kpis.pac_change) > 20 ? 'warning' : 'good';
    const pacStatusText = kpis.pac_change !== null && Math.abs(kpis.pac_change) > 20 ? 'Check Operation' : 'Normal';
    const pacSubtitle = kpis.pac_previous && kpis.pac_previous.value !== null
        ? `Previous: ${formatNumber(kpis.pac_previous.value)} (${formatChange(kpis.pac_change)})`
        : 'No previous data';
    
    updateKPICard('kpi-pac-dosage', 'kpi-pac-status', 'kpi-pac-timestamp', 'kpi-pac-subtitle',
        kpis.pac_dosage.value, 'kg/m³',
        pacStatus, pacStatusText,
        kpis.pac_dosage.date,
        pacSubtitle
    );
}

/**
 * Helper function to update a KPI card with timestamp
 */
function updateKPICard(valueId, statusId, timestampId, subtitleId, value, unit, statusClass, statusText, date, subtitle) {
    const valueEl = document.getElementById(valueId);
    const statusEl = document.getElementById(statusId);
    const timestampEl = document.getElementById(timestampId);
    const subtitleEl = subtitleId ? document.getElementById(subtitleId) : null;
    
    if (valueEl) {
        valueEl.textContent = value !== null && value !== undefined ? value.toFixed(2) : '--';
    }
    
    if (statusEl) {
        statusEl.textContent = statusText;
        statusEl.className = `kpi-status ${statusClass}`;
    }
    
    if (timestampEl && date) {
        timestampEl.textContent = formatTimestamp(date);
        timestampEl.style.display = 'block';
    } else if (timestampEl) {
        timestampEl.textContent = 'No data';
        timestampEl.style.display = 'block';
    }
    
    if (subtitleEl) {
        subtitleEl.textContent = subtitle || 'No data';
        subtitleEl.style.display = 'block';
    }
}

/**
 * Format timestamp as "X days ago" or date
 */
function formatTimestamp(dateString) {
    if (!dateString) return 'Unknown';
    
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = now - date;
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays === 0) {
        return 'Today';
    } else if (diffDays === 1) {
        return 'Yesterday';
    } else if (diffDays < 7) {
        return `${diffDays} days ago`;
    } else if (diffDays < 30) {
        const weeks = Math.floor(diffDays / 7);
        return `${weeks} week${weeks > 1 ? 's' : ''} ago`;
    } else {
        return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }
}

function formatChange(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return '0.0%';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(1)}%`;
}

function formatNumber(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return '--';
    return Number(value).toFixed(3);
}

/**
 * Show empty state when no data
 */
function showEmptyState() {
    const message = `
        <div class="empty-state" style="text-align: center; padding: 60px 20px;">
            <i class="fas fa-database" style="font-size: 48px; color: #ccc; margin-bottom: 20px;"></i>
            <h3>No Data Available</h3>
            <p>No water logs found for the selected date range</p>
        </div>
    `;
    
    // Show in current tab's main container
    const container = document.querySelector(`#${currentTab}-tab .analytics-container`);
    if (container) {
        const chartsSection = container.querySelector('.charts-section');
        if (chartsSection) {
            chartsSection.innerHTML = message;
        }
    }
}

/**
 * Show error message
 */
function showError(message) {
    const alertCards = document.getElementById('alert-cards');
    if (alertCards) {
        alertCards.innerHTML = `
            <div class="alert-card critical">
                <div class="alert-icon">
                    <i class="fas fa-exclamation-triangle"></i>
                </div>
                <div class="alert-content">
                    <div class="alert-category">ERROR</div>
                    <div class="alert-message">Failed to Load Data</div>
                    <div class="alert-detail">${message}</div>
                </div>
            </div>
        `;
    }
}
