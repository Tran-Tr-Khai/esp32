export const WATER_API = Object.freeze({
    operational: Object.freeze({
        locations: '/water/api/fm_location',
        params: '/water/api/params',
        history: '/water/api/history',
        ws: '/water/ws',
        data: '/water/flowmeter_data',
        config: '/water/flowmeter_config',
    }),
    report: Object.freeze({
        locationsSummary: '/water/api/report/all_locations_summary',
        yearlySummary: '/water/api/report/yearly_summary',
        locations: '/water/api/report/locations',
        dailyVolume: '/water/api/report/daily_volume',
        monthlyVolume: '/water/api/report/monthly_volume',
    }),
    alarm: Object.freeze({
        status: '/water/api/wateralarm/status',
        history: '/water/api/wateralarm/history',
    }),
});

export const WATER_OPERATIONAL = Object.freeze({
    chartId: 'water-timeseries-chart',
    defaults: Object.freeze({
        location: 'Boiler',
        param: 'flow',
    }),
    selectors: Object.freeze({
        locationSelect: 'fm-loc',
        fromInput: 'fm-from',
        toInput: 'fm-to',
        exceptInput: 'fm-except',
        paramsMenu: 'menuParams',
        paramsToggle: 'btnParamsToggle',
        updateBtn: 'btn-update',
    }),
    queryParams: Object.freeze({
        location: 'location',
        param: 'param',
        from: 'from',
        to: 'to',
        granularity: 'granularity',
    }),
    meters: Object.freeze({
        'Workshop 2': { position: [95, 1130], serverId: 'WT0002' },
        'Workshop 3': { position: [198, 185], serverId: 'WT0003' },
        Boiler: { position: [660, 970], serverId: 'WT0004' },
        Total: { position: [95, 430], serverId: 'WT0001' },
        General: { position: [660, 185], serverId: 'WT0005' },
    }),
    fields: Object.freeze([
        { key: 'flow', dataProp: 'flow', unit: ' m³/h', decimals: 2 },
        { key: 'total', dataProp: 'total', unit: ' m³', decimals: 1 },
    ]),
    settings: Object.freeze({
        wsEndpoint: WATER_API.operational.ws,
        apiEndpoint: WATER_API.operational.data,
        dataKey: 'flowmeter_states',
        updateMsgType: 'flowmeter_update',
        pollIntervalMs: 5000,
    }),
});

export const WATER_REPORT = Object.freeze({
    api: WATER_API.report,
    colors: Object.freeze([
        '#4d9989', '#e69f44', '#4f90c9', '#a35f8f', '#80d35af8',
        '#a83838', '#4a6a82', '#9a7028', '#246c64', '#6e3838',
    ]),
    vsipLocation: 'Total',
    yearOffsets: Object.freeze({
        Total: 30465,
        General: 2868,
    }),
    monthNames: Object.freeze([
        'January','February','March','April','May','June',
        'July','August','September','October','November','December',
    ]),
});

export const WATER_ALARM = Object.freeze({
    pollIntervalMs: 5000,
    defaultConfig: Object.freeze({
        systemFilter: 'WS2100',
        apiUrl: WATER_API.alarm.status,
    }),
    systems: Object.freeze({
        WS2100: 'WS2100',
        WS2700: 'WS2700',
    }),
});
