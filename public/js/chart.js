/**
 * POWERMETER DASHBOARD CHART CONTROLLER - MODERN UI (FINAL)
 */

const CONFIG = {
    chartId: 'power-timeseries-chart',
    wrapperClass: '.diagram-wrapper',
    api: {
        locations: '/powermeter/api/pm_locations',
        params: '/powermeter/api/pm_params',
        history: '/powermeter/api/history',
        devices: '/powermeter/api/pm_devices'
    },
    defaults: {
        location: 'Workshop 2',
        pmId: 'PM0001',
        param: 'power_total' 
    }
};

// --- UTILS ---
function getLocalDateStr(dateObj = new Date()) {
    const offset = dateObj.getTimezoneOffset();
    const localDate = new Date(dateObj.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
}

function datesBetween(from, to) {
    const res = [];
    const cur = new Date(from);
    const end = new Date(to);
    while (cur <= end) {
        res.push(getLocalDateStr(cur));
        cur.setDate(cur.getDate() + 1);
    }
    return res;
}

async function fetchJson(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`API Error: ${resp.statusText}`);
    return resp.json();
}

let apexCharts = {};
// Map of param key -> metadata (label, unit)
const PARAM_META = {};

function getParamUnit(key) {
    return PARAM_META[key] ? PARAM_META[key].unit : undefined;
}

function enableAllParamsUI() {
    document.querySelectorAll('.param-checkbox').forEach(chk => {
        chk.disabled = false;
        const wrapper = chk.closest('.form-check');
        if (wrapper) {
            wrapper.classList.remove('text-muted', 'opacity-50', 'disabled');
            wrapper.style.opacity = '';
        }
        const lbl = chk.nextElementSibling;
        if (lbl) lbl.classList.remove('text-muted');
        chk.title = '';
    });
}

function handleParamChangeEvent(e) {
    // called when any param checkbox changes
    const checked = Array.from(document.querySelectorAll('.param-checkbox:checked'));
    if (checked.length === 0) {
        enableAllParamsUI();
        return;
    }
    // Use unit of first selected as required unit
    const firstKey = checked[0].value;
    const requiredUnit = getParamUnit(firstKey);

    document.querySelectorAll('.param-checkbox').forEach(chk => {
        const wrapper = chk.closest('.form-check');
        if (chk.checked) {
            // keep checked ones enabled
            chk.disabled = false;
            if (wrapper) {
                wrapper.classList.remove('text-muted', 'opacity-50', 'disabled');
                wrapper.style.opacity = '';
            }
            const lbl = chk.nextElementSibling;
            if (lbl) lbl.classList.remove('text-muted');
            chk.title = '';
            return;
        }
        const unit = getParamUnit(chk.value);
        if (requiredUnit === undefined || unit === requiredUnit) {
            // same unit — keep selectable
            chk.disabled = false;
            if (wrapper) {
                wrapper.classList.remove('text-muted', 'opacity-50', 'disabled');
                wrapper.style.opacity = '';
            }
            const lbl = chk.nextElementSibling;
            if (lbl) lbl.classList.remove('text-muted');
            chk.title = '';
        } else {
            // different unit — disable and visually mute
            chk.disabled = true;
            if (wrapper) {
                wrapper.classList.add('disabled');
                wrapper.style.opacity = '0.45';
            }
            const lbl = chk.nextElementSibling;
            if (lbl) lbl.classList.add('text-muted');
            chk.title = `Disabled: unit mismatch (${unit || 'no unit'})`;
        }
    });
}

// --- MAIN LOGIC ---

