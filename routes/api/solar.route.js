import express from 'express';

import { authenticate, authorize } from '../../middlewares/middleware.js';
import {
    get5MinData,
    getDailyMetrics,
    getDailyMetricsForMonth,
    getHourlyGeneration,
    getLatest5MinPower,
    getMonthlyMetricsForYear,
    getMonthlySummary,
    getYearlySummary
} from '../../models/solar.model.js';
import {
    getSolarGenerationMonth,
    getSolarGenerationToday
} from '../../models/solar/solar-generation.service.js';
import { getSolarLatestPower } from '../../models/solar/solar-latest-power.service.js';

const router = express.Router();

router.use(authenticate, authorize(['ADMIN', 'SYSADMIN']));

router.get('/daily', async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const data = await getDailyMetrics(date);

        if (!data) {
            return res.json({
                success: false,
                message: 'No data for this date',
                data: null
            });
        }

        const meterProd = data.meter_production_kwh || 0;
        const evnExport = data.evn_export_kwh || 0;
        const evnImport = data.evn_import_kwh || 0;

        const selfConsumption = meterProd - evnExport;
        const totalDemand = selfConsumption + evnImport;
        const selfSufficiencyRate =
            totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0;

        res.json({
            success: true,
            data: {
                ...data,
                self_consumption_kwh: roundEnergy(selfConsumption),
                self_sufficiency_pct: roundEnergy(selfSufficiencyRate),
                total_demand_kwh: roundEnergy(totalDemand)
            }
        });
    } catch (err) {
        console.error('[Solar API] daily error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/chart-5min', async (req, res) => {
    try {
        const date = req.query.date || new Date().toISOString().slice(0, 10);
        const rows = await get5MinData(date);
        const labels = rows.map(
            (row) => row.time_label || formatTimeLabel(row.record_datetime)
        );
        const solar = rows.map((row) => wattsToKilowatts(row.solar_power_w));
        const total = rows.map((row) => wattsToKilowatts(row.total_power_w));
        const evn = total.map((value, index) => roundPower(value - solar[index]));

        res.json({ success: true, labels, total, solar, evn });
    } catch (err) {
        console.error('[Solar API] chart-5min error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/monthly', async (req, res) => {
    try {
        const now = new Date();
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();
        const month =
            Number.parseInt(req.query.month, 10) || now.getMonth() + 1;
        const data = await getMonthlySummary(year, month);

        res.json({ success: true, data });
    } catch (err) {
        console.error('[Solar API] monthly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/bar-chart', async (req, res) => {
    try {
        const now = new Date();
        const mode = req.query.mode || 'daily';
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();

        if (mode === 'monthly') {
            const rows = await getMonthlyMetricsForYear(year);
            const monthNames = [
                'Jan',
                'Feb',
                'Mar',
                'Apr',
                'May',
                'Jun',
                'Jul',
                'Aug',
                'Sep',
                'Oct',
                'Nov',
                'Dec'
            ];

            return res.json(
                buildSolarBarChartResponse({
                    mode,
                    labels: rows.map((row) => monthNames[(row.month || 1) - 1]),
                    rows
                })
            );
        }

        const month =
            Number.parseInt(req.query.month, 10) || now.getMonth() + 1;
        const rows = await getDailyMetricsForMonth(year, month);

        return res.json(
            buildSolarBarChartResponse({
                mode,
                labels: rows.map((row) =>
                    new Date(row.record_date).getDate().toString()
                ),
                rows
            })
        );
    } catch (err) {
        console.error('[Solar API] bar-chart error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/yearly', async (req, res) => {
    try {
        const now = new Date();
        const year = Number.parseInt(req.query.year, 10) || now.getFullYear();
        const data = await getYearlySummary(year);

        if (!data) {
            return res.json({
                success: false,
                message: 'No data for this year',
                data: null
            });
        }

        const meterProd = data.total_meter_kwh || 0;
        const evnExport = data.total_evn_export || 0;
        const evnImport = data.total_evn_import || 0;
        const selfConsumption = meterProd - evnExport;
        const totalDemand = selfConsumption + evnImport;
        const selfSufficiencyRate =
            totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0;

        res.json({
            success: true,
            data: {
                ...data,
                self_consumption_kwh: roundEnergy(selfConsumption),
                self_sufficiency_pct: roundEnergy(selfSufficiencyRate),
                total_demand_kwh: roundEnergy(totalDemand),
                evn_export_kwh: evnExport
            }
        });
    } catch (err) {
        console.error('[Solar API] yearly error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/generation/today', async (req, res) => {
    try {
        const data = await getSolarGenerationToday({
            date: req.query.date || undefined,
            hourlyGenerationProvider: getHourlyGeneration
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] generation/today error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/generation/month', async (req, res) => {
    try {
        const data = await getSolarGenerationMonth({
            yearMonth: req.query.yearMonth || undefined,
            dailyMetricsForMonthProvider: getDailyMetricsForMonth
        });
        res.json(data);
    } catch (err) {
        console.error('[Solar API] generation/month error', err);
        res.status(500).json({ error: err.message });
    }
});

router.get('/latest-power', async (req, res) => {
    try {
        res.json(
            await getSolarLatestPower({
                latestPowerProvider: getLatest5MinPower
            })
        );
    } catch (err) {
        console.error('[Solar API] latest-power error', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

function buildSolarBarChartResponse({ mode, labels, rows }) {
    const solarUsed = rows.map((row) =>
        Math.max(
            0,
            roundEnergy(
                (row.meter_production_kwh || 0) - (row.evn_export_kwh || 0)
            )
        )
    );
    const surplus = rows.map((row) => roundEnergy(row.evn_export_kwh || 0));
    const solarTotal = rows.map((_, index) =>
        roundEnergy(solarUsed[index] + surplus[index])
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

function formatTimeLabel(value) {
    const match = String(value).match(/(\d{2}):(\d{2})/);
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

function wattsToKilowatts(value) {
    return roundPower((Number(value) || 0) / 1000);
}

function roundPower(value) {
    return Math.round(value * 10) / 10;
}

function roundEnergy(value) {
    return Math.round(value * 100) / 100;
}

export default router;
