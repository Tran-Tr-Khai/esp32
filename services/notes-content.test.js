import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sanitizeNoteHtml } from '../models/notes.model.js';

test('image URLs and descriptions do not accumulate escaping on repeated saves', () => {
    const html = '<img src="https://example.com/image?a=1&amp;b=2" alt="Tea &amp; coffee &#8216;shop&#8217;">';
    assert.equal(sanitizeNoteHtml(html), html);
    assert.equal(sanitizeNoteHtml(sanitizeNoteHtml(html)), html);
    assert.doesNotMatch(sanitizeNoteHtml('<a href="jav&#97;script:alert(1)">bad</a>'), /href/);
});

test('static ChatGPT layout classes survive saving twice without allowing application classes', () => {
    const html = '<div class="notes-chat-root fixed" onclick="alert(1)">' +
        '<div class="notes-chat-row"><div class="notes-chat-column notes-chat-media">' +
        '<div class="notes-chat-image"><img src="https://example.com/photo.png"></div></div>' +
        '<div class="notes-chat-column"><p class="notes-chat-strong">A different place</p>' +
        '<span class="notes-chat-badge">Open</span></div></div>' +
        '<div class="notes-chat-panel"><div class="notes-chat-choice">' +
        '<span class="notes-chat-radio">&#9679;</span>First option</div></div></div>';
    const saved = sanitizeNoteHtml(html);
    for (const name of ['root', 'row', 'column', 'media', 'image', 'strong', 'badge', 'panel', 'choice', 'radio']) {
        assert.ok(saved.includes(`notes-chat-${name}`), name);
    }
    assert.doesNotMatch(saved, /fixed|onclick/);
    assert.ok(saved.includes('A different place'));
    assert.equal(sanitizeNoteHtml(saved), saved);
});

test('existing formatted notes and images remain compatible after removing link import', () => {
    const html =
        '<div style="display:flex;gap:12px" onclick="alert(1)"><h2>Saved note</h2>' +
        '<input type="checkbox" checked disabled><img src="/img/notes-snapshots/123e4567-e89b-12d3-a456-426614174000.png">' +
        '<script>alert(1)</script><iframe src="https://example.com"></iframe></div>';
    const saved = sanitizeNoteHtml(html);
    assert.match(saved, /style="display:flex;gap:12px"/);
    assert.match(saved, /<input type="checkbox" checked="" disabled="">/);
    assert.match(saved, /<img src="\/img\/notes-snapshots\//);
    assert.doesNotMatch(saved, /onclick|script|iframe/);
    assert.equal(sanitizeNoteHtml(saved), saved);
});

test('shared URLs remain ordinary pasted text', async () => {
    const page = await readFile(
        new URL('../public/js/features/notes/notes-page.js', import.meta.url),
        'utf8'
    );
    const route = await readFile(
        new URL('../routes/notes/index.route.js', import.meta.url),
        'utf8'
    );
    assert.doesNotMatch(page + route, /api\/import|api\/pdfs|printPastedLink|printSharedNote/);
    assert.match(page, /sanitizePastedHtml\(html\)/);
    assert.match(page, /hasUsablePastedHtml\(sanitizedHtml\)/);
    assert.match(page, /insertPlainText\(text\)/);
    const link = 'https://chatgpt.com/s/t_6ad9a1af3c80819199558f9a8ffe3ab7';
    assert.equal(sanitizeNoteHtml(link), link);
    assert.equal(
        sanitizeNoteHtml(`<a href="${link}">Open ChatGPT source</a>`),
        `<a href="${link}" target="_blank" rel="noreferrer">Open ChatGPT source</a>`
    );
});

test('rich paste uses native undoable editor insertion', async () => {
    const page = await readFile(
        new URL('../public/js/features/notes/notes-page.js', import.meta.url),
        'utf8'
    );
    assert.match(page, /execCommand\('insertHTML'/);
    assert.match(page, /execCommand\('insertText'/);
});

test('ChatGPT DOM snapshots keep safe structure and discard behavior', async () => {
    const snapshot = await readFile(new URL('../html_raw/1.html', import.meta.url), 'utf8');
    const sanitized = sanitizeNoteHtml(snapshot);

    assert.match(sanitized, /<h2>/i);
    assert.match(sanitized, /style="[^"]+"/i);
    assert.match(sanitized, /<img src="https:\/\/images\.openai\.com\//i);
    assert.match(sanitized, /Thêm vào mục Yêu thích/);
    assert.doesNotMatch(sanitized, /<\/?(?:button|svg|iframe|canvas|script)\b/i);
    assert.doesNotMatch(sanitized, /\son[a-z]+\s*=/i);
});

test('DOM capture helper copies the rendered selection instead of crawling URLs', async () => {
    const helper = await readFile(
        new URL('../browser/chatgpt-dom-capture/content.js', import.meta.url),
        'utf8'
    );
    assert.match(helper, /addEventListener\(\s*['"]copy['"]/);
    assert.match(helper, /range\.cloneContents\(\)/);
    assert.match(helper, /setData\(['"]text\/html['"]/);
    assert.doesNotMatch(helper, /fetch\(|chrome\.tabs|printToPDF/);
});

test('ChatGPT paragraph blocks keep spacing after a table', async () => {
    const [fixture, css] = await Promise.all([
        readFile(new URL('../html_raw/2.html', import.meta.url), 'utf8'),
        readFile(new URL('../public/css/notes.css', import.meta.url), 'utf8')
    ]);
    assert.match(fixture, /<\/table>[\s\S]*<p[^>]+data-d-component="text"/);
    assert.match(css, /\.notes-content-input \.notes-chat-root > \* \+ p\s*\{\s*margin-top:\s*18px;/);
});