async function initChartWidget() {
    try {
        if (typeof ApexCharts === 'undefined') {
            await loadScript('https://cdn.jsdelivr.net/npm/apexcharts');
        }

        const [locResp, paramsResp] = await Promise.all([
            fetchJson(CONFIG.api.locations),
            fetchJson(CONFIG.api.params)
        ]);

        createControls(locResp.locations, paramsResp.params);
        createChartsWrapper();

        // --- XỬ LÝ MẶC ĐỊNH ---
        const locSelect = document.getElementById('pm-loc');
        if (locSelect && CONFIG.defaults.location) {
            const optionExists = [...locSelect.options].some(o => o.value === CONFIG.defaults.location);
            if (optionExists) {
                locSelect.value = CONFIG.defaults.location;
                await populateDevices(CONFIG.defaults.location); // Đợi tải xong devices
                
                const deviceSelect = document.getElementById('pm-id');
                if (deviceSelect && CONFIG.defaults.pmId) {
                    deviceSelect.value = CONFIG.defaults.pmId;
                }
            }
        }

        if (CONFIG.defaults.param) {
            const chk = document.querySelector(`input.param-checkbox[value="${CONFIG.defaults.param}"]`);
            if (chk) {
                chk.checked = true;
                updateDropdownLabel(); // Cập nhật text hiển thị ngay
                // enforce unit-matching UI right away when a default param is preselected
                try { handleParamChangeEvent(); } catch (e) { /* ignore */ }
            }
        }

        updateChart(); // Tải biểu đồ ngay lập tức

    } catch (e) {
        console.error('Init failed:', e);
    }
}

