import { getConnection, sql } from '../db.js';

export const NOTE_TITLE_MAX_LENGTH = 200;
export const NOTE_CONTENT_MAX_LENGTH = 1_000_000;
export const NOTE_SEARCH_MAX_LENGTH = 200;
const NOTE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const NOTE_ALLOWED_TAGS = new Set([
    'a',
    'b',
    'blockquote',
    'br',
    'code',
    'del',
    'div',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'input',
    'li',
    'ol',
    'p',
    'pre',
    's',
    'span',
    'strong',
    'table',
    'tbody',
    'td',
    'th',
    'thead',
    'tr',
    'u',
    'ul'
]);
const NOTE_VOID_TAGS = new Set(['br', 'hr', 'img', 'input']);
const NOTE_STYLE_PROPERTIES = new Set([
    'align-items',
    'background-color',
    'border',
    'border-bottom',
    'border-left',
    'border-radius',
    'border-right',
    'border-top',
    'color',
    'display',
    'flex-direction',
    'flex-flow',
    'flex-wrap',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'gap',
    'justify-content',
    'line-height',
    'list-style-type',
    'margin-bottom',
    'margin-top',
    'overflow-wrap',
    'padding',
    'padding-bottom',
    'padding-left',
    'padding-right',
    'padding-top',
    'text-align',
    'text-decoration',
    'vertical-align',
    'white-space'
]);

