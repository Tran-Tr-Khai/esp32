import { todayInVietnam } from '../../utils/postgres.js';
import {
    getWaterPeriodUsageSummary,
    getWaterUsageBuckets
} from '../../models/water/usage-intervals.model.js';

function normalizeYear(value) {
    const currentYear = Number(todayInVietnam().slice(0, 4));
    const year = Number(value);
    return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : currentYear;
}

function normalizeMonth(value) {
    const month = Number(value);
    return Number.isInteger(month) && month >= 1 && month <= 12
        ? month
        : Number(todayInVietnam().slice(5, 7));
}

function formatDate(date) {
    return date.toISOString().slice(0, 10);
}

function monthDateRange(month, year) {
    const normalizedYear = normalizeYear(year);
    const normalizedMonth = normalizeMonth(month);
    const firstDay = new Date(Date.UTC(normalizedYear, normalizedMonth - 1, 1));
    const nextMonth = new Date(Date.UTC(normalizedYear, normalizedMonth, 1));
    return {
        fromDate: formatDate(firstDay),
        toDate: formatDate(new Date(nextMonth.getTime() - 86_400_000))
    };
}

function yearDateRange(year) {
    const normalizedYear = normalizeYear(year);
    return { fromDate: `${normalizedYear}-01-01`, toDate: `${normalizedYear}-12-31` };
}

function normalizeLocations(locations) {
    return Array.isArray(locations)
        ? locations.map((location) => String(location).trim()).filter(Boolean)
        : [];
}

export function getMonthDateRange(month, year) {
    return monthDateRange(month, year);
}

export async function getAllLocationsSummary(month, year) {
    const range = monthDateRange(month, year);
    return getWaterPeriodUsageSummary(range.fromDate, range.toDate);
}

export async function getYearlyLocationsSummary(year) {
    const range = yearDateRange(year);
    return getWaterPeriodUsageSummary(range.fromDate, range.toDate);
}

export async function getDailyVolumeByLocation(locations, fromDate, toDate) {
    const rows = await getWaterUsageBuckets({
        fromDate,
        toDate,
        bucket: 'day',
        locations: normalizeLocations(locations).filter((location) => location !== 'all')
    });
    return rows.map((row) => ({
        date: row.bucket,
        location: row.location,
        consume_m3: row.consume_m3,
        estimated_m3: row.estimated_m3,
        longest_estimated_interval_minutes: row.longest_estimated_interval_minutes,
        estimated_intervals: row.estimated_intervals
    }));
}

export async function getMonthlyVolumeByLocation(locations, year) {
    const normalizedYear = normalizeYear(year);
    const rows = await getWaterUsageBuckets({
        fromDate: `${normalizedYear}-01-01`,
        toDate: `${normalizedYear}-12-31`,
        bucket: 'month',
        locations: normalizeLocations(locations).filter((location) => location !== 'all')
    });
    return rows.map((row) => ({
        year: Number(row.bucket.slice(0, 4)),
        month: Number(row.bucket.slice(5, 7)),
        location: row.location,
        consume_m3: row.consume_m3,
        estimated_m3: row.estimated_m3,
        longest_estimated_interval_minutes: row.longest_estimated_interval_minutes,
        estimated_intervals: row.estimated_intervals
    }));
}
