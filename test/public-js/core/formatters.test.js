import assert from 'node:assert/strict';
import test from 'node:test';

import { toLocalDateKey, toLocalMonthKey } from '../../../public/js/core/date-formatters.js';
import {
    formatCompactNumber,
    formatEnergy,
    sumNumbers
} from '../../../public/js/core/number-formatters.js';

test('date keys use local date components', () => {
    const date = new Date(2026, 5, 6, 23, 30);
    assert.equal(toLocalDateKey(date), '2026-06-06');
    assert.equal(toLocalMonthKey(date), '2026-06');
});

test('number formatters normalize invalid values', () => {
    assert.equal(formatEnergy(null), '0.0');
    assert.equal(formatCompactNumber(12500), '12.5K');
    assert.equal(sumNumbers([1, '2', null, 'invalid']), 3);
});
