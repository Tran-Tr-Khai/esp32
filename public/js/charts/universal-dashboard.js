const CHART_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const CHART_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: CHART_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
});
const CHART_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: CHART_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});
const CHART_HOUR_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: CHART_TIME_ZONE,
    hour: '2-digit',
    hour12: false
});

function translate(source) {
    return globalThis.AppI18n?.t?.(source) || source;
}

class UniversalDashboard {
    constructor(config = {}) {
        this.config = this._deepMerge(
            {
                chartId: 'universal-dashboard',
                api: {
                    locations: '',
                    params: '',
                    history: '',
                    devices: ''
                },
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
                queryParams: {
                    location: 'location',
                    id: 'id',
                    param: 'param',
                    from: 'from',
                    to: 'to',
                    granularity: 'granularity'
                },
                defaults: {
                    location: null,
                    id: null,
                    param: null
                },
                adapters: {
                    transformLocations: (data) => data.locations || data,
                    transformParams: (data) => data.params || data,
                    transformDevices: (data) => data.devices || data,
                    transformHistory: (data) => data.series || []
                },
                hooks: {
                    isDeviceRequired: () => true,
                    extractUnit: (p) => p.unit || p.uom || p.unit_name || null,
                    onBeforeFetch: null,
                    onLocationChange: null,
                    getGranularity: () => 'raw',
                    validateDateRange: () => true,
                    modifyChartOptions: (options) => options
                }
            },
            config
        );

        this.apexCharts = {};
        this.paramMeta = {};
        this.exceptDates = new Set();
        this._fpFrom = null;
        this._fpTo = null;
        this._fpExcept = null;
    }

    _deepMerge(target, source) {
        const output = { ...target };
        if (!this._isObject(target) || !this._isObject(source)) {
            return output;
        }

        Object.keys(source).forEach((key) => {
            if (this._isObject(source[key]) && this._isObject(target[key])) {
                output[key] = this._deepMerge(target[key], source[key]);
            } else {
                output[key] = source[key];
            }
        });
        return output;
    }

    _isObject(item) {
        return item && typeof item === 'object' && !Array.isArray(item);
    }

    formatTimestampLabel(value) {
        const numericValue = typeof value === 'number' ? value : Number(value);
        const timestamp =
            value instanceof Date
                ? value.getTime()
                : Number.isFinite(numericValue) && String(value).trim() !== ''
                  ? numericValue
                  : Date.parse(value);
        if (!Number.isFinite(timestamp)) {
            return String(value ?? '');
        }

        return CHART_TIME_FORMATTER.format(new Date(timestamp));
    }

    getChartDayBounds(date) {
        const start = Date.parse(`${date}T00:00:00+07:00`);
        if (!Number.isFinite(start)) {
            return {};
        }

        const isCurrentDate = date === this.getLocalDateStr();
        const endHour = isCurrentDate ? this.getLocalHour() : 23;
        return {
            min: start,
            max: start + (endHour + (isCurrentDate ? 0 : 1)) * 60 * 60 * 1000,
            tickAmount: isCurrentDate ? Math.max(1, endHour) : endHour + 1
        };
    }

    getLocalDateStr(dateObj = new Date()) {
        return CHART_DATE_FORMATTER.format(dateObj);
    }

    getLocalHour(dateObj = new Date()) {
        return Number(CHART_HOUR_FORMATTER.format(dateObj)) % 24;
    }

    datesBetween(from, to) {
        const result = [];
        const current = new Date(from);
        const end = new Date(to);

        while (current <= end) {
            result.push(this.getLocalDateStr(current));
            current.setDate(current.getDate() + 1);
        }

        return result;
    }

