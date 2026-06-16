export const popupPages = [
    {
        path: '/popup/env',
        label: 'Factory Environment'
    },
    {
        path: '/popup/sol',
        label: 'Solar'
    },
    {
        path: '/popup/water',
        label: 'Water System'
    },
    {
        path: '/popup/electric-realtime',
        label: 'Electricity Realtime Diagram'
    },
    {
        path: '/popup/electric',
        label: 'Electricity'
    },
    {
        path: '/popup/electric-report',
        label: 'Electricity Report'
    }
];

export function getPopupRotationMs(value) {
    const seconds = Number.parseInt(value, 10);
    const normalizedSeconds = Number.isFinite(seconds) ? Math.min(Math.max(seconds, 10), 3600) : 30;
    return normalizedSeconds * 1000;
}
