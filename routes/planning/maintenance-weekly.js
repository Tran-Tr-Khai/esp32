function toISO(date) { return date.toISOString().slice(0, 10); }
function addDays(value, days) {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return toISO(date);
}
function weekStart(value) {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return toISO(date);
}
function isoWeek(start) {
    const thursday = new Date(`${addDays(start, 3)}T00:00:00Z`);
    const year = thursday.getUTCFullYear();
    const first = weekStart(`${year}-01-04`);
    const number = Math.round((new Date(`${start}T00:00:00Z`) - new Date(`${first}T00:00:00Z`)) / 604800000) + 1;
    return { year, number };
}

/** Complete ISO weeks intersecting the selected calendar year or month. */
export function maintenanceWeeks(year, month = '', today = '') {
    const rangeStart = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`;
    const rangeEnd = month ? toISO(new Date(Date.UTC(year, Number(month), 0))) : `${year}-12-31`;
    const weeks = [];
    for (let start = weekStart(rangeStart); start <= rangeEnd; start = addDays(start, 7)) {
        const end = addDays(start, 6);
        const iso = isoWeek(start);
        weeks.push({ start, end, number: iso.number, label: `W${String(iso.number).padStart(2, '0')}`, tone: (Math.floor((iso.number - 1) / 4) % 4) + 1, isToday: today >= start && today <= end });
    }
    return weeks;
}

export function buildMaintenanceMatrix(weeks, occurrences, plans, teamId = null) {
    const byPlan = new Map();
    for (const occurrence of occurrences) {
        const key = String(occurrence.plan_id);
        if (!byPlan.has(key)) byPlan.set(key, []);
        byPlan.get(key).push(occurrence);
    }
    const rows = plans.filter((plan) => byPlan.has(String(plan.id)))
        .sort((a, b) => String(a.team_name).localeCompare(String(b.team_name))
            || String(a.machine_code).localeCompare(String(b.machine_code)) || String(a.name).localeCompare(String(b.name)))
        .map((plan, index) => {
            const jobs = [...byPlan.get(String(plan.id))].sort((a, b) => a.week_start.localeCompare(b.week_start));
            const cells = weeks.map((week) => {
                const occurrences = jobs.filter((job) => job.week_start === week.start);
                const states = occurrences.map((item) => item.display_status === 'overdue' ? 'overdue'
                    : item.status === 'completed' ? 'complete' : item.status === 'skipped' ? 'skipped'
                        : item.status === 'in_progress' ? 'in-progress' : 'scheduled');
                const markerState = ['overdue', 'in-progress', 'scheduled', 'skipped', 'complete'].find((state) => states.includes(state)) || '';
                const marker = markerState === 'overdue' ? '!' : markerState === 'complete' ? '\u2713'
                    : markerState === 'skipped' ? '\u2013' : markerState === 'in-progress' ? '\u25d0' : '\u25cb';
                return { ...week, occurrences, markerState, marker, multiple: occurrences.length > 1, occurrence: occurrences[0] };
            });
            const completedCount = jobs.filter((job) => job.status === 'completed').length;
            return { ...plan, rowNumber: index + 1, cells, jobCount: jobs.length, completedCount, progressPercent: jobs.length ? Math.round(completedCount / jobs.length * 100) : 0 };
        });
    return { weeks, rows, planTableRows: plans.filter((plan) => plan.is_active && (!teamId || Number(plan.team_id) === Number(teamId))), columnCount: weeks.length + 4 };
}
