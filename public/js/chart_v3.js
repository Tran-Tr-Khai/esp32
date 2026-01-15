class UniversalDashboard {
    constructor(config) {
        // Deep merge configuration with defaults
        this.config = this._deepMerge({
            chartId: 'universal-dashboard',
            
            // API Endpoints Configuration
            api: {
                locations: '',
                params: '',
                history: '',
                devices: ''
            },
            
            // DOM Selector IDs (without #)
            selectors: {
                locationSelect: 'dashboard-loc',
                deviceSelect: 'dashboard-id',
                fromInput: 'dashboard-from',
                toInput: 'dashboard-to',
                exceptInput: 'dashboard-except',
                exceptList: 'dashboard-except-list',
                paramsMenu: 'menuParams',
                paramsToggle: 'btnParamsToggle',
                updateBtn: 'btn-update'
            },
            
            // Query Parameter Keys for API requests
            queryParams: {
                location: 'location',
                id: 'id',
                param: 'param',
                from: 'from',
                to: 'to',
                granularity: 'granularity'
            },
            
            // Default Values
            defaults: {
                location: null,
                id: null,
                param: null
            },
            
            // Adapter Functions - Transform API responses to standard format
            adapters: {
                // Transform locations API response to array
                transformLocations: (data) => data.locations || data,
                
                // Transform params API response to array of {key, label, unit}
                transformParams: (data) => data.params || data,
                
                // Transform devices API response to array
                transformDevices: (data) => data.devices || data,
                
                // Transform history API response to series array
                transformHistory: (data) => data.series || []
            },
            
            // Hook Functions - Custom behavior injection points
            hooks: {
                // Determine if device selection is required for a location
                isDeviceRequired: (location) => true,
                
                // Extract unit from parameter object
                extractUnit: (p) => {
                    let unit = p.unit || p.uom || p.unit_name || null;
                    if (!unit && p.label) {
                        const m = p.label.match(/\[([^\]]+)\]/);
                        if (m) unit = m[1].trim();
                    }
                    return unit;
                },
                
                // Called before fetching data (can modify request params)
                onBeforeFetch: null,
                
                // Called when location changes
                onLocationChange: null,
                
                // Determine granularity based on selected parameters
                getGranularity: (selectedParams) => 'raw',
                
                // Validate date range (return false to cancel request)
                validateDateRange: (dates) => {
                    if (dates.length > 7) {
                        return confirm(`Warning: ${dates.length} days selected. This may be slow. Continue?`);
                    }
                    return true;
                },
                
                // Custom chart options modifier
                modifyChartOptions: (options, date, params) => options
            }
        }, config);

        // Internal State
        this.apexCharts = {};
        this.paramMeta = {};
        this.exceptDates = new Set();
        this._fpFrom = null;
        this._fpTo = null;
        this._fpExcept = null;
    }

    /**
     * Deep merge utility for configuration objects
     * @private
     */
    _deepMerge(target, source) {
        const output = Object.assign({}, target);
        if (this._isObject(target) && this._isObject(source)) {
            Object.keys(source).forEach(key => {
                if (this._isObject(source[key])) {
                    if (!(key in target)) {
                        Object.assign(output, { [key]: source[key] });
                    } else {
                        output[key] = this._deepMerge(target[key], source[key]);
                    }
                } else {
                    Object.assign(output, { [key]: source[key] });
                }
            });
        }
        return output;
    }

    _isObject(item) {
        return item && typeof item === 'object' && !Array.isArray(item);
    }

    // --- UTILITY METHODS ---
    
    /**
     * Get local date string in YYYY-MM-DD format
     */
    getLocalDateStr(dateObj = new Date()) {
        const offset = dateObj.getTimezoneOffset();
        const localDate = new Date(dateObj.getTime() - (offset * 60 * 1000));
        return localDate.toISOString().split('T')[0];
    }

    /**
     * Generate array of date strings between from and to (inclusive)
     */
    datesBetween(from, to) {
        const res = [];
        const cur = new Date(from);
        const end = new Date(to);
        while (cur <= end) {
            res.push(this.getLocalDateStr(cur));
            cur.setDate(cur.getDate() + 1);
        }
        return res;
    }

    /**
     * Fetch JSON from API endpoint
     */
    async fetchJson(url) {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`API Error: ${resp.statusText}`);
        return resp.json();
    }

    /**
     * Get DOM element by selector key
     */
    getEl(key) {
        return document.getElementById(this.config.selectors[key]);
    }

    // --- INITIALIZATION ---
    
    /**
     * Initialize the dashboard - load data, setup UI, attach events
     */
    async init() {
        try {
            // Load ApexCharts if not available
            if (typeof ApexCharts === 'undefined') {
                await this.loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
            }

            // Fetch initial data
            const [locResp, paramsResp] = await Promise.all([
                this.fetchJson(this.config.api.locations),
                this.fetchJson(this.config.api.params)
            ]);

            const locations = this.config.adapters.transformLocations(locResp);
            const params = this.config.adapters.transformParams(paramsResp);

            // Setup UI controls
            this.setupControls(locations, params);
            this.setupEventHandlers();

            // Apply defaults and initial load
            await this.applyDefaults();
            this.updateChart();

        } catch (e) {
            console.error('UniversalDashboard init failed:', e);
        }
    }

    /**
     * Setup UI controls with initial data
     */
    setupControls(locations, params) {
        const locSelect = this.getEl('locationSelect');
        const menuParams = this.getEl('paramsMenu');
        const fromInput = this.getEl('fromInput');
        const toInput = this.getEl('toInput');
        const deviceSelect = this.getEl('deviceSelect');

        // Populate location dropdown
        if (locSelect) {
            if (Array.isArray(locations)) {
                locSelect.innerHTML = locations.map(l => {
                    const val = typeof l === 'string' ? l : (l.id || l.value);
                    const label = typeof l === 'string' ? l : (l.name || l.label);
                    return `<option value="${val}">${label}</option>`;
                }).join('');
            }
        }

        // Initialize device dropdown to be location-dependent
        if (deviceSelect) {
            deviceSelect.innerHTML = '<option value="">Select location first</option>';
            deviceSelect.disabled = true;
            deviceSelect.style.opacity = '0.5';
        }

        // Render parameter checkboxes
        if (menuParams) {
            this.renderParamCheckboxes(params);
        }

        // Initialize date inputs with today
        const today = this.getLocalDateStr();
        if (fromInput && !fromInput.value) fromInput.value = today;
        if (toInput && !toInput.value) toInput.value = today;

        // Initialize date pickers
        this.initFlatpickr();
        this.updateDropdownLabel();
    }

    /**
     * Render parameter checkboxes
     */
    renderParamCheckboxes(params) {
        const menuParams = this.getEl('paramsMenu');
        if (!menuParams) return;

        menuParams.innerHTML = params.map(p => {
            const unit = this.config.hooks.extractUnit(p);
            this.paramMeta[p.key] = { label: p.label, unit };
            return `
                <div class="form-check mb-1">
                    <input class="form-check-input param-checkbox" type="checkbox" 
                           value="${p.key}" id="chk-${p.key}" style="cursor: pointer;">
                    <label class="form-check-label w-100" style="cursor: pointer; user-select: none;" 
                           for="chk-${p.key}">${p.label}</label>
                </div>
            `;
        }).join('');
    }

    /**
     * Initialize Flatpickr date pickers
     */
    initFlatpickr() {
        if (!window.flatpickr) return;
        
        const fromInput = this.getEl('fromInput');
        const toInput = this.getEl('toInput');
        const exceptInput = this.getEl('exceptInput');
        const todayIso = this.getLocalDateStr();

        if (fromInput) {
            this._fpFrom = flatpickr(fromInput, {
                dateFormat: 'Y-m-d',
                altInput: true,
                altFormat: 'Y/m/d',
                defaultDate: fromInput.value || null,
                maxDate: todayIso,
                onChange: (selectedDates, dateStr) => {
                    if (this._fpTo) this._fpTo.set('minDate', dateStr);
                    this.syncExceptDates();
                }
            });
        }

        if (toInput) {
            this._fpTo = flatpickr(toInput, {
                dateFormat: 'Y-m-d',
                altInput: true,
                altFormat: 'Y/m/d',
                defaultDate: toInput.value || null,
                maxDate: todayIso,
                onChange: (selectedDates, dateStr) => {
                    if (this._fpFrom) this._fpFrom.set('maxDate', dateStr);
                    this.syncExceptDates();
                }
            });
        }

        if (exceptInput) {
            this._fpExcept = flatpickr(exceptInput, {
                mode: 'multiple',
                dateFormat: 'Y-m-d',
                altInput: true,
                altFormat: 'Y/m/d',
                allowInput: false,
                maxDate: todayIso,
                onChange: (selectedDates, dateStr) => {
                    this.exceptDates = new Set(selectedDates.map(d => this.getLocalDateStr(d)));
                    this.renderExceptList();
                }
            });
        }
    }

    /**
     * Apply default values from configuration
     */
    async applyDefaults() {
        const locSelect = this.getEl('locationSelect');
        
        // Apply default location
        if (locSelect && this.config.defaults.location) {
            const optionExists = [...locSelect.options].some(o => o.value === this.config.defaults.location);
            if (optionExists) {
                locSelect.value = this.config.defaults.location;
                await this.handleLocationChange(this.config.defaults.location);
                
                // Apply default device
                const deviceSelect = this.getEl('deviceSelect');
                if (deviceSelect && this.config.defaults.id) {
                    deviceSelect.value = this.config.defaults.id;
                }
            }
        }

        // Apply default parameter
        if (this.config.defaults.param) {
            const chk = document.querySelector(`input.param-checkbox[value="${this.config.defaults.param}"]`);
            if (chk) {
                chk.checked = true;
                this.updateDropdownLabel();
                this.handleParamChangeEvent();
            }
        }
    }

    /**
     * Setup event handlers for UI interactions
     */
    setupEventHandlers() {
        const locSelect = this.getEl('locationSelect');
        const updateBtn = this.getEl('updateBtn');
        const paramsToggle = this.getEl('paramsToggle');
        const paramsMenu = this.getEl('paramsMenu');

        // Location change handler
        if (locSelect) {
            locSelect.addEventListener('change', (e) => this.handleLocationChange(e.target.value));
        }

        // Update button handler
        if (updateBtn) {
            updateBtn.addEventListener('click', () => this.updateChart());
        }

        // Parameters dropdown toggle
        if (paramsToggle && paramsMenu) {
            paramsToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                const isVisible = paramsMenu.style.display === 'block';
                paramsMenu.style.display = isVisible ? 'none' : 'block';
                if (!isVisible) paramsMenu.classList.add('show');
                else paramsMenu.classList.remove('show');
            });
            
            paramsMenu.addEventListener('click', (e) => e.stopPropagation());
            
            document.addEventListener('click', () => {
                paramsMenu.style.display = 'none';
                paramsMenu.classList.remove('show');
            });
        }

        // Delegate param checkbox changes
        if (paramsMenu) {
            paramsMenu.addEventListener('change', (e) => {
                if (e.target.classList.contains('param-checkbox')) {
                    this.handleParamChangeEvent();
                    this.updateDropdownLabel();
                }
            });
        }
    }

    /**
     * Handle location selection change
     */
    async handleLocationChange(location) {
        const currentCheckedParams = Array.from(document.querySelectorAll('.param-checkbox:checked'))
                                          .map(cb => cb.value);                  
        const isReq = this.config.hooks.isDeviceRequired(location);
        const deviceSelect = this.getEl('deviceSelect');

        if (deviceSelect) {
            if (!isReq) {
                deviceSelect.disabled = true;
                deviceSelect.innerHTML = '<option value="">N/A</option>';
                deviceSelect.style.opacity = '0.5';
            } else {
                deviceSelect.disabled = false;
                deviceSelect.style.opacity = '1';
                await this.populateDevices(location);
            }
        }

        // Reload parameters for specific location
        await this.reloadParams(location);
        if (currentCheckedParams.length > 0) {
            let restoreCounts = 0; 
            currentCheckedParams.forEach(val => {
                const chk = document.querySelector(`input.param-checkbox[value="${val}"]`);
                if (chk) { 
                    chk.checked = true;
                    restoreCounts++;
                }
            });

            if (restoreCounts > 0) {
                this.handleParamChangeEvent();
                this.updateDropdownLabel();
            }
        }
        
        // Call custom hook
        if (this.config.hooks.onLocationChange) {
            this.config.hooks.onLocationChange(location);
        }
    }

    /**
     * Populate devices dropdown for selected location
     */
    async populateDevices(location) {
        const sel = this.getEl('deviceSelect');
        if (!sel) return;
        // If no location provided, don't fetch global device list — require user to select location first
        if (!location) {
            sel.innerHTML = '<option value="">Select location first</option>';
            sel.disabled = true;
            sel.style.opacity = '0.5';
            return;
        }

        sel.innerHTML = '<option value="">Loading...</option>';
        sel.disabled = true;
        sel.style.opacity = '1';

        try {
            const resp = await this.fetchJson(
                `${this.config.api.devices}?${this.config.queryParams.location}=${encodeURIComponent(location)}`
            );
            const list = this.config.adapters.transformDevices(resp);

            sel.innerHTML = `<option value="">-- Select Device --</option>` + 
                (Array.isArray(list) ? list.map(d => {
                    const id = d.id || d.pm_id || d;
                    const name = d.name || d.pm_name || id;
                    return `<option value="${id}">${name}</option>`;
                }).join('') : '');
        } catch (err) {
            sel.innerHTML = '<option value="">Error loading</option>';
            console.error('populateDevices failed:', err);
        } finally {
            sel.disabled = false;
            sel.style.opacity = '1';
        }
    }

    /**
     * Reload parameters for selected location
     */
    async reloadParams(location) {
        try {
            const url = `${this.config.api.params}?${this.config.queryParams.location}=${encodeURIComponent(location)}`;
            const resp = await this.fetchJson(url);
            const params = this.config.adapters.transformParams(resp);
            this.renderParamCheckboxes(params);
        } catch (e) {
            console.error('reloadParams failed:', e);
        }
    }

    /**
     * Handle parameter checkbox changes - enforce unit matching
     */
    handleParamChangeEvent() {
        const checkboxes = Array.from(document.querySelectorAll('.param-checkbox'));
        const checked = checkboxes.filter(chk => chk.checked);
        
        // If nothing checked, enable all
        if (checked.length === 0) {
            checkboxes.forEach(chk => {
                chk.disabled = false;
                const wrapper = chk.closest('.form-check');
                if (wrapper) wrapper.style.opacity = '';
            });
            return;
        }

        // Get unit of first checked parameter
        const firstKey = checked[0].value;
        const requiredUnit = this.paramMeta[firstKey]?.unit;

        // Enable/disable others based on unit match
        checkboxes.forEach(chk => {
            if (chk.checked) return; // Keep checked ones enabled
            
            const unit = this.paramMeta[chk.value]?.unit;
            const wrapper = chk.closest('.form-check');
            
            if (requiredUnit === undefined || unit === requiredUnit) {
                chk.disabled = false;
                if (wrapper) wrapper.style.opacity = '';
            } else {
                chk.disabled = true;
                if (wrapper) wrapper.style.opacity = '0.45';
            }
        });
    }

    /**
     * Update dropdown label based on selected parameters
     */
    updateDropdownLabel() {
        const btn = this.getEl('paramsToggle');
        if (!btn) return;
        
        const checked = document.querySelectorAll('.param-checkbox:checked');
        
        if (checked.length === 0) {
            btn.textContent = 'Select parameters';
        } else if (checked.length === 1) {
            btn.textContent = checked[0].nextElementSibling.textContent;
        } else {
            btn.textContent = `${checked.length} params selected`;
        }
    }

    /**
     * Render exception dates list as badges
     */
    renderExceptList() {
        const el = this.getEl('exceptList');
        if (!el) return;
        
        el.innerHTML = '';
        Array.from(this.exceptDates).sort().forEach(d => {
            const badge = document.createElement('span');
            badge.className = 'badge bg-secondary me-1';
            badge.style.cursor = 'pointer';
            badge.textContent = d;
            badge.addEventListener('click', () => {
                this.exceptDates.delete(d);
                if (this._fpExcept) {
                    this._fpExcept.setDate(Array.from(this.exceptDates).sort(), true);
                }
                this.renderExceptList();
            });
            el.appendChild(badge);
        });
    }

    /**
     * Sync exception dates with from/to range
     */
    syncExceptDates() {
        if (!this._fpFrom || !this._fpTo) return;
        
        const f = this._fpFrom.input.value;
        const t = this._fpTo.input.value;
        if (!f || !t) return;
        
        // Remove dates outside range
        for (const d of Array.from(this.exceptDates)) {
            if (d < f || d > t) this.exceptDates.delete(d);
        }
        
        // Update exception picker constraints
        if (this._fpExcept) {
            this._fpExcept.set('minDate', f);
            this._fpExcept.set('maxDate', t);
            this._fpExcept.setDate(Array.from(this.exceptDates).sort(), true);
        }
        
        this.renderExceptList();
    }

    // --- CHART RENDERING LOGIC ---
    
    /**
     * Update chart - fetch data and render
     */
    async updateChart() {
        const loc = this.getEl('locationSelect')?.value;
        const id = this.getEl('deviceSelect')?.value;
        const from = this.getEl('fromInput')?.value;
        const to = this.getEl('toInput')?.value;
        const selectedParams = Array.from(document.querySelectorAll('.param-checkbox:checked'))
            .map(c => c.value);

        // Validate inputs
        const isReq = this.config.hooks.isDeviceRequired(loc);
        if ((isReq && !id) || !from || !to) {
            console.warn('Missing required inputs');
            return;
        }
        if (selectedParams.length === 0) {
            console.warn('No parameters selected');
            return;
        }

        // Show loading state
        const btn = this.getEl('updateBtn');
        const originalHtml = btn?.innerHTML;
        if (btn) {
            btn.innerHTML = 'Loading...';
            btn.disabled = true;
        }

        try {
            const dates = this.datesBetween(from, to)
                .filter(d => !this.exceptDates.has(d));
            
            // Validate date range
            if (this.config.hooks.validateDateRange && 
                !this.config.hooks.validateDateRange(dates)) {
                return;
            }

            // Build parallel requests
            const requests = [];
            const useRaw = this.config.hooks.getGranularity ? 
                this.config.hooks.getGranularity(selectedParams) === 'raw' : true;
            
            for (const d of dates) {
                for (const p of selectedParams) {
                    let url = `${this.config.api.history}?${this.config.queryParams.param}=${encodeURIComponent(p)}&${this.config.queryParams.from}=${d}&${this.config.queryParams.to}=${d}`;
                    
                    if (isReq) {
                        url += `&${this.config.queryParams.id}=${encodeURIComponent(id)}`;
                    } else {
                        url += `&${this.config.queryParams.location}=${encodeURIComponent(loc)}`;
                    }
                    
                    if (useRaw) {
                        url += `&${this.config.queryParams.granularity}=raw`;
                    }
                    
                    requests.push({ 
                        date: d, 
                        param: p, 
                        promise: this.fetchJson(url) 
                    });
                }
            }

            // Execute all requests in parallel
            const results = await Promise.all(
                requests.map(r => r.promise.catch(e => ({ error: e })))
            );

            // Organize results by date
            const dataMapByDate = {};
            results.forEach((res, i) => {
                const req = requests[i];
                if (!dataMapByDate[req.date]) dataMapByDate[req.date] = {};
                dataMapByDate[req.date][req.param] = this.config.adapters.transformHistory(res);
            });

            // Clear existing charts
            const wrapper = document.getElementById(`${this.config.chartId}-wrapper`);
            if (wrapper) {
                Object.values(this.apexCharts).forEach(ch => { 
                    try { ch.destroy(); } catch(e){} 
                });
                this.apexCharts = {};
                wrapper.innerHTML = '';
            }

            // Render charts for each date
            for (const d of dates) {
                this.renderBeautifulChart(d, selectedParams, dataMapByDate[d]);
            }

        } catch (err) {
            console.error('updateChart failed:', err);
        } finally {
            if (btn) {
                btn.innerHTML = originalHtml;
                btn.disabled = false;
            }
        }
    }

    /**
     * Render beautiful ApexChart for a specific date
     */
    renderBeautifulChart(date, paramKeys, dataMap) {
        const container = document.getElementById(`${this.config.chartId}-wrapper`);
        if (!container) return;

        // Create card container
        const card = document.createElement('div');
        card.className = 'card mb-4 shadow-sm border-0';
        card.innerHTML = `
            <div class="card-header bg-white border-0 py-3">
                <div class="d-flex align-items-center">
                    <h6 class="m-0 ms-2 font-weight-bold text-primary">Date: ${date}</h6>
                </div>
            </div>
            <div class="card-body">
                <div id="chart-container-${date}"></div>
            </div>
        `;
        container.appendChild(card);
        
        // No feather icons here — skip replacing to avoid injecting SVGs

        // Prepare series data
        const series = [];
        let anyTimestamped = false;
        
        // Determine hourCount for hourly charts
        let hourCount = 24;
        const todayStr = this.getLocalDateStr();
        if (date === todayStr) {
            hourCount = new Date().getHours() + 1;
            if (hourCount < 1) hourCount = 1;
        }

        // Build series for each parameter
        paramKeys.forEach(p => {
            const data = dataMap[p] || [];
            const isFlow = (p === 'flow');
            
            if (data.length > 0 && data[0].timestamp) {
                // Timestamped data (raw)
                anyTimestamped = true;
                const mainData = data.map(item => ({ 
                    x: item.timestamp, 
                    y: item.value === null ? null : parseFloat(item.value) 
                }));
                
                if (isFlow) {
                    // Create separate series for positive and negative values with smooth transitions
                    const positiveData = [];
                    const negativeData = [];
                    
                    for (let i = 0; i < mainData.length; i++) {
                        const curr = mainData[i];
                        const next = i < mainData.length - 1 ? mainData[i + 1] : null;
                        
                        if (curr.y !== null) {
                            if (curr.y >= 0) {
                                positiveData.push(curr);
                                // Check for transition to negative
                                if (next && next.y !== null && next.y < 0) {
                                    // Interpolate zero crossing point
                                    const ratio = curr.y / (curr.y - next.y);
                                    const currTime = new Date(curr.x).getTime();
                                    const nextTime = new Date(next.x).getTime();
                                    const zeroTime = currTime + (nextTime - currTime) * ratio;
                                    const zeroPoint = { x: zeroTime, y: 0 };
                                    positiveData.push(zeroPoint);
                                    negativeData.push(zeroPoint);
                                }
                            } else {
                                negativeData.push(curr);
                                // Check for transition to positive
                                if (next && next.y !== null && next.y >= 0) {
                                    // Interpolate zero crossing point
                                    const ratio = -curr.y / (next.y - curr.y);
                                    const currTime = new Date(curr.x).getTime();
                                    const nextTime = new Date(next.x).getTime();
                                    const zeroTime = currTime + (nextTime - currTime) * ratio;
                                    const zeroPoint = { x: zeroTime, y: 0 };
                                    negativeData.push(zeroPoint);
                                    positiveData.push(zeroPoint);
                                }
                            }
                        }
                    }
                    
                    series.push({
                        name: this.paramMeta[p]?.label || p,
                        data: positiveData
                    });
                    series.push({
                        name: `${this.paramMeta[p]?.label || p} (Minus)`,
                        data: negativeData,
                        color: '#dc3545'  // Red color for negative flow
                    });
                } else {
                    series.push({
                        name: this.paramMeta[p]?.label || p,
                        data: mainData
                    });
                }
            } else {
                // Hourly aggregated data — use null for missing hours so they aren't plotted
                let hourlyData = Array.from({ length: hourCount }, () => null);
                if (Array.isArray(data)) {
                    data.forEach(row => {
                        const h = Number(row.hour);
                        if (Number.isFinite(h) && h >= 0 && h < hourCount) {
                            hourlyData[h] = row.value === null ? null : parseFloat(row.value);
                        }
                    });
                }
                
                if (isFlow) {
                    // Create separate series for positive and negative values with smooth transitions
                    const positiveData = [];
                    const negativeData = [];
                    
                    for (let i = 0; i < hourlyData.length; i++) {
                        const curr = hourlyData[i];
                        const next = i < hourlyData.length - 1 ? hourlyData[i + 1] : null;
                        
                        if (curr !== null) {
                            if (curr >= 0) {
                                positiveData[i] = curr;
                                // Check for transition to negative
                                if (next !== null && next < 0) {
                                    positiveData[i] = curr;
                                    negativeData[i] = null;
                                } else {
                                    positiveData[i] = curr;
                                    negativeData[i] = null;
                                }
                            } else {
                                negativeData[i] = curr;
                                positiveData[i] = null;
                            }
                        } else {
                            positiveData[i] = null;
                            negativeData[i] = null;
                        }
                    }
                    
                    series.push({
                        name: this.paramMeta[p]?.label || p,
                        data: positiveData
                    });
                    series.push({
                        name: `${this.paramMeta[p]?.label || p} (Minus)`,
                        data: negativeData,
                        color: '#dc3545'  // Red color for negative flow
                    });
                } else {
                    series.push({
                        name: this.paramMeta[p]?.label || p,
                        data: hourlyData
                    });
                }
            }
        });

        // Check if 'flow' parameter is included
        const hasFlow = paramKeys.some(p => p === 'flow');

        // Build chart options
        let options = {
            series: series,
            chart: {
                type: 'line',
                height: 350,
                fontFamily: 'Nunito, sans-serif',
                toolbar: { 
                    show: true,
                    tools: {
                        selection: false, 
                        zoom: false, 
                        zoomin: true, 
                        zoomout: true, 
                        pan: false, 
                        reset: true
                    }
                },
                animations: { enabled: true }
            },
            colors: [
                '#1f77b4', '#ff7f0e', '#27AE60', '#d62728', 
                '#9467bd', '#8c564b', '#7f7f7f', '#bcbd22', '#17becf'
            ],
            stroke: { curve: 'smooth', width: 1 },
            fill: { type: 'solid', opacity: 1 },
            xaxis: anyTimestamped ? 
                { type: 'datetime' } : 
                { 
                    categories: Array.from({length: hourCount}, (_, i) => `${i}:00`), 
                    tooltip: { enabled: false } 
                },
            yaxis: {
                min: hasFlow ? undefined : 0,  // Allow negative values for flow parameter
                labels: { formatter: val => (val === null || val === undefined) ? '' : Number(val).toFixed(2) }, 
                title: { 
                    text: this.paramMeta[paramKeys[0]]?.unit || '' 
                }
            },
            grid: { 
                borderColor: '#e3e6f0', 
                strokeDashArray: 4 
            },
            markers: { 
                size: 0, 
                hover: { size: 6 }
            },
            tooltip: {
                theme: 'light',
                y: { formatter: val => (val === null || val === undefined) ? 'N/A' : Number(val).toFixed(2) }
            },
            legend: { 
                position: 'bottom', 
                horizontalAlign: 'left' 
            },
            annotations: hasFlow ? {
                yaxis: [{
                    y: 0,
                    strokeDashArray: 2,
                    borderColor: '#999',
                    label: {
                        borderColor: '#999',
                        style: {
                            color: '#fff',
                            background: '#999',
                            fontSize: '10px'
                        },
                        text: 'Zero line'
                    }
                }]
            } : undefined
        };

        // Apply custom chart modifications hook
        if (this.config.hooks.modifyChartOptions) {
            options = this.config.hooks.modifyChartOptions(options, date, paramKeys);
        }

        // Render chart
        const chart = new ApexCharts(
            document.querySelector(`#chart-container-${date}`), 
            options
        );
        
        chart.render().then(() => {
            this.attachWheelPrevention(`#chart-container-${date}`);
        });
        
        this.apexCharts[date] = chart;
    }

    /**
     * Prevent mouse wheel zoom on charts
     */
    attachWheelPrevention(selector) {
        try {
            const chartDiv = document.querySelector(selector);
            const svgEl = chartDiv ? chartDiv.querySelector('svg') : null;
            const cardEl = chartDiv ? chartDiv.closest('.card') : null;
            
            const preventWheel = (ev) => {
                if (ev.ctrlKey) return; // Allow Ctrl+wheel for browser zoom
                ev.preventDefault();
                ev.stopImmediatePropagation();
                return false;
            };
            
            [svgEl, chartDiv, cardEl].forEach(el => {
                if (el) {
                    el.addEventListener('wheel', preventWheel, { 
                        passive: false, 
                        capture: true 
                    });
                }
            });
        } catch (e) {
            console.warn('attachWheelPrevention failed:', e);
        }
    }

    /**
     * Load external script dynamically
     */
    loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
        });
    }
}