function createControls(locations, params) {
    // Populate existing template controls instead of creating new DOM
    const locSelect = document.getElementById('pm-loc');
    const menuParams = document.getElementById('menuParams');
    const fromInput = document.getElementById('pm-from');
    const toInput = document.getElementById('pm-to');
    const EXCEPT_DATES = new Set();
    
    // Populate location dropdown
    if (locSelect) {
        locSelect.innerHTML = locations.map(l => `<option value="${l}">${l}</option>`).join('');
    }
    
    // Populate params checkboxes
    if (menuParams) {
        // store meta and render checkboxes (try to extract unit from known fields or label like 'Energy [kWh]')
        menuParams.innerHTML = params.map(p => {
            let unit = p.unit || p.uom || p.unit_name || null;
            if (!unit && p.label) {
                const m = p.label.match(/\[([^\]]+)\]/);
                if (m) unit = m[1].trim();
            }
            PARAM_META[p.key] = { label: p.label, unit };
            return `
            <div class="form-check mb-1">
                <input class="form-check-input param-checkbox" type="checkbox" value="${p.key}" id="chk-${p.key}" style="cursor: pointer;">
                <label class="form-check-label w-100" style="cursor: pointer; user-select: none;" for="chk-${p.key}">${p.label}</label>
            </div>
        `;
        }).join('');
    }
    
    // Initialize date inputs
    const today = getLocalDateStr();
    if (fromInput && !fromInput.value) fromInput.value = today;
    if (toInput && !toInput.value) toInput.value = today;

    // Initialize flatpickr on these inputs if available to show yyyy/mm/dd to users
    const initFlatpickr = () => {
        try {
            if (window.flatpickr) {
                const todayIso = getLocalDateStr();
                // create instances so we can update min/max dynamically
                if (fromInput) {
                    window._fpFrom = flatpickr(fromInput, {
                        dateFormat: 'Y-m-d',      // underlying value (ISO)
                        altInput: true,
                        altFormat: 'Y/m/d',      // visible format yyyy/mm/dd
                        defaultDate: fromInput.value || null,
                        maxDate: todayIso,
                        onChange: function(selectedDates, dateStr) {
                            // ensure from <= to
                            if (window._fpTo) {
                                const toVal = window._fpTo.input.value;
                                if (toVal && dateStr > toVal) {
                                    window._fpTo.setDate(dateStr, true);
                                }
                                // update except picker's min
                                window._fpExcept?.set('minDate', dateStr);
                            }
                        }
                    });
                }
                if (toInput) {
                    window._fpTo = flatpickr(toInput, {
                        dateFormat: 'Y-m-d',
                        altInput: true,
                        altFormat: 'Y/m/d',
                        defaultDate: toInput.value || null,
                        maxDate: todayIso,
                        onChange: function(selectedDates, dateStr) {
                            // ensure to >= from
                            if (window._fpFrom) {
                                const fromVal = window._fpFrom.input.value;
                                if (fromVal && dateStr < fromVal) {
                                    window._fpFrom.setDate(dateStr, true);
                                }
                                // update except picker's max
                                window._fpExcept?.set('maxDate', dateStr);
                            }
                        }
                    });
                }
                // except date picker (text input) — use Flatpickr multiple-mode so users click calendar to pick many dates
                const exceptInput = document.getElementById('pm-except');
                if (exceptInput) {
                    window._fpExcept = flatpickr(exceptInput, {
                        mode: 'multiple',
                        dateFormat: 'Y-m-d',
                        altInput: true,
                        altFormat: 'Y/m/d',
                        allowInput: false,
                        maxDate: todayIso,
                        onChange: function(selectedDates, dateStr, instance) {
                            // selectedDates is an array of Date objects; normalize to ISO YYYY-MM-DD
                            EXCEPT_DATES.clear();
                            selectedDates.forEach(d => {
                                const iso = getLocalDateStr(d);
                                EXCEPT_DATES.add(iso);
                            });
                            renderExceptList();
                        }
                    });
                }
            }
        } catch (e) {
            // ignore if flatpickr not available
            console.warn('flatpickr init failed', e);
        }
    };

    // If flatpickr already loaded, init; otherwise it will be loaded by the page script include
    if (window.flatpickr) initFlatpickr();
    else {
        // if script still loading, poll briefly
        const fpInterval = setInterval(() => { if (window.flatpickr) { clearInterval(fpInterval); initFlatpickr(); } }, 200);
        // stop polling after 5s
        setTimeout(() => clearInterval(fpInterval), 5000);
    }
    
    // Wire up event listeners
    const btnToggle = document.getElementById('btnParamsToggle');
    const menu = document.getElementById('menuParams');
    
    if (btnToggle && menu) {
        // Toggle Menu
        btnToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const isVisible = menu.style.display === 'block';
            menu.style.display = isVisible ? 'none' : 'block';
            if (!isVisible) menu.classList.add('show');
            else menu.classList.remove('show');
        });
        
        // Keep menu open when clicking inside
        menu.addEventListener('click', (e) => e.stopPropagation());
        
        // Close menu when clicking outside
        document.addEventListener('click', () => {
            menu.style.display = 'none';
            menu.classList.remove('show');
        });
    }
    
    // Wire up form controls
    const btnUpdate = document.getElementById('btn-update');
    if (btnUpdate) btnUpdate.addEventListener('click', updateChart);
    
    if (locSelect) {
        locSelect.addEventListener('change', async (e) => {
            const location = e.target.value;
            // Check if EVN location selected
            if (location && location.includes('EVN')) {
                // Disable and hide device dropdown for EVN
                const deviceSelect = document.getElementById('pm-id');
                if (deviceSelect) {
                    deviceSelect.disabled = true;
                    deviceSelect.innerHTML = '<option value="">N/A (EVN data)</option>';
                    deviceSelect.style.opacity = '0.5';
                }
                // Reload parameters for EVN
                await reloadParams(location);
            } else {
                // Re-enable device dropdown for regular locations
                const deviceSelect = document.getElementById('pm-id');
                if (deviceSelect) {
                    deviceSelect.style.opacity = '1';
                }
                await populateDevices(location);
                // Reload parameters for regular location
                await reloadParams(location);
            }
        });
    }
    
    document.querySelectorAll('.param-checkbox').forEach(chk => {
        chk.addEventListener('change', (e) => { handleParamChangeEvent(e); updateDropdownLabel(); });
    });
    // Except date list management
    const exceptListEl = document.getElementById('pm-except-list');
    const exceptInputEl = document.getElementById('pm-except');

    function renderExceptList() {
        if (!exceptListEl) return;
        exceptListEl.innerHTML = '';
        Array.from(EXCEPT_DATES).sort().forEach(d => {
            const chip = document.createElement('span');
            chip.className = 'badge bg-secondary me-1';
            chip.style.cursor = 'pointer';
            chip.textContent = d;
            chip.title = 'Click to remove';
            chip.addEventListener('click', () => { 
                EXCEPT_DATES.delete(d); 
                // sync picker selection if available
                if (window._fpExcept) {
                    try {
                        const arr = Array.from(EXCEPT_DATES).sort();
                        window._fpExcept.setDate(arr, true);
                    } catch (e) { /* ignore */ }
                }
                renderExceptList(); 
            });
            exceptListEl.appendChild(chip);
        });
    }
    // No Add button anymore — selection is done via the calendar (flatpickr multiple mode)

    // When from/to change externally, ensure except list remains valid
    const ensureExceptsInRange = () => {
        if (!window._fpFrom || !window._fpTo) return;
        const fromVal = window._fpFrom.input.value;
        const toVal = window._fpTo.input.value;
        if (!fromVal || !toVal) return;
        for (const d of Array.from(EXCEPT_DATES)) {
            if (d < fromVal || d > toVal) EXCEPT_DATES.delete(d);
        }
        // update both the badge list and the flatpickr selection
        if (window._fpExcept) {
            try { window._fpExcept.setDate(Array.from(EXCEPT_DATES).sort(), true); } catch(e){}
        }
        renderExceptList();
    };

    // attach watchers to update ranges
    const fromWatcher = () => { if (window._fpFrom) { const v = window._fpFrom.input.value; window._fpExcept?.set('minDate', v); ensureExceptsInRange(); } };
    const toWatcher = () => { if (window._fpTo) { const v = window._fpTo.input.value; window._fpExcept?.set('maxDate', v); ensureExceptsInRange(); } };
    // also call once to apply initial min/max
    setTimeout(() => { fromWatcher(); toWatcher(); }, 500);
    
    updateDropdownLabel();
}

