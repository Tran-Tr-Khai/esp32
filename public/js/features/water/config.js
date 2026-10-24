const WATER_REALTIME_DEFAULTS = Object.freeze({
    reconnectDelayMs: 3000
});

export const WATER_API = Object.freeze({
    operational: Object.freeze({
        locations: '/water/api/flow/locations',
        params: '/water/api/flow/parameters',
        history: '/water/api/flow/history',
        ws: '/water/ws/flow'
    }),
    report: Object.freeze({
        locationsSummary: '/water/api/reports/locations-summary',
        yearlySummary: '/water/api/reports/yearly-summary',
        dailyVolume: '/water/api/reports/daily-volume',
        monthlyVolume: '/water/api/reports/monthly-volume'
    }),
    alarm: Object.freeze({
        history: '/water/api/alarm/history',
        ws: '/water/ws/alarm'
    })
});

export function parseWaterRealtimeMessage(data, expectedType) {
    const message = typeof data === 'string' ? JSON.parse(data) : data;
    return message?.type === expectedType ? message.payload : message;
}

export const WATER_OPERATIONAL = Object.freeze({
    chartId: 'water-timeseries-chart',
    defaults: Object.freeze({
        location: 'Boiler',
        param: 'flow'
    }),
    selectors: Object.freeze({
        locationSelect: 'fm-loc',
        fromInput: 'fm-from',
        toInput: 'fm-to',
        exceptInput: 'fm-except',
        paramsMenu: 'menuParams',
        paramsToggle: 'btnParamsToggle',
        updateBtn: 'btn-update'
    }),
    queryParams: Object.freeze({
        location: 'location',
        param: 'param',
        from: 'from',
        to: 'to',
        granularity: 'granularity'
    }),
    meters: Object.freeze({
        'Workshop 2': { position: [95, 1130], serverId: 'WT0002' },
        'Workshop 3': { position: [198, 185], serverId: 'WT0003' },
        Boiler: { position: [660, 970], serverId: 'WT0004' },
        Total: { position: [95, 430], serverId: 'WT0001' },
        General: { position: [660, 185], serverId: 'WT0005' }
    }),
    fields: Object.freeze([
        { key: 'flow', dataProp: 'flow', unit: ' m3/h', decimals: 2 },
        { key: 'total', dataProp: 'total', unit: ' m3', decimals: 1 }
    ]),
    settings: Object.freeze({
        ...WATER_REALTIME_DEFAULTS,
        wsEndpoint: WATER_API.operational.ws
    })
});

export const WATER_REPORT = Object.freeze({
    api: WATER_API.report,
    colors: Object.freeze([
        '#4d9989',
        '#e69f44',
        '#4f90c9',
        '#a35f8f',
        '#80d35af8',
        '#a83838',
        '#4a6a82',
        '#9a7028',
        '#246c64',
        '#6e3838'
    ]),
    vsipLocation: 'Total',
    yearOffsets: Object.freeze({
        Total: 30465,
        General: 2868
    }),
    monthNames: Object.freeze([
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December'
    ])
});

export const WATER_ALARM = Object.freeze({
    ...WATER_REALTIME_DEFAULTS,
    defaultConfig: Object.freeze({
        systemFilter: 'WS2100',
        wsEndpoint: WATER_API.alarm.ws
    }),
    systems: Object.freeze({
        WS2100: 'WS2100',
        WS2700: 'WS2700'
    })
});
