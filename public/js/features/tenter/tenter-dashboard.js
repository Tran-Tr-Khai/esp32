const colors = ['#d58a4a', '#718ba1', '#859b80', '#ad9b89'];
const machineFilter = document.getElementById('tdash-machine');
const shiftFilter = document.getElementById('tdash-shift');
const dateFilter = document.getElementById('tdash-date');
const filterBar = document.getElementById('tdash-filters');
const reportButton = document.getElementById('tdash-report-button');
const format = (number) =>
    new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(number || 0);
let requestVersion = 0;

function escapeHtml(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
}

function todayInVietnam() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
}

function updateReportButtonSize() {
    if (!filterBar || !reportButton) return;
    const filters = [...filterBar.querySelectorAll('label')];
    reportButton.classList.remove('is-compact');
    const fullWidth = reportButton.getBoundingClientRect().width;
    const gap = Number.parseFloat(getComputedStyle(filterBar).columnGap) || 0;
    const selectorsWidth = filters.reduce(
        (sum, filter) => sum + filter.getBoundingClientRect().width,
        0
    );
    const fullFits = selectorsWidth + fullWidth + gap * filters.length <= filterBar.clientWidth;
    const compactFits = selectorsWidth + 38 + gap * filters.length <= filterBar.clientWidth;
    reportButton.classList.toggle(
        'is-compact',
        !fullFits && (compactFits || fullWidth > filterBar.clientWidth)
    );
}

if (filterBar && reportButton) {
    if (typeof ResizeObserver === 'function')
        new ResizeObserver(updateReportButtonSize).observe(filterBar);
    window.addEventListener('resize', updateReportButtonSize, { passive: true });
}

function barChart(machines) {
    if (!machines.length)
        return '<div class="tdash-empty">Chưa có lần chạy hoàn thành trong phạm vi đã chọn.</div>';
    const max = Math.max(
        1,
        Math.ceil(Math.max(...machines.map((machine) => machine.meters)) / 1000) * 1000
    );
    const baseline = 260;
    let shapes = '';
    for (let index = 0; index <= 4; index += 1) {
        const y = baseline - index * 48;
        shapes += `<path d="M58 ${y}H580l18 -12" fill="none" stroke="#dce3e9"/><text x="46" y="${y + 4}" text-anchor="end" fill="#8291a0" font-size="10">${format((max * index) / 4)}</text>`;
    }
    machines.forEach((machine, index) => {
        const width = Math.min(84, 270 / machines.length);
        const x = 58 + ((index + 0.5) * 522) / machines.length - width / 2 - 7;
        const y = baseline - (machine.meters / max) * 192;
        shapes += `<path d="M${x} 260h${width}l14 -10h-${width}z" fill="#b9c3ce" opacity=".4"/>
        <rect x="${x}" y="${y}" width="${width}" height="${260 - y}" fill="url(#bar-face)" stroke="#bf793d"/>
        <path d="M${x} ${y}l14 -10h${width}l-14 10z" fill="#f0be86" stroke="#d59b61"/>
        <path d="M${x + width} ${y}l14 -10v${260 - y}l-14 10z" fill="#ad6936"/>
        <text x="${x + width / 2}" y="${y - 20}" text-anchor="middle" fill="#394b5a" font-size="14" font-weight="700">${format(machine.meters)}</text>
        <text x="${x + width / 2}" y="289" text-anchor="middle" fill="#546577" font-size="12">${escapeHtml(machine.name)}</text>
        <text x="${x + width / 2}" y="307" text-anchor="middle" fill="#8794a2" font-size="10">${machine.orders} SOP</text>`;
    });
    return `<svg viewBox="0 30 640 290" role="img" aria-label="Sản lượng thực tế theo máy"><defs><linearGradient id="bar-face"><stop stop-color="#e7ab70"/><stop offset=".4" stop-color="#d48a48"/><stop offset="1" stop-color="#c87936"/></linearGradient></defs><path d="M58 260h522l18 -12H76z" fill="#e4e9ee"/>${shapes}</svg>`;
}

function mixChart(groups, total) {
    if (!groups.length || !total) return '<div class="tdash-empty">Chưa có dữ liệu loại vải.</div>';
    let offset = 0;
    const arcs = groups
        .map((group, index) => {
            const share = (group.meters / total) * 100;
            const arc = `<circle cx="140" cy="130" r="78" fill="none" stroke="${colors[index % colors.length]}" stroke-width="37" pathLength="100" stroke-dasharray="${share} ${100 - share}" stroke-dashoffset="${-offset}" transform="rotate(-90 140 130)"/>`;
            offset += share;
            return arc;
        })
        .join('');
    return `<div class="tdash-mix"><svg viewBox="30 55 220 200" role="img" aria-label="Cơ cấu sản lượng theo loại vải"><ellipse cx="144" cy="239" rx="93" ry="10" fill="#dce2e7" opacity=".6"/><g transform="translate(0 43) scale(1 .78)"><circle cx="140" cy="144" r="78" fill="none" stroke="#657281" stroke-width="37"/>${arcs}</g><text x="140" y="139" text-anchor="middle" font-size="26" font-weight="700" fill="#334155">${groups.length}</text><text x="140" y="159" text-anchor="middle" font-size="11" fill="#718096">LOẠI VẢI</text></svg><ul>${groups.map((group, index) => `<li><i style="background:${colors[index % colors.length]}"></i><span>${escapeHtml(group.name)}<small>${format(group.meters)} m</small></span><strong>${format((group.meters / total) * 100)}%</strong></li>`).join('')}</ul></div>`;
}

