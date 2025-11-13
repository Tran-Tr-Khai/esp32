// Powermeter monitoring JavaScript

class PowerMeterMonitor {
    constructor() {
        this.updateInterval = null;
        this.refreshRate = 5000; // Update every 5 seconds
        this.init();
    }

    init() {
        this.updateDateTime();
        this.startAutoUpdate();
        this.setupEventListeners();
        
        // Initial data fetch
        this.fetchPowerData();
    }

    // Update current date and time display
    updateDateTime() {
        const now = new Date();
        const options = {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        };
        
        const dateTimeStr = now.toLocaleString('vi-VN', options);
        const dateTimeElement = document.getElementById('current-datetime');
        if (dateTimeElement) {
            dateTimeElement.textContent = dateTimeStr;
        }

        // Update every second
        setTimeout(() => this.updateDateTime(), 1000);
    }

    // Start automatic data updates
    startAutoUpdate() {
        if (this.updateInterval) {
            clearInterval(this.updateInterval);
        }
        
        this.updateInterval = setInterval(() => {
            this.fetchPowerData();
        }, this.refreshRate);
    }

    // Stop automatic updates
    stopAutoUpdate() {
        if (this.updateInterval) {
            clearInterval(this.updateInterval);
            this.updateInterval = null;
        }
    }

    // Setup event listeners
    setupEventListeners() {
        // Handle page visibility change to pause/resume updates
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.stopAutoUpdate();
            } else {
                this.startAutoUpdate();
                this.fetchPowerData();
            }
        });
    }

    // Fetch power data from API
    async fetchPowerData() {
        try {
            this.updateConnectionStatus('connecting');
            
            const response = await fetch('/powermeter/api/powermeter-data');
            
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            
            const result = await response.json();
            
            if (result.success && result.data) {
                this.updateDisplay(result.data);
                this.updateConnectionStatus('connected');
            } else {
                throw new Error('Invalid data format');
            }
            
        } catch (error) {
            console.error('Error fetching power data:', error);
            this.updateConnectionStatus('disconnected');
            this.showErrorState();
        }
    }

    // Update display with new data
    updateDisplay(data) {
        // Update total power
        this.updateElement('total-power', `${data.totalPower.toFixed(2)} kW`);
        
        // Update voltage
        this.updateElement('voltage', `${data.voltage.toFixed(1)} V`);
        
        // Update current
        this.updateElement('current', `${data.current.toFixed(2)} A`);
        
        // Update frequency
        this.updateElement('frequency', `${data.frequency.toFixed(1)} Hz`);
        
        // Update power factor
        this.updateElement('power-factor', data.powerFactor.toFixed(2));
        
        // Update last update time
        const updateTime = new Date(data.timestamp);
        const timeStr = updateTime.toLocaleTimeString('vi-VN', { 
            hour: '2-digit', 
            minute: '2-digit', 
            second: '2-digit',
            hour12: false
        });
        this.updateElement('last-update', timeStr);
    }

    // Update a single element
    updateElement(elementId, value) {
        const element = document.getElementById(elementId);
        if (element) {
            element.textContent = value;
            
            // Add animation effect
            element.classList.add('updated');
            setTimeout(() => {
                element.classList.remove('updated');
            }, 300);
        }
    }

    // Update connection status indicator
    updateConnectionStatus(status) {
        const statusIndicator = document.getElementById('connection-status');
        if (!statusIndicator) return;

        // Remove all status classes
        statusIndicator.classList.remove('connected', 'disconnected', 'connecting');
        
        // Add current status class
        statusIndicator.classList.add(status);
        
        // Update status text
        const statusText = statusIndicator.querySelector('.status-text');
        if (statusText) {
            switch(status) {
                case 'connected':
                    statusText.textContent = 'Connected';
                    break;
                case 'disconnected':
                    statusText.textContent = 'Disconnected';
                    break;
                case 'connecting':
                    statusText.textContent = 'Connecting...';
                    break;
            }
        }
    }

    // Show error state
    showErrorState() {
        this.updateElement('total-power', '-- kW');
        this.updateElement('voltage', '-- V');
        this.updateElement('current', '-- A');
        this.updateElement('frequency', '-- Hz');
        this.updateElement('power-factor', '--');
        this.updateElement('last-update', '--');
    }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const monitor = new PowerMeterMonitor();
    
    // Make it globally accessible for debugging
    window.powerMeterMonitor = monitor;
});

// Add CSS for update animation
const style = document.createElement('style');
style.textContent = `
    .metric-value.updated {
        animation: highlightUpdate 0.3s ease;
    }
    
    @keyframes highlightUpdate {
        0% { background-color: transparent; }
        50% { background-color: rgba(102, 126, 234, 0.2); }
        100% { background-color: transparent; }
    }
`;
document.head.appendChild(style);
