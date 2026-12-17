const tooltip = document.getElementById('custom-tooltip');
import { weavingApi } from './weaving-api.js';

const DISPLAY_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const timelineTimeFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: DISPLAY_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
});

function parseUtcTimestamp(value) {
    if (!value) return null;

    const text = String(value).trim().replace(' ', 'T');
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
    const parsed = new Date(hasTimezone ? text : `${text}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getLocalMinutes(value) {
    const parts = timelineTimeFormatter.formatToParts(value);
    const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
    return Number(values.hour) * 60 + Number(values.minute);
}

function formatLocalTime(value) {
    return timelineTimeFormatter.format(value);
}

function renderTimeline(containerSelector, data) {
    const container = document.querySelector(containerSelector);
    container.innerHTML = "";

    const totalMinutes = 1440; // 24 * 60

    let data_blocks = [];

    data.forEach(block => {
        if(!block.start_time || !block.end_time) return; 
        const start = parseUtcTimestamp(block.start_time);
        const end = parseUtcTimestamp(block.end_time);
        if (!start || !end) return;

        const startMinutes = getLocalMinutes(start);
        let endMinutes = getLocalMinutes(end);
        if (endMinutes === 0 && startMinutes > 0) endMinutes = totalMinutes;
        if (endMinutes <= startMinutes) return;

        data_blocks.push({
            status: block.status,
            start,
            end,
            startMinutes,
            endMinutes,
            duration_seconds: Number(block.duration_seconds) || 0
        });
    });

    for (let i = 1; i < data_blocks.length; i++) {
        if (data_blocks[i].status == data_blocks[i - 1].status) {
            data_blocks[i - 1].end = data_blocks[i].end;
            data_blocks[i - 1].endMinutes = data_blocks[i].endMinutes;
            data_blocks[i - 1].duration_seconds += data_blocks[i].duration_seconds;

            data_blocks.splice(i, 1);
            i--;
        }
    }

    data_blocks.forEach(block => {
        const { start, end, status, duration_seconds } = block;
        const leftPercent = (block.startMinutes / totalMinutes) * 100;
        const widthPercent = ((block.endMinutes - block.startMinutes) / totalMinutes) * 100;

        const div = document.createElement("div");
        div.className = `timeline-block ${status}`;
        div.style.left = `${leftPercent}%`;
        div.style.width = `${widthPercent}%`;
        div.dataset.start = formatLocalTime(start);
        div.dataset.end = block.endMinutes === totalMinutes ? '24:00' : formatLocalTime(end);
        div.dataset.duration = `${Math.floor(duration_seconds / 3600)}h${Math.ceil((duration_seconds % 3600) / 60)}m`;

        addTooltipEventListener(div);
        container.appendChild(div);
    });
}

function createTimelineHTML(dateStr) {
    return `
        <div class="mb-3">
            <div class="timeline-date">${dateStr}</div>
            <div class="timeline-container" id="timeline-${dateStr.replaceAll('/', '')}"></div>
            <div class="timeline-hours d-flex justify-content-between mt-1">
                <span>0h</span><span>3h</span><span>6h</span><span>9h</span><span>12h</span>
                <span>15h</span><span>18h</span><span>21h</span><span>24h</span>
            </div>
        </div>
    `;
}

function createDateObject(dateStr) {
    let dateParts = dateStr.split("/");
    return new Date(+dateParts[2], dateParts[1] - 1, +dateParts[0]);
}

function getLast5Dates(date = new Date()) {
    const dates = [];
    for (let i = 0; i < 5; i++) {
        const d = new Date(date);
        d.setDate(date.getDate() - i);
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const dateStr = `${day}/${month}`;
        const dateParam = d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
        dates.push({ display: dateStr, param: dateParam });
    }
    return dates;
}

let last5TimelineRequestVersion = 0;

export function invalidateLast5Timelines() {
    last5TimelineRequestVersion += 1;
}

export function loadLast5Timelines(machine_id, date) {
    const requestVersion = ++last5TimelineRequestVersion;
    const container = document.getElementById("multi-day-timelines");
    if (!container) return;
    container.innerHTML = '';
    const dates = getLast5Dates(createDateObject(date));
    dates.forEach(({ display, param }) => {
        // 1. Tạo HTML dòng timeline
        container.innerHTML += createTimelineHTML(display);

        // 2. Gọi API và render timeline
        weavingApi.getMachineTimeline(machine_id, param)
            .done(function (response) {
                if (requestVersion !== last5TimelineRequestVersion) return;
                renderTimeline(`#timeline-${display.replaceAll('/', '')}`, response.data);
            });
    });
}

function addTooltipEventListener(block) {
    block.addEventListener('mousemove', (e) => {
        const start = block.getAttribute('data-start');
        const end = block.getAttribute('data-end');
        const duration = block.getAttribute('data-duration');

        tooltip.style.opacity = '1';
        tooltip.style.left = e.pageX + 15 + 'px';  // offset a bit right
        tooltip.style.top = e.pageY + 15 + 'px';   // offset a bit down

        tooltip.innerHTML = `
            <div><strong>${start} - ${end}</strong></div>
            <div><strong>Duration:</strong> ${duration}</div>
        `;
    });

    block.addEventListener('mouseleave', () => {
        tooltip.style.opacity = '0';
    });
}