function escapeHtmlAttribute(value) {
    return value
        .replace(/&(?!(?:#\d+|#x[\da-f]+|[a-z][a-z0-9]+);)/gi, '&amp;')
        .replaceAll('"', '&quot;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}

function isSafeNoteLink(value) {
    return /^(https?:\/\/|mailto:|\/|#)/i.test(value);
}

function isSafeNoteImageSource(value) {
    return /^(https?:\/\/|\/img\/notes-snapshots\/[a-f0-9-]+\.png$|data:image\/(?:png|jpe?g|gif|webp);base64,)/i.test(
        value
    );
}

function sanitizeNoteStyle(value) {
    return String(value || '')
        .split(';')
        .flatMap((declaration) => {
            const colon = declaration.indexOf(':');
            const property = declaration.slice(0, colon).trim().toLowerCase();
            const cssValue = declaration.slice(colon + 1).trim();
            if (
                !NOTE_STYLE_PROPERTIES.has(property) ||
                !cssValue ||
                cssValue.length > 500 ||
                !/^[a-z0-9\s#.,()%+\-]+$/i.test(cssValue) ||
                /url|expression|var\(|attr\(|image|paint/i.test(cssValue)
            ) {
                return [];
            }
            return [`${property}:${cssValue}`];
        })
        .join(';');
}

function isValidNoteDate(value) {
    if (!NOTE_DATE_PATTERN.test(value)) return false;

    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return false;
    return date.toISOString().slice(0, 10) === value;
}

function noteTitle(date) {
    return `Note ${date}`;
}

export function sanitizeNoteHtml(input) {
    let html = typeof input === 'string' ? input : '';
    html = html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(
            /<\s*(script|style|iframe|object|embed|svg|math|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
            ''
        )
        .replace(/<\s*(script|style|iframe|object|embed|svg|math|form)\b[^>]*\/?>/gi, '');

    return html.replace(
        /<\s*(\/?)\s*([a-z][\w-]*)([^>]*)>/gi,
        (_match, closing, tag, attributes) => {
            const name = tag.toLowerCase();
            if (!NOTE_ALLOWED_TAGS.has(name)) return '';
            if (name === 'input') {
                if (closing) return '';
                const typeMatch = attributes.match(
                    /\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
                );
                const type = (typeMatch?.[1] || typeMatch?.[2] || typeMatch?.[3] || '').toLowerCase();
                if (type !== 'checkbox') return '';
                const checked = /(^|\s)checked(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i.test(
                    attributes
                );
                const disabled = /(^|\s)disabled(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/i.test(attributes);
                return `<input type="checkbox"${checked ? ' checked=""' : ''}${disabled ? ' disabled=""' : ''}>`;
            }
            if (closing) return `</${name}>`;
            const classMatch = attributes.match(/(?:^|\s)class\s*=\s*(['"])(.*?)\1/i);
            const classes = (classMatch?.[2] || '').split(/\s+/).filter((value) =>
                /^notes-chat-(root|row|column|panel|image|media|strong|muted|badge|divider|radio|choice|button|inline|text|title|time|citation)$/.test(value)
            ).join(' ');
            const classAttribute = classes ? ` class="${classes}"` : '';
            if (name === 'img') {
                const srcMatch = attributes.match(/\bsrc\s*=\s*(['"])(.*?)\1/i);
                const src = srcMatch?.[2]?.trim() || '';
                if (!isSafeNoteImageSource(src)) return '';
                const altMatch = attributes.match(/\balt\s*=\s*(['"])(.*?)\1/i);
                const alt = altMatch?.[2]?.trim() || '';
                const styleMatch = attributes.match(/(?:^|\s)style\s*=\s*(['"])(.*?)\1/i);
                const style = sanitizeNoteStyle(styleMatch?.[2]);
                return `<img${classAttribute} src="${escapeHtmlAttribute(src)}"${
                    alt ? ` alt="${escapeHtmlAttribute(alt)}"` : ''
                }${style ? ` style="${escapeHtmlAttribute(style)}"` : ''}>`;
            }
            if (NOTE_VOID_TAGS.has(name)) return `<${name}>`;
            if (name !== 'a') {
                const styleMatch = attributes.match(/(?:^|\s)style\s*=\s*(['"])(.*?)\1/i);
                const style = sanitizeNoteStyle(styleMatch?.[2]);
                const tableAttributes = ['colspan', 'rowspan']
                    .map((attribute) => {
                        const match = attributes.match(
                            new RegExp(`\\b${attribute}\\s*=\\s*(["'])([1-9]\\d*)\\1`, 'i')
                        );
                        return match ? `${attribute}="${match[2]}"` : '';
                    })
                    .filter(Boolean);
                const listStartMatch =
                    name === 'ol' && attributes.match(/\bstart\s*=\s*(["'])([1-9]\d*)\1/i);
                const safeAttributes = [
                    classes ? `class="${classes}"` : '',
                    ...tableAttributes,
                    listStartMatch ? `start="${listStartMatch[2]}"` : ''
                ].filter(Boolean);
                if (style) safeAttributes.push(`style="${escapeHtmlAttribute(style)}"`);
                return `<${name}${safeAttributes.length ? ` ${safeAttributes.join(' ')}` : ''}>`;
            }

            const hrefMatch = attributes.match(/\bhref\s*=\s*(['"])(.*?)\1/i);
            const href = hrefMatch?.[2]?.trim() || '';
            if (!href || !isSafeNoteLink(href)) return `<a${classAttribute}>`;
            const styleMatch = attributes.match(/(?:^|\s)style\s*=\s*(['"])(.*?)\1/i);
            const style = sanitizeNoteStyle(styleMatch?.[2]);
            return `<a${classAttribute} href="${escapeHtmlAttribute(href)}" target="_blank" rel="noreferrer"${
                style ? ` style="${escapeHtmlAttribute(style)}"` : ''
            }>`;
        }
    );
}

function mapNote(row, date = '') {
    return {
        id: row.id,
        title: row.title,
        date: date || row.note_date || '',
        content: row.content == null ? '' : sanitizeNoteHtml(row.content),
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

export function normalizeNoteInput(input = {}) {
    const date = typeof input.date === 'string' ? input.date.trim() : '';

    return {
        date,
        title: noteTitle(date),
        content: sanitizeNoteHtml(input.content)
    };
}

export function validateNoteInput(input) {
    const value = normalizeNoteInput(input);

    if (!isValidNoteDate(value.date)) return { valid: false, error: 'A valid note date is required.' };
    const textContent = value.content
        .replace(/<br\s*\/?>(\s*)/gi, '$1')
        .replace(/<[^>]*>/g, '')
        .trim();
    if (!textContent && !/<img\b[^>]*\bsrc\s*=/i.test(value.content)) {
        return { valid: false, error: 'Content is required.' };
    }
    if (value.content.length > NOTE_CONTENT_MAX_LENGTH) {
        return {
            valid: false,
            error: `Content must be ${NOTE_CONTENT_MAX_LENGTH} characters or fewer.`
        };
    }

    return { valid: true, value };
}

export function normalizeNoteSearch({ query = '', date = '' } = {}) {
    const normalizedQuery = typeof query === 'string' ? query.trim() : '';
    const normalizedDate = typeof date === 'string' ? date.trim() : '';

    return {
        query: normalizedQuery.slice(0, NOTE_SEARCH_MAX_LENGTH),
        date: isValidNoteDate(normalizedDate) ? normalizedDate : ''
    };
}

export async function syncNotesSchema() {
    const pool = await getConnection();

    await pool.request().query(`
        IF OBJECT_ID(N'dbo.notes', N'U') IS NULL
        BEGIN
            CREATE TABLE dbo.notes (
                id         INT IDENTITY(1,1) PRIMARY KEY,
                title      NVARCHAR(${NOTE_TITLE_MAX_LENGTH}) NOT NULL,
                content    NVARCHAR(MAX) NOT NULL,
                created_at DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
                updated_at DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME()
            );

            CREATE INDEX ix_notes_updated_at ON dbo.notes (updated_at DESC, id DESC);
        END
    `);

    console.log('[notes] Schema ready.');
}

export async function listNotes(filters = {}) {
    const { query, date } = normalizeNoteSearch(filters);
    const pool = await getConnection();
    const request = pool.request();
    const conditions = [];

    if (query) {
        request.input('query', sql.NVarChar(NOTE_SEARCH_MAX_LENGTH), `%${query}%`);
        conditions.push('(title LIKE @query OR content LIKE @query)');
    }

    if (date) {
        request.input('noteDate', sql.NVarChar(10), date);
        conditions.push(`
            created_at >= TRY_CONVERT(datetime2(0), @noteDate, 23)
            AND created_at < DATEADD(day, 1, TRY_CONVERT(datetime2(0), @noteDate, 23))
        `);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await request.query(`
        SELECT TOP (500)
            id, title, LEFT(content, 1000) AS content, created_at, updated_at, CONVERT(char(10), created_at, 23) AS note_date
        FROM dbo.notes
        ${whereClause}
        ORDER BY updated_at DESC, id DESC
    `);

    return result.recordset.map((row) => mapNote(row));
}

export async function getNoteById(id) {
    const pool = await getConnection();
    const result = await pool.request().input('id', sql.Int, id).query(`
            SELECT id, title, content, created_at, updated_at, CONVERT(char(10), created_at, 23) AS note_date
            FROM dbo.notes
            WHERE id = @id
        `);

    return result.recordset[0] ? mapNote(result.recordset[0]) : null;
}

export async function createNote({ date, content }) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('title', sql.NVarChar(NOTE_TITLE_MAX_LENGTH), noteTitle(date))
        .input('noteDate', sql.NVarChar(10), date)
        .input('content', sql.NVarChar(sql.MAX), content).query(`
            INSERT INTO dbo.notes (title, content, created_at)
            OUTPUT INSERTED.id, INSERTED.title, INSERTED.content,
                   INSERTED.created_at, INSERTED.updated_at
            VALUES (@title, @content, TRY_CONVERT(datetime2(0), @noteDate, 23))
        `);

    return mapNote(result.recordset[0], date);
}

export async function updateNote(id, { date, content }) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .input('title', sql.NVarChar(NOTE_TITLE_MAX_LENGTH), noteTitle(date))
        .input('content', sql.NVarChar(sql.MAX), content).query(`
            UPDATE dbo.notes
            SET title = @title,
                content = @content,
                updated_at = SYSUTCDATETIME()
            OUTPUT INSERTED.id, INSERTED.title, INSERTED.content,
                   INSERTED.created_at, INSERTED.updated_at
            WHERE id = @id
        `);

    return result.recordset[0] ? mapNote(result.recordset[0], date) : null;
}

export async function deleteNote(id) {
    const pool = await getConnection();
    const result = await pool
        .request()
        .input('id', sql.Int, id)
        .query('DELETE FROM dbo.notes WHERE id = @id');

    return result.rowsAffected[0] > 0;
}
