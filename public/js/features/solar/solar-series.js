function sample(value) {
    if (value == null || String(value).trim() === '') return null;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

export function buildFiveMinuteChartData(json) {
    const labels = buildFiveMinuteLabels();
    const indexByLabel = new Map(labels.map((label, index) => [label, index]));
    const total = Array.from({ length: labels.length }, () => null);
    const solar = Array.from({ length: labels.length }, () => null);
    const evn = Array.from({ length: labels.length }, () => null);

    (json.labels || []).forEach((label, index) => {
        const normalizedLabel = normalizeTimeLabel(label);
        const targetIndex = indexByLabel.get(normalizedLabel);

        if (targetIndex === undefined) {
            return;
        }

        total[targetIndex] = sample(json.total?.[index]);
        solar[targetIndex] = sample(json.solar?.[index]);
        evn[targetIndex] = sample(json.evn?.[index]);
    });

    return { labels, total, solar, evn };
}

function buildFiveMinuteLabels() {
    const labels = [];

    for (let hour = 0; hour < 24; hour += 1) {
        for (let minute = 0; minute < 60; minute += 5) {
            labels.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
        }
    }

    return labels;
}

function normalizeTimeLabel(label) {
    const text = String(label || '').trim();
    const match = text.match(/^(\d{2}):(\d{2})/);

    if (match) {
        return `${match[1]}:${match[2]}`;
    }

    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    return text;
}
