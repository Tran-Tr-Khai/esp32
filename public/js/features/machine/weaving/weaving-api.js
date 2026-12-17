const $ = window.jQuery || window.$;

function getJson(url, data) {
    if (!$) throw new Error('Weaving API requires jQuery to be loaded.');
    return $.ajax({ url, method: 'GET', data, dataType: 'json' });
}

export const weavingApi = Object.freeze({
    getWorkshopPerformance(filters) {
        return getJson('/machine/api/weaving/workshop-2/performance', filters);
    },
    getMachinePerformance(machineId, dateRange) {
        return getJson(
            `/machine/api/weaving/machines/${encodeURIComponent(machineId)}/performance`,
            dateRange
        );
    },
    getMachineTimeline(machineId, date) {
        return getJson(
            `/machine/api/weaving/machines/${encodeURIComponent(machineId)}/timeline`,
            { date }
        );
    },
    getMachineMonthlyPerformance(machineId, date) {
        return getJson(
            `/machine/api/weaving/machines/${encodeURIComponent(machineId)}/monthly-performance`,
            { date }
        );
    }
});
