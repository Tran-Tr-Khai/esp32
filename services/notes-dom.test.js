import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sanitizeNoteHtml } from '../models/notes.model.js';

const chrome = process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

test('ChatGPT fixture keeps static layout through copy, paste, save and reopen at two widths', {
    skip: !existsSync(chrome), timeout: 90000
}, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'notes-dom-check-'));
    try {
        const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
        const [fixture, helper, page, css] = await Promise.all([
            read('../html_raw/1.html'), read('../browser/chatgpt-dom-capture/content.js'),
            read('../public/js/features/notes/notes-page.js'), read('../public/css/notes.css')
        ]);
        const sanitizer = page.slice(page.indexOf('    function sanitizePastedHtml('), page.indexOf('    function readClipboardImage('));
        const run = async (body, script, name) => {
            const path = join(directory, `${name}.html`);
            await writeFile(path, `<!doctype html><meta charset="utf-8">
                <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
                <style>${css}</style><div class="notes-page"><div class="notes-content-input" id="editor">${body}</div></div>
                <pre id="result"></pre><script>${script}</script>`);
            const output = execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run',
                `--user-data-dir=${join(directory, 'profile')}`, '--dump-dom', pathToFileURL(path).href],
            { encoding: 'utf8', timeout: 30000, maxBuffer: 5_000_000, stdio: ['ignore', 'pipe', 'pipe'] });
            const result = output.match(/<pre id="result">([^<]+)<\/pre>/);
            assert.ok(result, 'browser completed the DOM check');
            return JSON.parse(decodeURIComponent(result[1]));
        };
        const measure = `
            const checks = [320, 900].map(width => {
                editor.style.width = width + 'px';
                const row = editor.querySelector('.notes-chat-row');
                const media = editor.querySelector('.notes-chat-media');
                const image = editor.querySelector('.notes-chat-image img');
                const radio = editor.querySelector('.notes-chat-radio');
                const citation = editor.querySelector('.notes-chat-citation');
                return { width, overflow: editor.scrollWidth > editor.clientWidth + 1,
                    citationDisplay: getComputedStyle(citation).display,
                    citationIconWidth: citation.querySelector('img').getBoundingClientRect().width,
                    rowDisplay: getComputedStyle(row).display,
                    mediaWidth: media.getBoundingClientRect().width,
                    imageWidth: image.getBoundingClientRect().width,
                    radio: radio.textContent, panels: editor.querySelectorAll('.notes-chat-panel').length };
            });
            document.getElementById('result').textContent = encodeURIComponent(JSON.stringify({ html: editor.innerHTML, checks }));`;
        const copied = await run(fixture, `${helper}\n${sanitizer}
            const editor = document.getElementById('editor');
            // Model live-page variants missing from the original static fixture.
            editor.querySelectorAll('[data-d-default-strong] [data-d-component="pressable"]').forEach(
                node => node.setAttribute('data-d-component', 'popover-trigger')
            );
            const maps = document.createElement('div');
            maps.innerHTML = '<div data-testid="businesses-map-widget"><div>MAP_RATING_ONLY</div><div>Use two fingers to move the map</div></div>' +
                '<div class="mapboxgl-map"><canvas></canvas><div>Use ctrl + scroll to zoom the map</div></div>' +
                '<div class="maplibregl-map">MAP_OTHER_ENGINE</div>' +
                '<div data-w-component="map">MAP_COMPONENT_ONLY</div>' +
                '<div data-client-defined-widget="map">MAP_WIDGET_ONLY</div>';
            editor.append(maps);
            const sources = document.createElement('div');
            sources.innerHTML = '<div data-d-component="badge"><span data-d-component="favicon"><img src="https://www.google.com/s2/favicons?domain=https://example.com"></span><a href="https://example.com/article?a=1&amp;b=2">Article source</a></div>' +
                '<div data-d-component="badge"><span data-d-component="favicon"><img src="https://www.google.com/s2/favicons?domain=javascript:alert(1)"></span><a href="javascript:alert(1)">Unsafe source</a></div>';
            editor.append(sources);
            const range = document.createRange(); range.selectNodeContents(editor);
            getSelection().removeAllRanges(); getSelection().addRange(range);
            const clipboard = {};
            const event = new Event('copy', { bubbles: true, cancelable: true });
            Object.defineProperty(event, 'clipboardData', { value: { setData: (type, value) => clipboard[type] = value } });
            editor.dispatchEvent(event);
            editor.innerHTML = sanitizePastedHtml(clipboard['text/html']);
            ${measure}`, 'paste');
        const saved = sanitizeNoteHtml(copied.html);
        assert.doesNotMatch(saved, /data-d-component|<button|<svg|<canvas|<iframe|Thêm vào mục Yêu thích/);
        assert.ok(saved.includes('Coffee AH-64'));
        assert.match(saved, /notes-chat-strong[^>]*>1\.\s*<span[^>]*><span[^>]*>Coffee AH-64/);
        assert.match(saved, /Ukiyo Kofi &amp;/);
        assert.doesNotMatch(saved, /MAP_RATING_ONLY|MAP_OTHER_ENGINE|MAP_COMPONENT_ONLY|MAP_WIDGET_ONLY|Use two fingers|Use ctrl \+ scroll/);
        assert.ok(saved.includes('notes-chat-button'));
        assert.match(saved, /class="notes-chat-citation" href="https:\/\/vnexpress.net\/?"/);
        assert.match(saved, /href="https:\/\/example.com\/article\?a=1&amp;b=2"/);
        assert.doesNotMatch(saved, /href="javascript:/);
        const reopened = await run(saved, `const editor = document.getElementById('editor'); ${measure}`, 'reopen');
        assert.deepEqual(reopened.checks, copied.checks);
        for (const check of reopened.checks) {
            assert.equal(check.overflow, false, `${check.width}px overflow`);
            assert.equal(check.rowDisplay, 'flex');
            assert.equal(check.citationDisplay, 'inline-flex');
            assert.equal(check.citationIconWidth, 14);
            assert.ok(check.mediaWidth >= 72 && check.mediaWidth <= 124);
            assert.equal(check.imageWidth, check.mediaWidth);
            assert.equal(check.radio, '\u25cf');
            assert.equal(check.panels, 2);
        }
        assert.equal(sanitizeNoteHtml(reopened.html), saved);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
