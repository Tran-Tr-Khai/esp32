import { engine } from 'express-handlebars';
import { formatMachineSpecifications, formatTimestamp } from './helpers.js';

export const expressEngine = engine({
    defaultLayout: 'main.hbs',
    layoutsDir: 'views/_layouts',
    partialsDir: ['views/cms', 'views/erpmro/partials', 'views/shared/partials'],
    extname: '.hbs',
    helpers: {
        sub: (a, b) => a - b, // Subtract helper
        add: (a, b) => a + b, // Add helper
        eq: (a, b) => a === b, // Equality check
        maintenanceStatus: (value) => String(value || 'unknown')
            .replaceAll('_', ' ')
            .replace(/\b\w/g, (letter) => letter.toUpperCase()),
        hasItems: (value) => Array.isArray(value) && value.length > 0,
        gt: (a, b) => a > b, // Greater than check
        lt: (a, b) => a < b, // Less than check
        max: (a, b) => Math.max(a, b), // Get max value
        min: (a, b) => Math.min(a, b), // Get min value
        range: (start, end) => {
            let result = [];
            for (let i = start; i <= end; i++) {
                result.push(i);
            }
            return result;
        },
        increment: (value) => value + 1, // Increments value by 1
        decrement: (value) => value - 1, // Optional: Decrement helper
        formatMachineId: function (id) {
            return '#' + String(id).padStart(3, '0');
        },
        machineCount: function (count) {
            const value = Number(count) || 0;
            return `${value} machine${value === 1 ? '' : 's'}`;
        },
        stockState: function (inventory) {
            const value = Number(inventory) || 0;
            return value === 0 ? 'is-stock-empty' : value <= 2 ? 'is-stock-low' : 'is-stock-ok';
        },
        convertDecimalHoursToTime: function (decimalHours) {
            decimalHours = String(decimalHours).replaceAll(',', '');
            const hours = Math.floor(decimalHours);
            const minutes = Math.round((decimalHours - hours) * 60);
            return `${hours}:${minutes.toString().padStart(2, '0')}`;
        },
        ifRole: function (allowedRoles, options) {
            const roles = allowedRoles.split(',').map((role) => role.trim());
            const userRole = options.data.root.user ? options.data.root.user.role : null;

            if (userRole && roles.includes(userRole)) {
                return options.fn(this);
            }
            return options.inverse(this);
        },
        json: (context) => JSON.stringify(context, null, 2),
        formatTimestamp,
        formatMachineSpecifications
    }
});