    async fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`API Error: ${response.status} ${response.statusText}`);
        }
        return response.json();
    }

    async requestApi(request, params = {}) {
        if (typeof request === 'function') {
            return request(params);
        }

        const query = new URLSearchParams(
            Object.entries(params).filter(
                ([, value]) => value !== undefined && value !== null && value !== ''
            )
        ).toString();

        return this.fetchJson(query ? `${request}?${query}` : request);
    }

    getEl(key) {
        return document.getElementById(this.config.selectors[key]);
    }

    async ensureApexCharts() {
        if (typeof window.ApexCharts !== 'undefined') {
            return;
        }
        await this.loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
    }

    async init() {
        try {
            await this.ensureApexCharts();

            const [locResp, paramsResp] = await Promise.all([
                this.requestApi(this.config.api.locations),
                this.requestApi(this.config.api.params)
            ]);

            this.setupControls(
                this.config.adapters.transformLocations(locResp),
                this.config.adapters.transformParams(paramsResp)
            );
            this.setupEventHandlers();
            await this.applyDefaults();
            if (this.config.hooks.bindFilters) await this.config.hooks.bindFilters(this);
            else await this.updateChart();
        } catch (error) {
            console.error('UniversalDashboard init failed:', error);
        }
    }

    setupControls(locations, params) {
        const locSelect = this.getEl('locationSelect');
        const deviceSelect = this.getEl('deviceSelect');
        const fromInput = this.getEl('fromInput');
        const toInput = this.getEl('toInput');
        const menuParams = this.getEl('paramsMenu');

        if (locSelect && Array.isArray(locations)) {
            locSelect.innerHTML = locations
                .map((item) => {
                    const value = typeof item === 'string' ? item : item.id || item.value;
                    const label = typeof item === 'string' ? item : item.name || item.label;
                    return `<option value="${value}">${label}</option>`;
                })
                .join('');
        }

        if (deviceSelect) {
            deviceSelect.innerHTML = `<option value="">${translate('Select location first')}</option>`;
            deviceSelect.disabled = true;
            deviceSelect.style.opacity = '0.5';
        }

        if (menuParams) {
            this.renderParamCheckboxes(Array.isArray(params) ? params : []);
        }

        const today = this.getLocalDateStr();
        if (fromInput && !fromInput.value) fromInput.value = today;
        if (toInput && !toInput.value) toInput.value = today;

        this.initFlatpickr();
        this.updateDropdownLabel();
    }

    renderParamCheckboxes(params) {
        const menuParams = this.getEl('paramsMenu');
        if (!menuParams) {
            return;
        }

        menuParams.innerHTML = params
            .map((param) => {
                const unit = this.config.hooks.extractUnit(param);
                this.paramMeta[param.key] = { label: param.label, unit };

                return `
                <div class="form-check mb-1">
                    <input class="form-check-input param-checkbox" type="checkbox"
                           value="${param.key}" id="chk-${param.key}" style="cursor:pointer;">
                    <label class="form-check-label w-100" for="chk-${param.key}"
                           style="cursor:pointer; user-select:none;">${param.label}</label>
                </div>
            `;
            })
            .join('');
    }

    initFlatpickr() {
        if (!window.flatpickr) {
            return;
        }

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
                onChange: (_, dateStr) => {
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
                onChange: (_, dateStr) => {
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
                onChange: (selectedDates) => {
                    this.exceptDates = new Set(
                        selectedDates.map((date) => this.getLocalDateStr(date))
                    );
                    this.renderExceptList();
                }
            });
        }
    }

    async applyDefaults() {
        const locSelect = this.getEl('locationSelect');
        if (!locSelect || !this.config.defaults.location) {
            return;
        }

        const optionExists = [...locSelect.options].some(
            (option) => option.value === this.config.defaults.location
        );
        if (!optionExists) {
            return;
        }

        locSelect.value = this.config.defaults.location;
        await this.handleLocationChange(this.config.defaults.location);

        const deviceSelect = this.getEl('deviceSelect');
        if (deviceSelect && this.config.defaults.id) {
            deviceSelect.value = this.config.defaults.id;
        }

        if (this.config.defaults.param) {
            const checkbox = document.querySelector(
                `input.param-checkbox[value="${this.config.defaults.param}"]`
            );
            if (checkbox) {
                checkbox.checked = true;
                this.handleParamChangeEvent();
                this.updateDropdownLabel();
            }
        }
    }

    setupEventHandlers() {
        const locSelect = this.getEl('locationSelect');
        const updateBtn = this.getEl('updateBtn');
        const paramsToggle = this.getEl('paramsToggle');
        const paramsMenu = this.getEl('paramsMenu');

        if (locSelect) {
            locSelect.addEventListener('change', (event) =>
                this.handleLocationChange(event.target.value)
            );
        }

        if (updateBtn) {
            updateBtn.addEventListener('click', () => this.updateChart(true));
        }

        if (paramsToggle && paramsMenu) {
            paramsToggle.addEventListener('click', (event) => {
                event.stopPropagation();
                const isVisible = paramsMenu.style.display === 'block';
                paramsMenu.style.display = isVisible ? 'none' : 'block';
                paramsMenu.classList.toggle('show', !isVisible);
            });

            paramsMenu.addEventListener('click', (event) => event.stopPropagation());
            document.addEventListener('click', () => {
                paramsMenu.style.display = 'none';
                paramsMenu.classList.remove('show');
            });
        }

        if (paramsMenu) {
            paramsMenu.addEventListener('change', (event) => {
                if (event.target.classList.contains('param-checkbox')) {
                    this.handleParamChangeEvent();
                    this.updateDropdownLabel();
                }
            });
        }
    }

    async handleLocationChange(location) {
        const checkedParams = Array.from(document.querySelectorAll('.param-checkbox:checked')).map(
            (checkbox) => checkbox.value
        );
        const deviceRequired = this.config.hooks.isDeviceRequired(location);
        const deviceSelect = this.getEl('deviceSelect');

        if (deviceSelect) {
            if (!deviceRequired) {
                deviceSelect.disabled = true;
                deviceSelect.innerHTML = '<option value="">N/A</option>';
                deviceSelect.style.opacity = '0.5';
            } else {
                deviceSelect.disabled = false;
                deviceSelect.style.opacity = '1';
                await this.populateDevices(location);
            }
        }

        await this.reloadParams(location);

        if (checkedParams.length > 0) {
            let restored = 0;
            checkedParams.forEach((value) => {
                const checkbox = document.querySelector(`input.param-checkbox[value="${value}"]`);
                if (checkbox) {
                    checkbox.checked = true;
                    restored += 1;
                }
            });

            if (restored > 0) {
                this.handleParamChangeEvent();
                this.updateDropdownLabel();
            }
        }

        if (this.config.hooks.onLocationChange) {
            this.config.hooks.onLocationChange(location);
        }
    }

    async populateDevices(location) {
        const select = this.getEl('deviceSelect');
        if (!select) {
            return;
        }

        if (!location) {
            select.innerHTML = `<option value="">${translate('Select location first')}</option>`;
            select.disabled = true;
            select.style.opacity = '0.5';
            return;
        }

        select.innerHTML = `<option value="">${translate('Loading...')}</option>`;
        select.disabled = true;

        try {
            const response = await this.requestApi(this.config.api.devices, {
                [this.config.queryParams.location]: location
            });
            const list = this.config.adapters.transformDevices(response);
            select.innerHTML =
                `<option value="">-- ${translate('Select Device')} --</option>` +
                (Array.isArray(list)
                    ? list
                          .map((item) => {
                              const value = item.id || item.pm_id || item;
                              const label = item.name || item.pm_name || value;
                              return `<option value="${value}">${label}</option>`;
                          })
                          .join('')
                    : '');
        } catch (error) {
            console.error('populateDevices failed:', error);
            select.innerHTML = `<option value="">${translate('Error loading')}</option>`;
        } finally {
            select.disabled = false;
            select.style.opacity = '1';
        }
    }

    async reloadParams(location) {
        try {
            const response = await this.requestApi(this.config.api.params, {
                [this.config.queryParams.location]: location
            });
            this.renderParamCheckboxes(this.config.adapters.transformParams(response));
        } catch (error) {
            console.error('reloadParams failed:', error);
        }
    }

    handleParamChangeEvent() {
        const checkboxes = Array.from(document.querySelectorAll('.param-checkbox'));
        const checked = checkboxes.filter((checkbox) => checkbox.checked);

        if (checked.length === 0) {
            checkboxes.forEach((checkbox) => {
                checkbox.disabled = false;
                const wrapper = checkbox.closest('.form-check');
                if (wrapper) wrapper.style.opacity = '';
            });
            return;
        }

        const requiredUnit = this.paramMeta[checked[0].value]?.unit;

        checkboxes.forEach((checkbox) => {
            if (checkbox.checked) {
                return;
            }

            const unit = this.paramMeta[checkbox.value]?.unit;
            const wrapper = checkbox.closest('.form-check');
            const allow = requiredUnit === undefined || unit === requiredUnit;

            checkbox.disabled = !allow;
            if (wrapper) {
                wrapper.style.opacity = allow ? '' : '0.45';
            }
        });
    }

    updateDropdownLabel() {
        const button = this.getEl('paramsToggle');
        if (!button) {
            return;
        }

        const checked = document.querySelectorAll('.param-checkbox:checked');
        if (checked.length === 0) {
            button.textContent = translate('Select parameters');
        } else if (checked.length === 1) {
            button.textContent = checked[0].nextElementSibling.textContent;
        } else {
            button.textContent = `${checked.length} ${translate('params selected')}`;
        }
    }

    renderExceptList() {
        const list = this.getEl('exceptList');
        if (!list) {
            return;
        }

        list.innerHTML = '';
        Array.from(this.exceptDates)
            .sort()
            .forEach((date) => {
                const badge = document.createElement('span');
                badge.className = 'badge bg-secondary me-1';
                badge.style.cursor = 'pointer';
                badge.textContent = date;
                badge.addEventListener('click', () => {
                    this.exceptDates.delete(date);
                    if (this._fpExcept) {
                        this._fpExcept.setDate(Array.from(this.exceptDates).sort(), true);
                    }
                    this.renderExceptList();
                });
                list.appendChild(badge);
            });
    }

    syncExceptDates() {
        if (!this._fpFrom || !this._fpTo) {
            return;
        }

        const from = this._fpFrom.input.value;
        const to = this._fpTo.input.value;
        if (!from || !to) {
            return;
        }

        Array.from(this.exceptDates).forEach((date) => {
            if (date < from || date > to) {
                this.exceptDates.delete(date);
            }
        });

        if (this._fpExcept) {
            this._fpExcept.set('minDate', from);
            this._fpExcept.set('maxDate', to);
            this._fpExcept.setDate(Array.from(this.exceptDates).sort(), true);
        }

        this.renderExceptList();
    }

    async updateChart(userInitiated = false) {
        const loc = this.getEl('locationSelect')?.value;
        const id = this.getEl('deviceSelect')?.value;
        const from = this.getEl('fromInput')?.value;
        const to = this.getEl('toInput')?.value;
        const selectedParams = Array.from(document.querySelectorAll('.param-checkbox:checked')).map(
            (checkbox) => checkbox.value
        );
        const deviceRequired = this.config.hooks.isDeviceRequired(loc);

        if ((deviceRequired && !id) || !from || !to || selectedParams.length === 0) {
            return;
        }

        const button = this.getEl('updateBtn');
        const requestId = Symbol();
        this.currentRequest = requestId;
        if (button && !button.disabled) this.updateLabel = button.innerHTML;
        if (button) {
            button.innerHTML = translate('Loading...');
            button.disabled = true;
        }

        try {
            const dates = this.datesBetween(from, to).filter((date) => !this.exceptDates.has(date));
            if (
                this.config.hooks.validateDateRange &&
                !this.config.hooks.validateDateRange(dates)
            ) {
                return;
            }

            if (userInitiated) {
                this.config.hooks.saveFilters?.({
                    location: loc, from, to, params: selectedParams.join(','),
                    exclude: [...this.exceptDates].join(',')
                });
            }
            const useRaw = this.config.hooks.getGranularity(selectedParams) === 'raw';
            const requests = [];

            for (const date of dates) {
                for (const param of selectedParams) {
                    const query = {
                        [this.config.queryParams.param]: param,
                        [this.config.queryParams.from]: date,
                        [this.config.queryParams.to]: date
                    };

                    if (deviceRequired) {
                        query[this.config.queryParams.id] = id;
                    } else {
                        query[this.config.queryParams.location] = loc;
                    }

                    if (useRaw) {
                        query[this.config.queryParams.granularity] = 'raw';
                    }

                    requests.push({
                        date,
                        param,
                        promise: this.requestApi(this.config.api.history, query)
                    });
                }
            }

            const results = await Promise.all(
                requests.map((request) => request.promise.catch((error) => ({ error })))
            );
            if (this.currentRequest !== requestId) return;
            const dataMapByDate = {};

            results.forEach((result, index) => {
                const request = requests[index];
                if (!dataMapByDate[request.date]) {
                    dataMapByDate[request.date] = {};
                }
                dataMapByDate[request.date][request.param] =
                    this.config.adapters.transformHistory(result);
            });

            const wrapper = document.getElementById(`${this.config.chartId}-wrapper`);
            if (wrapper) {
                Object.values(this.apexCharts).forEach((chart) => {
                    try {
                        chart.destroy();
                    } catch (error) {
                        console.warn('Failed to destroy chart', error);
                    }
                });
                this.apexCharts = {};
                wrapper.innerHTML = '';
            }

            dates.forEach((date) => {
                this.renderBeautifulChart(date, selectedParams, dataMapByDate[date]);
            });
        } catch (error) {
            console.error('updateChart failed:', error);
        } finally {
            if (button && this.currentRequest === requestId) {
                button.innerHTML = this.updateLabel;
                button.disabled = false;
            }
        }
    }

    renderBeautifulChart(date, paramKeys, dataMap) {
        const container = document.getElementById(`${this.config.chartId}-wrapper`);
        if (!container) {
            return;
        }

        const card = document.createElement('div');
        card.className = 'card mb-4 border-0 bg-transparent shadow-none';
        card.innerHTML = `
            <div class="card-header bg-transparent border-0 py-3">
                <div class="d-flex align-items-center">
                    <h6 class="m-0 ms-2 font-weight-bold text-secondary">${translate('Date:')} ${date}</h6>
                </div>
            </div>
            <div class="card-body bg-transparent">
                <div id="chart-container-${date}"></div>
            </div>
        `;
        container.appendChild(card);

        const series = [];
        let anyTimestamped = false;
        const isCurrentDate = date === this.getLocalDateStr();
        const hourCount = isCurrentDate ? Math.max(1, this.getLocalHour() + 1) : 24;

        paramKeys.forEach((paramKey) => {
            const data = dataMap?.[paramKey] || [];
            const isFlow = paramKey === 'flow';

            if (data.length > 0 && data[0].timestamp) {
                anyTimestamped = true;
                const mainData = data.map((item) => ({
                    x: item.timestamp,
                    y: item.value === null ? null : parseFloat(item.value)
                }));

                if (isFlow) {
                    const positiveData = [];
                    const negativeData = [];

                    for (let index = 0; index < mainData.length; index += 1) {
                        const current = mainData[index];
                        const next = index < mainData.length - 1 ? mainData[index + 1] : null;
                        if (current.y === null) {
                            continue;
                        }

                        if (current.y >= 0) {
                            positiveData.push(current);
                            if (next && next.y !== null && next.y < 0) {
                                const ratio = current.y / (current.y - next.y);
                                const currTime = new Date(current.x).getTime();
                                const nextTime = new Date(next.x).getTime();
                                const zeroPoint = {
                                    x: currTime + (nextTime - currTime) * ratio,
                                    y: 0
                                };
                                positiveData.push(zeroPoint);
                                negativeData.push(zeroPoint);
                            }
                        } else {
                            negativeData.push(current);
                            if (next && next.y !== null && next.y >= 0) {
                                const ratio = -current.y / (next.y - current.y);
                                const currTime = new Date(current.x).getTime();
                                const nextTime = new Date(next.x).getTime();
                                const zeroPoint = {
                                    x: currTime + (nextTime - currTime) * ratio,
                                    y: 0
                                };
                                negativeData.push(zeroPoint);
                                positiveData.push(zeroPoint);
                            }
                        }
                    }

                    series.push({
                        name: this.paramMeta[paramKey]?.label || paramKey,
                        data: positiveData
                    });
                    series.push({
                        name: `${this.paramMeta[paramKey]?.label || paramKey} (${translate('Minus')})`,
                        data: negativeData,
                        color: '#dc3545'
                    });
                } else {
                    series.push({
                        name: this.paramMeta[paramKey]?.label || paramKey,
                        data: mainData
                    });
                }
            } else {
                const hourlyData = Array.from({ length: hourCount }, () => null);
                if (Array.isArray(data)) {
                    data.forEach((row) => {
                        const hour = Number(row.hour);
                        if (Number.isFinite(hour) && hour >= 0 && hour < hourCount) {
                            hourlyData[hour] = row.value === null ? null : parseFloat(row.value);
                        }
                    });
                }

                if (isFlow) {
                    const positiveData = [];
                    const negativeData = [];
                    for (let index = 0; index < hourlyData.length; index += 1) {
                        const current = hourlyData[index];
                        if (current === null) {
                            positiveData[index] = null;
                            negativeData[index] = null;
                        } else if (current >= 0) {
                            positiveData[index] = current;
                            negativeData[index] = null;
                        } else {
                            positiveData[index] = null;
                            negativeData[index] = current;
                        }
                    }
                    series.push({
                        name: this.paramMeta[paramKey]?.label || paramKey,
                        data: positiveData
                    });
                    series.push({
                        name: `${this.paramMeta[paramKey]?.label || paramKey} (${translate('Minus')})`,
                        data: negativeData,
                        color: '#dc3545'
                    });
                } else {
                    series.push({
                        name: this.paramMeta[paramKey]?.label || paramKey,
                        data: hourlyData
                    });
                }
            }
        });

        const hasFlow = paramKeys.includes('flow');
        const chartBounds = anyTimestamped ? this.getChartDayBounds(date) : null;
        let options = {
            series,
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
                '#1f77b4',
                '#ff7f0e',
                '#27AE60',
                '#d62728',
                '#9467bd',
                '#8c564b',
                '#7f7f7f',
                '#bcbd22',
                '#17becf'
            ],
            stroke: { curve: 'smooth', width: 1 },
            fill: { type: 'solid', opacity: 1 },
            xaxis: anyTimestamped
                ? {
                      type: 'datetime',
                      ...chartBounds,
                      labels: {
                          hideOverlappingLabels: true,
                          formatter: (_value, timestamp) => {
                              if (!isCurrentDate && timestamp >= chartBounds.max) {
                                  return '';
                              }
                              return this.formatTimestampLabel(timestamp ?? _value);
                          }
                      },
                      tooltip: { enabled: false }
                  }
                : {
                      categories: Array.from(
                          { length: hourCount },
                          (_, i) => `${String(i).padStart(2, '0')}:00`
                      ),
                      labels: { hideOverlappingLabels: true },
                      tooltip: { enabled: false }
                  },
            yaxis: {
                min: hasFlow ? undefined : 0,
                labels: {
                    formatter: (value) =>
                        value === null || value === undefined ? '' : Number(value).toFixed(2)
                },
                title: { text: this.paramMeta[paramKeys[0]]?.unit || '' }
            },
            grid: { borderColor: '#e3e6f0', strokeDashArray: 4 },
            markers: { size: 0, hover: { size: 6 } },
            tooltip: {
                theme: 'light',
                x: anyTimestamped
                    ? {
                          formatter: (value, options) => {
                              const timestamp =
                                  options?.w?.globals?.seriesX?.[options.seriesIndex]?.[
                                      options.dataPointIndex
                                  ];
                              return this.formatTimestampLabel(timestamp ?? value);
                          }
                      }
                    : undefined,
                y: {
                    formatter: (value) =>
                        value === null || value === undefined ? 'N/A' : Number(value).toFixed(2)
                }
            },
            legend: { position: 'bottom', horizontalAlign: 'left' },
            annotations: hasFlow
                ? {
                      yaxis: [
                          {
                              y: 0,
                              strokeDashArray: 2,
                              borderColor: '#999',
                              label: {
                                  borderColor: '#999',
                                  style: { color: '#fff', background: '#999', fontSize: '10px' },
                                  text: translate('Zero line')
                              }
                          }
                      ]
                  }
                : undefined,
            responsive: anyTimestamped
                ? []
                : [
                      {
                          breakpoint: 480,
                          options: { xaxis: { tickAmount: 4 } }
                      },
                      {
                          breakpoint: 768,
                          options: { xaxis: { tickAmount: 6 } }
                      }
                  ]
        };

        if (this.config.hooks.modifyChartOptions) {
            options = this.config.hooks.modifyChartOptions(options, date, paramKeys);
        }

        const chart = new window.ApexCharts(
            document.querySelector(`#chart-container-${date}`),
            options
        );
        chart.render().then(() => this.attachWheelPrevention(`#chart-container-${date}`));
        this.apexCharts[date] = chart;
    }

    attachWheelPrevention(selector) {
        try {
            const chartDiv = document.querySelector(selector);
            const svgEl = chartDiv ? chartDiv.querySelector('svg') : null;
            const cardEl = chartDiv ? chartDiv.closest('.card') : null;

            const preventWheel = (event) => {
                if (event.ctrlKey) {
                    return;
                }
                event.preventDefault();
                event.stopImmediatePropagation();
                return false;
            };

            [svgEl, chartDiv, cardEl].forEach((element) => {
                if (element) {
                    element.addEventListener('wheel', preventWheel, {
                        passive: false,
                        capture: true
                    });
                }
            });
        } catch (error) {
            console.warn('attachWheelPrevention failed:', error);
        }
    }

    loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }
}

if (typeof window !== 'undefined') {
    window.UniversalDashboard = UniversalDashboard;
}
