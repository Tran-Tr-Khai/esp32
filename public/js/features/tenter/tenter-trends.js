// Use the PLC reading time, never the broadcast time.
export function mergeHistory(history, incoming, now = Date.now()) {
    const samples = new Map();
    for (const sample of [...incoming, ...history]) {
        if (
            Number.isFinite(sample.time) &&
            sample.time >= now - 30 * 60 * 1000 &&
            sample.time <= now
        ) {
            samples.set(sample.time, sample);
        }
    }
    return [...samples.values()].sort((a, b) => a.time - b.time).slice(-120);
}

export function appendSample(history, timestamp, values) {
    const time = Date.parse(timestamp);
    if (!Number.isFinite(time)) return history;
    const last = history.at(-1);
    if (last && time <= last.time) return history;
    return [...history, { time, values }].slice(-120);
}

export function trendGeometry(history, key) {
    const valid = history.filter((sample) => Number.isFinite(sample.values[key]));
    if (valid.length < 2) return null;
    const min = Math.min(...valid.map((sample) => sample.values[key]));
    const max = Math.max(...valid.map((sample) => sample.values[key]));
    const start = history[0].time;
    const end = history.at(-1).time;
    const range = max - min;
    const points = history.map((sample) => {
        const value = sample.values[key];
        if (!Number.isFinite(value)) return null;
        const x = 4 + ((sample.time - start) / (end - start || 1)) * 232;
        const y = range ? 54 - ((value - min) / range) * 44 : 32;
        return { x, y };
    });
    const pathParts = [];
    let segment = [];
    const flushSegment = () => {
        if (!segment.length) return;
        pathParts.push(`M${segment[0].x.toFixed(2)},${segment[0].y.toFixed(2)}`);
        for (let index = 1; index < segment.length; index += 1) {
            const previous = segment[index - 1];
            const current = segment[index];
            const middle = { x: (previous.x + current.x) / 2, y: (previous.y + current.y) / 2 };
            pathParts.push(
                `Q${previous.x.toFixed(2)},${previous.y.toFixed(2)} ${middle.x.toFixed(2)},${middle.y.toFixed(2)}`
            );
        }
        if (segment.length > 1) {
            const previous = segment.at(-2);
            const last = segment.at(-1);
            pathParts.push(
                `Q${previous.x.toFixed(2)},${previous.y.toFixed(2)} ${last.x.toFixed(2)},${last.y.toFixed(2)}`
            );
        }
    };
    points.forEach((point, index) => {
        if (index && history[index].time - history[index - 1].time > 45000) {
            flushSegment();
            segment = [];
        }
        if (!point) {
            flushSegment();
            segment = [];
        } else segment.push(point);
    });
    flushSegment();
    return { path: pathParts.join(' '), min, max, start, end, count: valid.length };
}

export function multiTrendGeometry(history, keys) {
    if (!history.length || !keys.length) return null;

    const start = history[0].time;
    const end = history.at(-1).time;
    const values = keys.map((key) =>
        history.map((sample) => (Number.isFinite(sample.values[key]) ? sample.values[key] : null))
    );
    const valid = values.flat().filter((value) => value !== null);
    if (valid.length < 2) return null;

    const min = Math.min(...valid);
    const max = Math.max(...valid);
    const range = max - min;
    const toPath = (series) => {
        const points = series.map((value, index) => {
            if (value === null) return null;
            const x = 4 + ((history[index].time - start) / (end - start || 1)) * 840;
            const y = range ? 90 - ((value - min) / range) * 80 : 50;
            return { x, y };
        });
        const pathParts = [];
        let segment = [];
        const flushSegment = () => {
            if (!segment.length) return;
            pathParts.push(`M${segment[0].x.toFixed(2)},${segment[0].y.toFixed(2)}`);
            for (let index = 1; index < segment.length; index += 1) {
                const previous = segment[index - 1];
                const current = segment[index];
                const middle = { x: (previous.x + current.x) / 2, y: (previous.y + current.y) / 2 };
                pathParts.push(
                    `Q${previous.x.toFixed(2)},${previous.y.toFixed(2)} ${middle.x.toFixed(2)},${middle.y.toFixed(2)}`
                );
            }
            if (segment.length > 1) {
                const previous = segment.at(-2);
                const last = segment.at(-1);
                pathParts.push(
                    `Q${previous.x.toFixed(2)},${previous.y.toFixed(2)} ${last.x.toFixed(2)},${last.y.toFixed(2)}`
                );
            }
        };

        points.forEach((point, index) => {
            if (index && history[index].time - history[index - 1].time > 45000) {
                flushSegment();
                segment = [];
            }
            if (!point) {
                flushSegment();
                segment = [];
            } else segment.push(point);
        });
        flushSegment();
        const lastIndex = series.findLastIndex((value) => value !== null);
        return {
            path: pathParts.join(' '),
            lastValue: lastIndex >= 0 ? series[lastIndex] : null,
            lastPoint: lastIndex >= 0 ? points[lastIndex] : null
        };
    };

    return {
        min,
        max,
        start,
        end,
        count: valid.length,
        series: keys.map((key, index) => ({
            key,
            ...toPath(values[index]),
            count: values[index].filter((value) => value !== null).length
        }))
    };
}
