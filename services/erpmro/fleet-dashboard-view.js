import { buildRepairMaterialInsight, countDistinctRepairPartTypes } from './material-insights.js';

function eligible(machine) {
    return machine.is_mro_required !== false && !machine.retired_at;
}

function rootLocationId(locationId, locationsById) {
    let current = locationsById.get(locationId);
    while (current?.parent_id != null) current = locationsById.get(current.parent_id);
    return current?.id ?? null;
}

function formatNumber(value) {
    return new Intl.NumberFormat('vi-VN').format(value);
}

function dashboardFilterUrl({
    site,
    area,
    month,
    machineId = null,
    trend,
    anchor = 'monthly-trend'
}) {
    const query = new URLSearchParams({ site, area: String(area), month });
    if (machineId != null) query.set('machine', String(machineId));
    if (trend === 'incidents-downtime' || trend === 'downtime') {
        query.set('trend', 'incidents-downtime');
    }
    return `/maintenance?${query.toString()}#${anchor}`;
}

function formatHours(minutes) {
    const hours = minutes / 60;
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(hours)} giờ`;
}

function getDowntimeMinutes(records) {
    return records.reduce((total, record) => total + (Number(record.downtime_minutes) || 0), 0);
}

function buildSiteAreaRows({
    data,
    sites,
    machines,
    repairs,
    locationsById,
    selectedArea,
    selectedSiteCode,
    selectedAreaId,
    totalIncidentCount
}) {
    const areasById = new Map(
        data.assets_locations
            .filter((location) => location.location_type === 'area')
            .map((location) => [location.id, location])
    );
    const areaIdByMachineId = new Map(
        machines.map((machine) => [machine.id, rootLocationId(machine.location_id, locationsById)])
    );

    return sites.flatMap((site) => {
        const siteMachines = machines.filter((machine) => machine.site_id === site.id);
        const siteAreaIds = new Set(
            siteMachines
                .map((machine) => areaIdByMachineId.get(machine.id))
                .filter((areaId) => areasById.has(areaId))
        );

        if (selectedArea?.site_id === site.id) siteAreaIds.add(selectedArea.id);
        if (selectedArea && selectedArea.site_id !== site.id) siteAreaIds.clear();

        const areas = [...siteAreaIds].map((areaId) => areasById.get(areaId));
        const hasUnassignedMachines = siteMachines.some(
            (machine) => !areasById.has(areaIdByMachineId.get(machine.id))
        );

        if (hasUnassignedMachines || areas.length === 0) {
            areas.push({
                id: null,
                name: hasUnassignedMachines ? 'Chưa phân khu' : '—'
            });
        }

        return areas.map((area) => {
            const areaMachineIds = new Set(
                siteMachines
                    .filter((machine) =>
                        area.id == null
                            ? !areasById.has(areaIdByMachineId.get(machine.id))
                            : areaIdByMachineId.get(machine.id) === area.id
                    )
                    .map((machine) => machine.id)
            );
            const areaRepairs = repairs.filter((record) => areaMachineIds.has(record.machine_id));
            const recordedParts = areaRepairs.flatMap((record) =>
                (record.parts || []).filter((part) => part.part_name || part.part_code)
            );
            const distinctPartTypeCount = countDistinctRepairPartTypes(areaRepairs);
            const incidentCount = areaRepairs.length;
            const affectedMachineCount = new Set(areaRepairs.map((record) => record.machine_id))
                .size;
            const downtimeMinutes = getDowntimeMinutes(areaRepairs);
            const incidentShareRatio = totalIncidentCount ? incidentCount / totalIncidentCount : 0;
            const incidentShare = totalIncidentCount ? Math.round(incidentShareRatio * 100) : 0;

            return {
                siteCode: site.code,
                siteName: site.name,
                areaName: area.name,
                areaFilterId: area.id ?? 'all',
                canFilterArea: area.id != null,
                isSiteSelected: selectedSiteCode === site.code,
                isAreaSelected: area.id != null && area.id === selectedAreaId,
                incidentCountSortValue: incidentCount,
                incidentCountDisplay: formatNumber(incidentCount),
                affectedMachineCountSortValue: affectedMachineCount,
                affectedMachineCountDisplay: formatNumber(affectedMachineCount),
                incidentShareSortValue: incidentShareRatio,
                incidentShareDisplay: `${incidentShare}%`,
                downtimeMinutesSortValue: downtimeMinutes,
                downtimeDisplay: formatHours(downtimeMinutes),
                recordedPartsSortValue: recordedParts.length,
                recordedPartsDisplay: formatNumber(recordedParts.length),
                distinctPartsDisplay: formatNumber(distinctPartTypeCount)
            };
        });
    });
}

function buildYearTrend(records, machineIds, year, selectedMonth) {
    const monthlyCounts = new Map();
    const monthlyMaterialCounts = new Map();
    const monthlyDowntimeMinutes = new Map();
    for (const record of records) {
        if (!machineIds.has(record.machine_id)) continue;
        const incidentMonth = String(record.incident_date || '').slice(0, 7);
        if (!incidentMonth.startsWith(`${year}-`)) continue;
        monthlyCounts.set(incidentMonth, (monthlyCounts.get(incidentMonth) || 0) + 1);
        const materialLines = (record.parts || []).filter(
            (part) => part.part_name || part.part_code
        ).length;
        monthlyMaterialCounts.set(
            incidentMonth,
            (monthlyMaterialCounts.get(incidentMonth) || 0) + materialLines
        );
        const downtimeMinutes = Number(record.downtime_minutes);
        if (Number.isFinite(downtimeMinutes) && downtimeMinutes > 0) {
            monthlyDowntimeMinutes.set(
                incidentMonth,
                (monthlyDowntimeMinutes.get(incidentMonth) || 0) + downtimeMinutes
            );
        }
    }

    const trend = Array.from({ length: 12 }, (_, index) => {
        const month = `${year}-${String(index + 1).padStart(2, '0')}`;
        const count = monthlyCounts.get(month) || 0;
        const materialCount = monthlyMaterialCounts.get(month) || 0;
        const downtimeMinutes = monthlyDowntimeMinutes.get(month) || 0;
        return {
            month,
            label: `T${index + 1}`,
            count,
            countDisplay: formatNumber(count),
            materialCount,
            materialCountDisplay: formatNumber(materialCount),
            downtimeMinutes,
            downtimeDisplay: formatHours(downtimeMinutes),
            downtimeHoursDisplay: new Intl.NumberFormat('vi-VN', {
                maximumFractionDigits: 1
            }).format(downtimeMinutes / 60),
            isSelected: month === selectedMonth
        };
    });
    const maxCount = Math.max(1, ...trend.flatMap((item) => [item.count, item.materialCount]));
    const maxIncidentCount = Math.max(1, ...trend.map((item) => item.count));
    const maxDowntimeMinutes = Math.max(1, ...trend.map((item) => item.downtimeMinutes));

    const chart = trend.map((item, index) => {
        const x = Math.round((index + 0.5) * 100);
        const y = Math.round(174 - (item.downtimeMinutes / maxDowntimeMinutes) * 142);
        const previous = trend[index - 1];
        const next = trend[index + 1];
        const leftLabel = previous && previous.downtimeMinutes <= item.downtimeMinutes;
        const rightLabel = next && next.downtimeMinutes <= item.downtimeMinutes;
        const labelOnRight = rightLabel || !leftLabel;
        const labelBelow = !leftLabel && !rightLabel;
        return {
            ...item,
            height: item.count
                ? `${Math.max(4, Math.round((item.count / maxCount) * 100))}%`
                : '0%',
            materialHeight: item.materialCount
                ? `${Math.max(4, Math.round((item.materialCount / maxCount) * 100))}%`
                : '0%',
            incidentOnlyHeight: item.count
                ? `${Math.max(4, Math.round((item.count / maxIncidentCount) * 100))}%`
                : '0%',
            downtimeChartX: x,
            downtimeChartY: y,
            downtimeLabelX: x + (labelOnRight ? 17 : -17),
            downtimeLabelY: y + (labelBelow ? 18 : -14),
            downtimeLabelAnchor: labelOnRight ? 'start' : 'end'
        };
    });

    return {
        months: chart,
        downtimeLinePoints: chart
            .map((item) => `${item.downtimeChartX},${item.downtimeChartY}`)
            .join(' ')
    };
}

export function buildFleetDashboard(data, filters = {}) {
    const today = data.meta.asOfLocalDate;
    const hasSelectedMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month || '');
    const month = hasSelectedMonth ? filters.month : today.slice(0, 7);
    const year = month.slice(0, 4);
    const trendMode =
        filters.trend === 'downtime' || filters.trend === 'incidents-downtime'
            ? 'incidents-downtime'
            : 'incidents-materials';
    const site = data.assets_sites.find((item) => item.code === filters.site);
    const siteCode = site?.code || 'all';
    const locationsById = new Map(data.assets_locations.map((item) => [item.id, item]));
    const allAreas = data.assets_locations.filter(
        (item) => item.location_type === 'area' && (!site || item.site_id === site.id)
    );
    const requestedAreaId = Number(filters.area);
    const selectedArea = allAreas.find((item) => item.id === requestedAreaId);
    const machines = data.assets_machines.filter(
        (machine) =>
            eligible(machine) &&
            (!site || machine.site_id === site.id) &&
            (!selectedArea ||
                rootLocationId(machine.location_id, locationsById) === selectedArea.id)
    );
    const machineIds = new Set(machines.map((machine) => machine.id));
    const selectedMachine = machines.find(
        (machine) => String(machine.id) === String(filters.machine || '')
    );
    const clearMachineFilterHref = dashboardFilterUrl({
        site: siteCode,
        area: selectedArea?.id || 'all',
        month,
        trend: trendMode,
        anchor: 'top-machines'
    });
    const insightMachineIds = selectedMachine ? new Set([selectedMachine.id]) : machineIds;
    const machinesById = new Map(machines.map((machine) => [machine.id, machine]));
    const siteCodesById = new Map(data.assets_sites.map((item) => [item.id, item.code]));
    const locationNamesById = new Map(data.assets_locations.map((item) => [item.id, item.name]));

    const repairsInMonth = data.maintenance_repair_records.filter(
        (record) =>
            machineIds.has(record.machine_id) &&
            String(record.incident_date || '').startsWith(month)
    );
    const incidentCountsByMachine = new Map();
    const repairsByMachine = new Map();
    for (const record of repairsInMonth) {
        incidentCountsByMachine.set(
            record.machine_id,
            (incidentCountsByMachine.get(record.machine_id) || 0) + 1
        );
        const machineRepairs = repairsByMachine.get(record.machine_id) || [];
        machineRepairs.push(record);
        repairsByMachine.set(record.machine_id, machineRepairs);
    }

    const affectedMachineCount = incidentCountsByMachine.size;
    const repeatMachineCount = [...incidentCountsByMachine.values()].filter(
        (count) => count > 1
    ).length;
    const downtimeMinutes = getDowntimeMinutes(repairsInMonth);
    const totalIncidentCount = repairsInMonth.length;

    const siteRows = buildSiteAreaRows({
        data,
        sites: site ? [site] : data.assets_sites,
        machines,
        repairs: repairsInMonth,
        locationsById,
        selectedArea,
        selectedSiteCode: siteCode,
        selectedAreaId: selectedArea?.id,
        totalIncidentCount
    });

    const topMachines = [...incidentCountsByMachine.entries()]
        .filter(([machineId]) => !selectedMachine || machineId === selectedMachine.id)
        .map(([machineId, incidentCount]) => {
            const machine = machinesById.get(machineId);
            const machineRepairs = repairsByMachine.get(machineId) || [];
            const repairsWithDowntime = machineRepairs.filter(
                (record) =>
                    record.downtime_minutes != null &&
                    String(record.downtime_minutes).trim() !== '' &&
                    Number.isFinite(Number(record.downtime_minutes))
            );
            const latestRepair = [...machineRepairs].sort(
                (a, b) =>
                    String(b.incident_date || '').localeCompare(String(a.incident_date || '')) ||
                    Number(b.id) - Number(a.id)
            )[0];
            const incidentShare = totalIncidentCount
                ? Math.round((incidentCount / totalIncidentCount) * 100)
                : 0;
            const latestIncidentDateSortValue = String(latestRepair?.incident_date || '');
            const repairHighlightQuery = latestRepair ? `?highlight=repair-${latestRepair.id}` : '';
            const detailHref = `/maintenance/machines/${machineId}${repairHighlightQuery}#repairs`;
            return {
                machineId,
                machineCode: machine.code,
                siteCode: siteCodesById.get(machine.site_id),
                areaName:
                    locationNamesById.get(rootLocationId(machine.location_id, locationsById)) ||
                    'Chưa phân khu',
                incidentCount,
                incidentCountDisplay: formatNumber(incidentCount),
                incidentShareDisplay: `${incidentShare}%`,
                downtimeDisplay: repairsWithDowntime.length
                    ? formatHours(getDowntimeMinutes(repairsWithDowntime))
                    : 'Chưa ghi nhận',
                downtimeMinutesSortValue: repairsWithDowntime.length
                    ? getDowntimeMinutes(repairsWithDowntime)
                    : '',
                latestIncidentDateSortValue,
                latestIncidentDate: latestIncidentDateSortValue
                    ? latestIncidentDateSortValue.split('-').reverse().join('/')
                    : '—',
                machineFilterHref: dashboardFilterUrl({
                    site: siteCode,
                    area: selectedArea?.id || 'all',
                    month,
                    machineId,
                    trend: trendMode,
                    anchor: 'top-machines'
                }),
                detailHref
            };
        })
        .sort(
            (a, b) =>
                b.incidentCount - a.incidentCount || a.machineCode.localeCompare(b.machineCode)
        )
        .map((machine, index) => {
            const machineFilterSelected =
                String(machine.machineId) === String(selectedMachine?.id || '');
            return {
                ...machine,
                rank: index + 1,
                machineFilterSelected,
                machineFilterHref: machineFilterSelected
                    ? clearMachineFilterHref
                    : machine.machineFilterHref,
                machineFilterTitle: machineFilterSelected
                    ? 'Hiển thị lại tất cả máy trong card và dữ liệu liên quan'
                    : 'Lọc card máy, vật tư và xu hướng theo mã máy'
            };
        });
    const yearTrend = buildYearTrend(
        data.maintenance_repair_records,
        insightMachineIds,
        year,
        hasSelectedMonth ? month : null
    );

    return {
        month,
        monthLabel: `${month.slice(5, 7)}/${year}`,
        year,
        trendMode,
        isDowntimeTrend: trendMode === 'incidents-downtime',
        siteCode,
        areaId: selectedArea?.id || 'all',
        selectedMachineId: selectedMachine?.id || '',
        selectedMachineFilter: selectedMachine
            ? { code: selectedMachine.code, name: selectedMachine.name }
            : null,
        clearMachineFilterHref,
        siteOptions: [
            { code: 'all', name: 'Tất cả nhà máy' },
            ...data.assets_sites.map((item) => ({
                code: item.code,
                name: item.name
            }))
        ].map((item) => ({ ...item, selected: item.code === siteCode })),
        areaOptions: [
            { id: 'all', name: 'Tất cả khu vực' },
            ...allAreas.map((item) => ({ id: item.id, name: item.name }))
        ].map((item) => ({
            ...item,
            selected: String(item.id) === String(selectedArea?.id || 'all')
        })),
        counts: {
            incidentsDisplay: formatNumber(totalIncidentCount),
            affectedMachinesDisplay: formatNumber(affectedMachineCount),
            repeatMachinesDisplay: formatNumber(repeatMachineCount),
            downtimeDisplay: formatHours(downtimeMinutes)
        },
        hasIncidents: totalIncidentCount > 0,
        hasTopMachines: topMachines.length > 0,
        topMachineLeadShareDisplay: topMachines[0]?.incidentShareDisplay || '0%',
        siteRows,
        topMachines,
        repairMaterialInsight: buildRepairMaterialInsight(data, insightMachineIds, month),
        trend: yearTrend.months,
        downtimeTrendLinePoints: yearTrend.downtimeLinePoints
    };
}
