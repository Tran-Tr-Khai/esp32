function roundEnergy(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
}

function roundPower(value) {
    return Math.round((Number(value) || 0) * 10) / 10;
}

function sumValues(values) {
    return (values || []).reduce((total, value) => total + (Number(value) || 0), 0);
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

export function buildDailyMetricsResponse(data) {
    if (!data) {
        return null;
    }

    const meterProd = Number(data.meter_production_kwh || 0);
    const evnExport = Number(data.evn_export_kwh || 0);
    const evnImport = Number(data.evn_import_kwh || 0);
    const selfConsumption = meterProd - evnExport;
    const totalDemand = selfConsumption + evnImport;
    const selfSufficiencyRate = totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0;

    return {
        ...data,
        self_consumption_kwh: roundEnergy(selfConsumption),
        self_sufficiency_pct: roundEnergy(selfSufficiencyRate),
        total_demand_kwh: roundEnergy(totalDemand)
    };
}

export function buildMonthlySummaryResponse(data) {
    if (!data) {
        return null;
    }

    const meterProd = Number(data.total_meter_kwh || 0);
    const evnExport = Number(data.total_evn_export || 0);
    const evnImport = Number(data.total_evn_import || 0);
    const selfConsumption = meterProd - evnExport;
    const totalDemand = selfConsumption + evnImport;
    const selfSufficiencyRate = totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0;

    return {
        ...data,
        self_consumption_kwh: roundEnergy(selfConsumption),
        self_sufficiency_pct: roundEnergy(selfSufficiencyRate),
        total_demand_kwh: roundEnergy(totalDemand),
        evn_export_kwh: roundEnergy(evnExport)
    };
}

export function buildYearlySummaryResponse(data) {
    if (!data) {
        return null;
    }

    const meterProd = Number(data.total_meter_kwh || 0);
    const evnExport = Number(data.total_evn_export || 0);
    const evnImport = Number(data.total_evn_import || 0);
    const selfConsumption = meterProd - evnExport;
    const totalDemand = selfConsumption + evnImport;
    const selfSufficiencyRate = totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0;

    return {
        ...data,
        self_consumption_kwh: roundEnergy(selfConsumption),
        self_sufficiency_pct: roundEnergy(selfSufficiencyRate),
        total_demand_kwh: roundEnergy(totalDemand),
        evn_export_kwh: roundEnergy(evnExport)
    };
}

export function buildSolarBarChartResponse({ mode, labels, rows }) {
    const solarUsed = (rows || []).map((row) =>
        Math.max(
            0,
            roundEnergy((Number(row.meter_production_kwh) || 0) - (Number(row.evn_export_kwh) || 0))
        )
    );
    const surplus = (rows || []).map((row) => roundEnergy(row.evn_export_kwh || 0));
    const solarTotal = (rows || []).map((_, index) =>
        roundEnergy((solarUsed[index] || 0) + (surplus[index] || 0))
    );

    return {
        success: true,
        mode,
        labels,
        solarUsed,
        surplus,
        solarTotal
    };
}

export function buildFiveMinuteChartResponse(rows) {
    const labels = (rows || []).map(
        (row) => row.time_label || formatTimeLabel(row.record_datetime)
    );
    const solar = (rows || []).map((row) => wattsToKilowatts(row.solar_power_w));
    const total = (rows || []).map((row) => wattsToKilowatts(row.total_power_w));
    const evn = total.map((value, index) => roundPower(value - solar[index]));

    return { success: true, labels, total, solar, evn };
}
