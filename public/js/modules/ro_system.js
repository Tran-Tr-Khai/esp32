/**
 * RO System Module
 * Handles RO system chart rendering and efficiency table updates
 */

window.ROSystem = {
    charts: {},

    /**
     * Initialize RO System module
     */
    init(logs, globalCharts) {
        this.charts = globalCharts;
        this.renderROPerformanceChart(logs);
        this.renderROMaintenanceChart(logs);
        this.renderROChemicalsChart(logs);
        this.updateROEfficiencyTable();
    },

    /**
     * RO Protection Chemicals Chart
     */
    renderROChemicalsChart(logs) {
        const ctx = document.getElementById('chart-ro-chemicals');
        if (!ctx) return;
        
        const labels = logs.map(log => this.formatChartLabel(log.log_date));

        // Prepare data arrays (use 0 for missing mass values)
        const antiscale = logs.map(l => (l.ro_water_system_chemical_antiscale_100percent != null ? Number(l.ro_water_system_chemical_antiscale_100percent) : 0));
        const sbs = logs.map(l => (l.ro_water_system_chemical_sbs_10percent != null ? Number(l.ro_water_system_chemical_sbs_10percent) : 0));
        const roOutputDisplay = logs.map(l => (l.water_meter_ro_output != null ? Number(l.water_meter_ro_output) : 0));

        this.charts.roChemicals = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        type: 'bar',
                        label: 'Antiscale (kg)',
                        data: antiscale,
                        backgroundColor: 'rgba(102, 126, 234, 0.8)',
                        borderColor: '#667eea',
                        borderWidth: 1,
                        yAxisID: 'y'
                    },
                    {
                        type: 'bar',
                        label: 'SBS (kg)',
                        data: sbs,
                        backgroundColor: 'rgba(250, 112, 154, 0.8)',
                        borderColor: '#fa709a',
                        borderWidth: 1,
                        yAxisID: 'y'
                    },
                    {
                        type: 'line',
                        label: 'RO Output (m³)',
                        data: roOutputDisplay,
                        borderColor: '#4facfe',
                        backgroundColor: 'rgba(79, 172, 254, 0.1)',
                        borderWidth: 2,
                        fill: false,
                        tension: 0.2,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top' },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const label = context.dataset.label || '';
                                let value = context.raw;
                                if (value && typeof value === 'object' && 'y' in value) value = value.y;
                                if (value === null || value === undefined || Number.isNaN(Number(value))) return `${label}: -`;
                                const num = Number(value);
                                if (context.dataset.yAxisID === 'y1') {
                                    return `${label}: ${num.toFixed(2)} m³`;
                                }
                                return `${label}: ${num.toFixed(2)} kg`;
                            }
                        }
                    }
                },
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        stacked: false,
                        ticks: {
                            maxRotation: 45,
                            minRotation: 30,
                            autoSkip: true,
                            maxTicksLimit: 12
                        }
                    },
                    y: {
                        beginAtZero: true,
                        position: 'left',
                        title: { display: true, text: 'Chemical Mass (kg)' }
                    },
                    y1: {
                        beginAtZero: true,
                        position: 'right',
                        title: { display: true, text: 'RO Output (m³)' },
                        grid: { drawOnChartArea: false }
                    }
                }
            }
        });
    },

    /**
     * RO Operation Performance Chart
     * Dual-axis: Bar for Water Output (m³), Line for Energy Intensity (kWh/m³)
     */
    renderROPerformanceChart(logs) {
        const ctx = document.getElementById('chart-ro-performance');
        if (!ctx) return;

        const labels = logs.map(log => this.formatChartLabel(log.log_date));
        const waterOutput = logs.map(log => log.water_meter_ro_output || 0);
        const energyIntensity = logs.map(log => 
            (log.water_meter_ro_output > 0) ? (log.ro_water_system_electric_kwh / log.water_meter_ro_output) : 0
        );

        this.charts.roPerformance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        type: 'bar',
                        label: 'Water Output (m³)',
                        data: waterOutput,
                        backgroundColor: 'rgba(79, 172, 254, 0.8)',
                        borderColor: '#4facfe',
                        borderWidth: 1,
                        yAxisID: 'y'
                    },
                    {
                        type: 'line',
                        label: 'Energy Intensity (kWh/m³)',
                        data: energyIntensity,
                        borderColor: '#fa709a',
                        backgroundColor: 'rgba(250, 112, 154, 0.1)',
                        borderWidth: 2,
                        fill: false,
                        tension: 0.3,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top' },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const label = context.dataset.label || '';
                                const value = context.raw;
                                if (value === null || value === undefined || Number.isNaN(Number(value))) {
                                    return `${label}: -`;
                                }
                                if (context.dataset.yAxisID === 'y1') {
                                    return `${label}: ${Number(value).toFixed(3)} kWh/m³`;
                                }
                                return `${label}: ${Number(value).toFixed(2)} m³`;
                            }
                        }
                    }
                },
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        ticks: {
                            maxRotation: 45,
                            minRotation: 30
                        }
                    },
                    y: {
                        beginAtZero: true,
                        position: 'left',
                        title: { display: true, text: 'Water Output (m³)' }
                    },
                    y1: {
                        beginAtZero: true,
                        position: 'right',
                        title: { display: true, text: 'Energy Intensity (kWh/m³)' },
                        grid: { drawOnChartArea: false }
                    }
                }
            }
        });
    },

    /**
     * RO Maintenance & Cleaning Chart
     * Stacked bar chart showing cleaning chemicals consumption
     */
    renderROMaintenanceChart(logs) {
        const ctx = document.getElementById('chart-ro-maintenance');
        if (!ctx) return;

        const labels = logs.map(log => this.formatChartLabel(log.log_date));
        const alum = logs.map(log => log.dirty_water_system_chemical_alum_17percent || 0);
        const chlorine = logs.map(log => log.dirty_water_system_chemical_chemical_clorine_70percent_kg || 0);
        const lime = logs.map(log => log.dirty_water_system_chemical_caoh2_kg || 0);
        const h2so4 = logs.map(log => log.dirty_water_system_chemical_h2so4 || 0);

        this.charts.roMaintenance = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Alum (kg)',
                        data: alum,
                        backgroundColor: 'rgba(102, 126, 234, 0.8)',
                        borderColor: '#667eea',
                        borderWidth: 1
                    },
                    {
                        label: 'Chlorine/NaOCl (kg)',
                        data: chlorine,
                        backgroundColor: 'rgba(250, 112, 154, 0.8)',
                        borderColor: '#fa709a',
                        borderWidth: 1
                    },
                    {
                        label: 'Ca(OH)₂/Lime (kg)',
                        data: lime,
                        backgroundColor: 'rgba(48, 207, 208, 0.8)',
                        borderColor: '#30cfd0',
                        borderWidth: 1
                    },
                    {
                        label: 'H₂SO₄ (kg)',
                        data: h2so4,
                        backgroundColor: 'rgba(255, 183, 77, 0.8)',
                        borderColor: '#ffb74d',
                        borderWidth: 1
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'top' },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        callbacks: {
                            label: function(context) {
                                const label = context.dataset.label || '';
                                const value = context.raw;
                                if (value === null || value === undefined || Number.isNaN(Number(value))) {
                                    return `${label}: -`;
                                }
                                return `${label}: ${Number(value).toFixed(2)} kg`;
                            }
                        }
                    }
                },
                interaction: { mode: 'index', intersect: false },
                scales: {
                    x: {
                        stacked: true,
                        ticks: {
                            maxRotation: 45,
                            minRotation: 30
                        }
                    },
                    y: {
                        stacked: true,
                        beginAtZero: true,
                        title: { display: true, text: 'Chemical Consumption (kg)' }
                    }
                }
            }
        });
    },

    /**
     * Update RO Efficiency Table (fetches refill-based data)
     */
    async updateROEfficiencyTable() {
        const tbody = document.getElementById('ro-efficiency-body');
        if (!tbody) return;

        try {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center">Loading summary data...</td></tr>';
            
            const response = await fetch('/cms/api/ro-efficiency-refill');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            
            const data = await response.json();
            
            if (!data || data.length === 0) {
                tbody.innerHTML = '<tr><td colspan="6" class="text-center">No refill events found</td></tr>';
                return;
            }

            tbody.innerHTML = data.map(row => {
                const startDate = new Date(row.refill_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
                const endDate = row.next_refill_date 
                    ? new Date(row.next_refill_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                    : 'Present';
                const period = `${startDate} → ${endDate} (${row.period_days || 0}d)`;
                
                return `
                    <tr>
                        <td>${period}</td>
                        <td class="text-end">${(row.total_ro_output || 0).toFixed(2)}</td>
                        <td class="text-end">${(row.antiscale_refilled || 0).toFixed(2)}</td>
                        <td class="text-end">${(row.sbs_refilled || 0).toFixed(2)}</td>
                        <td class="text-end">${(row.antiscale_rate || 0).toFixed(4)}</td>
                        <td class="text-end">${(row.sbs_rate || 0).toFixed(4)}</td>
                    </tr>
                `;
            }).join('');
        } catch (error) {
            console.error('Error loading RO efficiency table:', error);
            tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger">Error loading data</td></tr>';
        }
    },

    /**
     * Format chart label for x-axis
     */
    formatChartLabel(dateString) {
        if (!dateString) return '';
        const d = new Date(dateString);
        if (Number.isNaN(d.getTime())) return dateString;

        const now = new Date();
        const monthsDiff = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());

        const opts = monthsDiff > 6
            ? { day: '2-digit', month: 'short', year: 'numeric' }
            : { day: '2-digit', month: 'short' };

        return d.toLocaleDateString('en-GB', opts);
    },

    /**
     * Destroy charts
     */
    destroy() {
        if (this.charts.roChemicals) {
            this.charts.roChemicals.destroy();
            delete this.charts.roChemicals;
        }
        if (this.charts.roPerformance) {
            this.charts.roPerformance.destroy();
            delete this.charts.roPerformance;
        }
        if (this.charts.roMaintenance) {
            this.charts.roMaintenance.destroy();
            delete this.charts.roMaintenance;
        }
    }
};
