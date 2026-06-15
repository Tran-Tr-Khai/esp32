function roundPower(value) {
    return Math.round((Number(value) || 0) * 10) / 10;
}

function wattsToKilowatts(value) {
    return roundPower((Number(value) || 0) / 1000);
}

function formatTimeLabel(value) {
    const match = String(value || '').match(/(\d{2}):(\d{2})/);
    if (match) return `${match[1]}:${match[2]}`;

    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
        return date.toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
    }

    return String(value);
}

function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

export function buildLatestPowerResponse(row) {
    if (!row) {
        return { success: false, data: null };
    }

    const solar = wattsToKilowatts(row.solar_power_w);
    const total = wattsToKilowatts(row.total_power_w);

    return {
        success: true,
        data: {
            total,
            solar,
            evn: roundPower(total - solar),
            time_label: row.time_label || formatTimeLabel(row.record_datetime)
        }
    };
}

export async function getSolarLatestPower({ latestPowerProvider } = {}) {
    const loadLatestPower = requireProvider(latestPowerProvider, 'latestPower');
    return buildLatestPowerResponse(await loadLatestPower());
}