function groupRuns(runs) {
    const groups = new Map();
    runs.forEach((run) => {
        const key = `${run.machine_id}\u0000${run.sop}`;
        const group = groups.get(key) || { ...run, actual_meters: 0 };
        group.actual_meters += Number(run.actual_meters || 0);
        if (new Date(run.started_at) < new Date(group.started_at))
            group.started_at = run.started_at;
        if (new Date(run.ended_at) > new Date(group.ended_at)) group.ended_at = run.ended_at;
        groups.set(key, group);
    });
    return [...groups.values()];
}

function renderDashboard(runs) {
    const groupedRuns = groupRuns(runs);
    const total = groupedRuns.reduce((sum, run) => sum + run.actual_meters, 0);
    const machines = [...new Set(groupedRuns.map((run) => run.machine_id))].map((name) => ({
        name,
        meters: groupedRuns
            .filter((run) => run.machine_id === name)
            .reduce((sum, run) => sum + run.actual_meters, 0),
        orders: groupedRuns.filter((run) => run.machine_id === name).length
    }));
    const fabrics = [...new Set(groupedRuns.map((run) => run.fabric || 'Chưa xác định'))]
        .map((name) => ({
            name,
            meters: groupedRuns
                .filter((run) => (run.fabric || 'Chưa xác định') === name)
                .reduce((sum, run) => sum + run.actual_meters, 0)
        }))
        .sort((left, right) => right.meters - left.meters);
    const orderedMachines = [...machines].sort((left, right) =>
        left.name.localeCompare(right.name)
    );
    const kpis = [
        [
            'SẢN LƯỢNG THỰC TẾ',
            `${format(total)} m`,
            `${groupedRuns.length} SOP · ${machines.length} máy`
        ],
        [
            orderedMachines[0]?.name || 'MÁY 1',
            `${format(orderedMachines[0]?.meters)} m`,
            'Kết quả trong phạm vi đã chọn'
        ],
        [
            orderedMachines[1]?.name || 'MÁY 2',
            `${format(orderedMachines[1]?.meters)} m`,
            'Kết quả trong phạm vi đã chọn'
        ],
        ['SOP ĐÃ HOÀN THÀNH', format(groupedRuns.length), 'Trong phạm vi đã chọn']
    ];
    document.getElementById('tdash-kpis').innerHTML = kpis
        .map(
            ([label, value, note]) =>
                `<article class="tdash-kpi"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(note)}</small></article>`
        )
        .join('');
    document.getElementById('tdash-output').innerHTML = barChart(machines);
    document.getElementById('tdash-fabric').innerHTML = mixChart(fabrics, total);
    document.getElementById('tdash-lots').innerHTML = groupedRuns.length
        ? groupedRuns
              .map((run) => {
                  const progress = Number(run.planned_meters)
                      ? (run.actual_meters / Number(run.planned_meters)) * 100
                      : 0;
                  return `<tr><td><strong>${escapeHtml(run.sop)}</strong></td><td>${escapeHtml(run.machine_id)}</td><td>${escapeHtml(run.fabric || '—')}</td><td>${escapeHtml(run.spec || '—')}</td><td><strong>${format(run.actual_meters)} m</strong></td><td>${format(progress)}%</td></tr>`;
              })
              .join('')
        : '<tr><td colspan="6" class="tdash-empty">Chưa có lần chạy hoàn thành trong phạm vi đã chọn.</td></tr>';
}

async function render() {
    const version = ++requestVersion;
    const params = new URLSearchParams({
        date: dateFilter.value,
        machine: machineFilter.value,
        shift: shiftFilter.value
    });
    try {
        const response = await fetch(`/tenter/api/dashboard?${params}`, { cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || `Dashboard failed: ${response.status}`);
        if (version === requestVersion) renderDashboard(payload.runs || []);
    } catch (error) {
        if (version !== requestVersion) return;
        document.getElementById('tdash-kpis').innerHTML =
            `<article class="tdash-kpi"><span>KHÔNG THỂ TẢI DỮ LIỆU</span><small>${escapeHtml(error.message)}</small></article>`;
        document.getElementById('tdash-output').innerHTML = '';
        document.getElementById('tdash-fabric').innerHTML = '';
        document.getElementById('tdash-lots').innerHTML =
            '<tr><td colspan="6" class="tdash-empty">Không thể tải báo cáo.</td></tr>';
    }
}

async function loadMachineOptions() {
    try {
        const response = await fetch('/tenter/api/snapshot', { cache: 'no-store' });
        if (!response.ok) return;
        const payload = await response.json();
        const machineIds = Object.keys(payload.tenter_states || {}).sort();
        machineFilter.replaceChildren(new Option('Tất cả máy', 'all'));
        machineIds.forEach((machineId) => machineFilter.add(new Option(machineId, machineId)));
    } catch (error) {
        console.error('[Tenter] Machine filter unavailable', error);
    }
}

dateFilter.value = todayInVietnam();
machineFilter.addEventListener('change', render);
shiftFilter.addEventListener('change', render);
dateFilter.addEventListener('change', render);
updateReportButtonSize();
loadMachineOptions().finally(render);
