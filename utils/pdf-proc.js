/**
 * pdf-proc.js — Server-side PDF page manipulation utilities
 * Uses pdf-lib to insert/delete pages without any external process.
 */

import { PDFDocument } from 'pdf-lib';

/**
 * Returns the number of pages in a PDF buffer.
 * @param {Buffer|Uint8Array} pdfBuffer
 * @returns {Promise<number>}
 */
export async function getPdfPageCount(pdfBuffer) {
    const doc = await PDFDocument.load(pdfBuffer);
    return doc.getPageCount();
}

/**
 * Insert all pages from insertBuffer into baseBuffer after a given page position.
 *
 * @param {Buffer|Uint8Array} baseBuffer      - The original PDF
 * @param {Buffer|Uint8Array} insertBuffer    - The PDF whose pages will be inserted
 * @param {number}            insertAfterPage - 0 = prepend; N = insert after page N (1-based)
 * @returns {Promise<Buffer>} The modified PDF as a Buffer
 */
export async function insertPdfPages(baseBuffer, insertBuffer, insertAfterPage) {
    const baseDoc   = await PDFDocument.load(baseBuffer);
    const insertDoc = await PDFDocument.load(insertBuffer);

    const totalBase   = baseDoc.getPageCount();
    const totalInsert = insertDoc.getPageCount();

    if (totalInsert === 0) throw new Error('The uploaded PDF has no pages.');

    // Clamp insertion position: 0 ≤ position ≤ totalBase
    const position = Math.max(0, Math.min(insertAfterPage, totalBase));

    const pageIndices = Array.from({ length: totalInsert }, (_, i) => i);
    const copiedPages = await baseDoc.copyPages(insertDoc, pageIndices);

    copiedPages.forEach((page, i) => baseDoc.insertPage(position + i, page));

    const bytes = await baseDoc.save();
    return Buffer.from(bytes);
}

/**
 * Delete specific pages from a PDF buffer.
 *
 * @param {Buffer|Uint8Array} pdfBuffer   - The original PDF
 * @param {number[]}          pageNumbers - 1-based page numbers to delete
 * @returns {Promise<Buffer>} The modified PDF as a Buffer
 */
export async function deletePdfPages(pdfBuffer, pageNumbers) {
    const doc   = await PDFDocument.load(pdfBuffer);
    const total = doc.getPageCount();

    // Deduplicate, convert to 0-based, validate, then sort descending
    // so removing a later page doesn't shift earlier indices.
    const indices = [...new Set(pageNumbers)]
        .map(n => n - 1)
        .filter(i => i >= 0 && i < total)
        .sort((a, b) => b - a);

    if (indices.length === 0)
        throw new Error('No valid page numbers provided. Pages are 1-based.');
    if (indices.length >= total)
        throw new Error('Cannot delete all pages from a PDF. At least one page must remain.');

    for (const idx of indices) {
        doc.removePage(idx);
    }

    const bytes = await doc.save();
    return Buffer.from(bytes);
}