function updateDropdownLabel() {
    const checked = document.querySelectorAll('.param-checkbox:checked');
    const btn = document.getElementById('btnParamsToggle'); // Sửa lại ID selector cho đúng với nút tạo ở trên
    if (!btn) return;

    if (checked.length === 0) btn.textContent = 'select params';
    else if (checked.length === 1) btn.textContent = checked[0].nextElementSibling.textContent;
    else btn.textContent = `${checked.length} params selected`;
}

async function reloadParams(location) {
    try {
        const url = location ? `${CONFIG.api.params}?location=${encodeURIComponent(location)}` : CONFIG.api.params;
        const paramsResp = await fetchJson(url);
        const params = paramsResp.params || [];
        
        const menuParams = document.getElementById('menuParams');
        if (!menuParams) return;
        
        // Clear and rebuild param checkboxes
        menuParams.innerHTML = params.map(p => {
            let unit = p.unit || p.uom || p.unit_name || null;
            if (!unit && p.label) {
                const m = p.label.match(/\[([^\]]+)\]/);
                if (m) unit = m[1];
            }
            PARAM_META[p.key] = { label: p.label, unit };
            return `
            <div class="form-check mb-1">
                <input class="form-check-input param-checkbox" type="checkbox" value="${p.key}" id="chk-${p.key}" style="cursor: pointer;">
                <label class="form-check-label w-100" style="cursor: pointer; user-select: none;" for="chk-${p.key}">${p.label}</label>
            </div>
        `;
        }).join('');
        
        // Re-attach event listeners
        document.querySelectorAll('.param-checkbox').forEach(chk => {
            chk.addEventListener('change', (e) => { handleParamChangeEvent(e); updateDropdownLabel(); });
        });
        
        // Reselect default param if exists
        if (CONFIG.defaults.param) {
            const chk = document.querySelector(`input.param-checkbox[value="${CONFIG.defaults.param}"]`);
            if (chk) {
                chk.checked = true;
                updateDropdownLabel();
                try { handleParamChangeEvent({ target: chk }); } catch (e) {}
            }
        }
    } catch (e) {
        console.error('reloadParams failed:', e);
    }
}

async function populateDevices(location) {
    const sel = document.getElementById('pm-id');
    if (!sel) return;
    sel.innerHTML = '<option value="">Đang tải...</option>';
    sel.disabled = true;
    try {
        const resp = await fetchJson(`${CONFIG.api.devices}?location=${encodeURIComponent(location)}`);
        const list = resp.devices || resp;
        // support both legacy array of strings and new array of objects { id, name }
        sel.innerHTML = `<option value="">-- Select Device --</option>` + (Array.isArray(list) ? list.map(d => {
            if (typeof d === 'string') return `<option value="${d}">${d}</option>`;
            const id = d.id || d.pm_id || '';
            const name = d.name || d.pm_name || '';
            // Display only the friendly name (fallback to id if name missing)
            return `<option value="${id}">${name || id}</option>`;
        }).join('') : '');
    } catch (err) {
        sel.innerHTML = '<option value="">Lỗi tải</option>';
    } finally {
        sel.disabled = false;
    }
}

