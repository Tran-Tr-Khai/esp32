import assert from 'node:assert/strict';
import test from 'node:test';

import { getElement, onReady, setHidden, setText } from '../../../public/js/core/dom-utils.js';

test('DOM utilities resolve elements and update common state', () => {
    const element = { hidden: false, textContent: '' };
    const root = {
        getElementById: (id) => (id === 'target' ? element : null),
        querySelector: () => null
    };

    assert.equal(getElement('target', root), element);
    assert.equal(setText('target', 'Ready', root), element);
    assert.equal(element.textContent, 'Ready');
    setHidden('target', true, root);
    assert.equal(element.hidden, true);
});

test('onReady runs immediately or waits for DOMContentLoaded', () => {
    let immediateRuns = 0;
    onReady(
        () => {
            immediateRuns += 1;
        },
        { readyState: 'complete' }
    );
    assert.equal(immediateRuns, 1);

    let listener;
    const loadingDocument = {
        readyState: 'loading',
        addEventListener: (eventName, callback, options) => {
            assert.equal(eventName, 'DOMContentLoaded');
            assert.deepEqual(options, { once: true });
            listener = callback;
        }
    };
    onReady(() => {
        immediateRuns += 1;
    }, loadingDocument);
    listener();
    assert.equal(immediateRuns, 2);
});
