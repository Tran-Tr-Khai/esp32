export const POWER_METERS = Object.freeze({
    'ws2/PP-05-02': { position: [394.5, 142], serverId: 'PM0001' },
    'PP-05-01': { position: [394.5, 68], serverId: 'PM0002' },
    'PP-05-03': { position: [548.5, 68], serverId: 'PM0003' },
    'PP-05-05': { position: [548.5, 142], serverId: 'PM0004' },
    'PP-07-03': { position: [394.5, 728], serverId: 'PM0015' },
    'PP-07-01': { position: [394.5, 580], serverId: 'PM0013' },
    'PP-05-06': { position: [394.5, 233], serverId: 'PM0005' },
    'PP-05-08': { position: [548.5, 233], serverId: 'PM0007' },
    'PP-07-02': { position: [394.5, 652], serverId: 'PM0014' },
    'PP-06-01': { position: [394.5, 406.5], serverId: 'PM0009' },
    'PP-06-02': { position: [394.5, 479], serverId: 'PM0010' },
    'PP-06-03': { position: [548.5, 406.5], serverId: 'PM0011' },
    'PP-06-04': { position: [548.5, 479], serverId: 'PM0012' },
    'PP-04': { position: [548.5, 600], serverId: 'PM0016' },
    'Dirty water': { position: [711, 479], serverId: 'PM0023' },
    Domitory: { position: [711, 662], serverId: 'PM0025' },
    'PP-10': { position: [548.5, 715.5], serverId: 'PM0017' },
    Circulation: { position: [711, 406.5], serverId: 'PM0022' },
    'PP-05-10': { position: [548.5, 305], serverId: 'PM0008' },
    'PP-05-7': { position: [394.5, 305], serverId: 'PM0006' },
    'MSB 1': { position: [226, 138], serverId: 'PM0018' },
    'MSB 2': { position: [226, 372], serverId: 'PM0019' },
    'MSB 3': { position: [226, 260], serverId: 'PM0020' },
    'MSB 4': { position: [226, 583], serverId: 'PM0021' }
});

export function parsePowerMeterMessage(data) {
    const message = JSON.parse(data);
    return message?.type === 'powermeter_update' ? message.payload : message;
}

export const EVN_BUTTON_CONFIG = {
    groupId: 'evn-frame-group',
    position: [140, 54],
    width: 80,
    height: 35,
    rx: 1,
    stroke: '#2e7d32',
    strokeWidth: 0.7,
    fill: 'rgba(255,255,255,0.95)',
    label: 'EVN Dashboard',
    labelColor: '#111'
};

export const SOLAR_BUTTON_CONFIG = Object.freeze({
    groupId: 'solar-frame-group',
    position: [150, 715],
    width: 80,
    height: 35,
    rx: 1,
    stroke: '#f57c00',
    strokeWidth: 0.7,
    fill: 'rgba(255,255,255,0.95)',
    label: 'Solar Dashboard',
    labelColor: '#111'
});

export const GRAFANA_CONFIG = Object.freeze({
    basePath: '/grafana',
    dashboardUid: 'adwxj4n',
    dashboardSlug: 'pwmeter-dashboard',
    refresh: '10s'
});