function createChartsWrapper() {
    let wrapper = document.getElementById(`${CONFIG.chartId}-wrapper`);
    if (wrapper) {
        // Clear existing charts
        Object.values(apexCharts).forEach(ch => { try { ch.destroy(); } catch(e){} });
        apexCharts = {};
        wrapper.innerHTML = ''; // Clear content but keep the wrapper element
    }
}

async function updateChart() {
    const loc = document.getElementById('pm-loc')?.value;
    const pmId = document.getElementById('pm-id')?.value;
    const from = document.getElementById('pm-from')?.value;
    const to = document.getElementById('pm-to')?.value;
    const selectedParams = Array.from(document.querySelectorAll('.param-checkbox:checked')).map(c => c.value);

    // For EVN location, pmId is not required
    const isEVN = loc && loc.includes('EVN');
    if ((!loc && !pmId) || !from || !to) return alert('Vui lòng kiểm tra lại thông tin nhập!');
    if (selectedParams.length === 0) return alert('Vui lòng chọn ít nhất một thông số');

    const btn = document.getElementById('btn-update');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = 'Đang tải...';
    btn.disabled = true;

    try {
        const dates = datesBetween(from, to);
        if (dates.length > 7 && !confirm('Khoảng thời gian > 7 ngày có thể gây chậm. Tiếp tục?')) return;

        const requests = [];
        // request raw timestamped points except when energy_kWh selected
        const useRaw = !selectedParams.includes('energy_kWh');
        for (const d of dates) {
            for (const p of selectedParams) {
                // For EVN, always use location parameter (no device)
                const qs = (isEVN || !pmId) ? `pm_location=${encodeURIComponent(loc)}` : `pm_id=${encodeURIComponent(pmId)}`;
                const gran = useRaw ? '&granularity=raw' : '';
                requests.push({ date: d, param: p, promise: fetchJson(`${CONFIG.api.history}?${qs}&param=${encodeURIComponent(p)}&from=${d}&to=${d}${gran}`) });
            }
        }

        const resolved = await Promise.all(requests.map(r => r.promise.catch(e => ({ error: e }))));
        const byDate = {};
        resolved.forEach((res, i) => {
            const req = requests[i];
            if (!byDate[req.date]) byDate[req.date] = {};
            byDate[req.date][req.param] = res;
        });

        createChartsWrapper();
        const paramsResp = await fetchJson(CONFIG.api.params);
        const paramMap = (paramsResp.params || []).reduce((acc, p) => { acc[p.key] = p.label; return acc; }, {});

        for (const d of dates) {
            renderBeautifulChart(d, selectedParams, byDate[d], paramMap);
        }

    } catch (err) {
        console.error(err);
        alert('Có lỗi xảy ra khi tải dữ liệu.');
    } finally {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
    }
}

function renderBeautifulChart(date, paramKeys, dataMap, labelMap) {
    const container = document.getElementById(`${CONFIG.chartId}-wrapper`);
    const card = document.createElement('div');
    card.className = 'card mb-4 shadow-sm border-0';
    card.innerHTML = `
        <div class="card-header bg-white border-0 py-3">
            <div class="d-flex align-items-center">
                <i class="align-middle" data-feather="calendar"></i>
                <h6 class="m-0 ms-2 font-weight-bold text-primary">Date: ${date}</h6>
            </div>
        </div>
        <div class="card-body">
            <div id="chart-${date}"></div>
        </div>
    `;
    container.appendChild(card);

    const series = [];
    // detect whether API returned raw timestamped rows
    const anyRaw = paramKeys.some(p => {
        const r = dataMap && dataMap[p];
        return Array.isArray(r && r.series) && r.series.length > 0 && r.series[0].timestamp;
    });

    // determine category length for non-raw hourly charts
    let hourCount = 24;
    if (!anyRaw) {
        const todayStr = getLocalDateStr();
        if (date === todayStr) {
            hourCount = new Date().getHours() + 1; // include current hour
            if (hourCount < 1) hourCount = 1;
        }
    }

    paramKeys.forEach(p => {
        const apiRes = dataMap[p];
        if (anyRaw) {
            const data = (apiRes && apiRes.series) ? apiRes.series.map(item => ({ x: item.timestamp, y: item.value === null ? null : parseFloat(item.value) })) : [];
            series.push({ name: labelMap[p] || p, data: data });
        } else {
            let data = Array.from({length: 24}, () => 0);
            if (apiRes && apiRes.series) {
                    data = Array.from({length: hourCount}, () => 0);
                    apiRes.series.forEach(row => {
                        const h = Number(row.hour);
                        if (!Number.isFinite(h)) return;
                        if (h >= 0 && h < hourCount) data[h] = row.value === null ? null : Number(row.value);
                    });
            }
            series.push({ name: labelMap[p] || p, data: data });
        }
    });

    const options = {
        series: series,
        chart: {
            type: 'line', // QUAN TRỌNG: Để 'line' để chỉ hiện đường kẻ (giống ảnh mẫu)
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
        // --- BỘ MÀU CƠ BẢN (GIỐNG ẢNH MẪU) ---
        colors: [
            '#1f77b4', // Xanh dương đậm (Austria/UK)
            '#ff7f0e', // Cam đậm (Netherlands)
            '#2ca02c', // Xanh lá cây (Italy)
            '#d62728', // Đỏ tươi (Belgium)
            '#9467bd', // Tím (France)
            '#8c564b', // Nâu
            '#7f7f7f', // Xám đậm (Germany)
            '#bcbd22', // Vàng oliu
            '#17becf'  // Xanh lơ
        ],
        dataLabels: { enabled: false },
        stroke: { 
            curve: 'smooth', // Hoặc để 'straight' nếu muốn đường gấp khúc thẳng tuột
            width: 1        // Tăng độ dày lên 3 để đường nét rõ hơn giống ảnh
        },
        // --- TẮT MÀU NỀN GRADIENT ---
        fill: {
            type: 'solid',
            opacity: 1 // Để 1 để đường kẻ đậm đặc, không bị mờ
        },
            xaxis: anyRaw ? { type: 'datetime' } : { categories: Array.from({length: hourCount}, (_, i) => `${i}:00`), tooltip: { enabled: false }, axisBorder: { show: true }, axisTicks: { show: true } },
        yaxis: {
            min: 0, 
            labels: { formatter: val => val ? val.toFixed(2) : val },
            title: { text: 'Value' }
        },
        grid: {
            borderColor: '#e3e6f0',
            strokeDashArray: 4,
            xaxis: { lines: { show: false } }
        },
        markers: { 
            size: 0, 
            hover: { size: 6 } 
        },
        tooltip: {
            theme: 'light',
            y: { formatter: val => val ? val.toFixed(2) : 'N/A' }
        },
        legend: {
            position: 'bottom',
            horizontalAlign: 'left'
        }
    };

    const chart = new ApexCharts(document.querySelector(`#chart-${date}`), options);
    chart.render().then(() => {
        // After rendering, disable mouse wheel on the chart container and SVG using capture
        try {
            const chartDiv = document.querySelector(`#chart-${date}`);
            const svgEl = chartDiv ? chartDiv.querySelector('svg') : null;
            const cardEl = chartDiv ? chartDiv.closest('.card') : null;

            const preventWheel = function (ev) {
                // allow when user holds Ctrl (common browser zoom) — skip prevention
                if (ev.ctrlKey) return;
                ev.preventDefault();
                ev.stopImmediatePropagation();
                return false;
            };

            // attach capture-phase non-passive listeners so we can prevent before ApexCharts
            [svgEl, chartDiv, cardEl].forEach(el => {
                if (el) el.addEventListener('wheel', preventWheel, { passive: false, capture: true });
            });
        } catch (e) {
            // ignore
        }
    });
    apexCharts[date] = chart;
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
    });
}

document.addEventListener('DOMContentLoaded', initChartWidget);