import { getConnection, sql } from '../db.js';

// ─── Schema auto-sync ─────────────────────────────────────────────────────────

export async function syncDocsSchema() {
    const pool = await getConnection();

    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_teams')
        BEGIN
            CREATE TABLE doc_teams (
                id         INT IDENTITY(1,1) PRIMARY KEY,
                name       NVARCHAR(100) NOT NULL,
                icon       NVARCHAR(50)  NOT NULL DEFAULT 'folder',
                created_at DATETIME      NOT NULL DEFAULT GETDATE()
            );
        END
    `);

    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_folders')
        BEGIN
            CREATE TABLE doc_folders (
                id               INT IDENTITY(1,1) PRIMARY KEY,
                name             NVARCHAR(200) NOT NULL,
                team_id          INT           NOT NULL,
                parent_folder_id INT           NULL,
                created_at       DATETIME      NOT NULL DEFAULT GETDATE(),
                CONSTRAINT fk_doc_folders_team   FOREIGN KEY (team_id)   REFERENCES doc_teams(id),
                CONSTRAINT fk_doc_folders_parent FOREIGN KEY (parent_folder_id) REFERENCES doc_folders(id)
            );
            CREATE INDEX ix_doc_folders_team   ON doc_folders (team_id);
            CREATE INDEX ix_doc_folders_parent ON doc_folders (parent_folder_id);
        END
    `);

    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_chapters')
        BEGIN
            CREATE TABLE doc_chapters (
                id          INT IDENTITY(1,1) PRIMARY KEY,
                title       NVARCHAR(300) NOT NULL,
                description NVARCHAR(MAX) NULL,
                folder_id   INT           NOT NULL,
                created_at  DATETIME      NOT NULL DEFAULT GETDATE(),
                updated_at  DATETIME      NOT NULL DEFAULT GETDATE(),
                CONSTRAINT fk_doc_chapters_folder FOREIGN KEY (folder_id) REFERENCES doc_folders(id)
            );
            CREATE INDEX ix_doc_chapters_folder ON doc_chapters (folder_id);
        END
    `);

    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'doc_attachments')
        BEGIN
            CREATE TABLE doc_attachments (
                id          INT IDENTITY(1,1) PRIMARY KEY,
                chapter_id  INT           NOT NULL,
                file_type   NVARCHAR(10)  NOT NULL,
                file_name   NVARCHAR(300) NOT NULL,
                file_url    NVARCHAR(500) NOT NULL,
                file_size   INT           NOT NULL DEFAULT 0,
                created_at  DATETIME      NOT NULL DEFAULT GETDATE(),
                CONSTRAINT chk_doc_attachments_type CHECK (file_type IN ('image','pdf')),
                CONSTRAINT fk_doc_attachments_chapter FOREIGN KEY (chapter_id) REFERENCES doc_chapters(id)
            );
            CREATE INDEX ix_doc_attachments_chapter ON doc_attachments (chapter_id);
        END
    `);

    // Add title column to doc_attachments if it doesn't exist (migration)
    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.columns
                       WHERE object_id = OBJECT_ID('doc_attachments') AND name = 'title')
            ALTER TABLE doc_attachments ADD title NVARCHAR(300) NULL;
    `);

    // Add sort_order column to doc_attachments if it doesn't exist (migration)
    await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM sys.columns
                       WHERE object_id = OBJECT_ID('doc_attachments') AND name = 'sort_order')
            ALTER TABLE doc_attachments ADD sort_order INT NOT NULL DEFAULT 0;
    `);

    // Seed default teams if table is empty
    const countRes = await pool.request().query(`SELECT COUNT(*) AS cnt FROM doc_teams`);
    if (countRes.recordset[0].cnt === 0) {
        await pool.request().query(`
            INSERT INTO doc_teams (name, icon) VALUES
                (N'Automation', 'cpu'),
                (N'Electrical', 'zap'),
                (N'Water',      'droplet'),
                (N'Mechanical', 'tool')
        `);
    }

    console.log('[docs] Schema ready.');
}

// ─── Teams ────────────────────────────────────────────────────────────────────

export async function getTeams() {
    const pool = await getConnection();
    const r = await pool.request().query(
        `SELECT id, name, ISNULL(NULLIF(LTRIM(RTRIM(icon)), ''), 'folder') AS icon FROM doc_teams ORDER BY name`
    );
    return r.recordset;
}

export async function getTeam(id) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('id', sql.Int, id)
        .query(`SELECT id, name, ISNULL(NULLIF(LTRIM(RTRIM(icon)), ''), 'folder') AS icon FROM doc_teams WHERE id = @id`);
    return r.recordset[0] || null;
}

// ─── Folders ──────────────────────────────────────────────────────────────────

export async function getFoldersByTeam(teamId) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('teamId', sql.Int, teamId)
        .query(`
            SELECT id, name, parent_folder_id, team_id
            FROM doc_folders
            WHERE team_id = @teamId
            ORDER BY name
        `);
    return r.recordset;
}

export async function getFolder(id) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            SELECT f.id, f.name, f.parent_folder_id, f.team_id,
                   t.name AS team_name,
                   ISNULL(NULLIF(LTRIM(RTRIM(t.icon)), ''), 'folder') AS team_icon
            FROM doc_folders f
            INNER JOIN doc_teams t ON t.id = f.team_id
            WHERE f.id = @id
        `);
    return r.recordset[0] || null;
}

export async function getFolderContents(folderId) {
    const pool = await getConnection();
    const [fR, cR, aR] = await Promise.all([
        pool.request()
            .input('id', sql.Int, folderId)
            .query(`
                SELECT id, name
                FROM doc_folders
                WHERE parent_folder_id = @id
                ORDER BY name
            `),
        pool.request()
            .input('id', sql.Int, folderId)
            .query(`
                SELECT c.id, c.title, c.created_at, c.updated_at,
                    (SELECT COUNT(*) FROM doc_attachments a WHERE a.chapter_id = c.id) AS attachment_count
                FROM doc_chapters c
                WHERE c.folder_id = @id
                ORDER BY c.title
            `),
        pool.request()
            .input('id', sql.Int, folderId)
            .query(`
                SELECT a.id, a.chapter_id,
                       ISNULL(NULLIF(a.title, ''), a.file_name) AS label,
                       a.file_type,
                       a.file_name,
                       a.title
                FROM doc_attachments a
                INNER JOIN doc_chapters c ON c.id = a.chapter_id
                WHERE c.folder_id = @id
                ORDER BY a.chapter_id, a.sort_order, a.created_at
            `)
    ]);

    const attsByChapter = {};
    for (const a of aR.recordset) {
        if (!attsByChapter[a.chapter_id]) attsByChapter[a.chapter_id] = [];
        attsByChapter[a.chapter_id].push({
            id: a.id,
            label: a.label,
            file_type: a.file_type,
            file_name: a.file_name,
            title: a.title
        });
    }

    const chapters = cR.recordset.map(c => ({ ...c, docs: attsByChapter[c.id] || [] }));
    return { folders: fR.recordset, chapters };
}

export async function createFolder(name, teamId, parentFolderId) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('name', sql.NVarChar(200), name)
        .input('teamId', sql.Int, teamId)
        .input('parentFolderId', sql.Int, parentFolderId ?? null)
        .query(`
            INSERT INTO doc_folders (name, team_id, parent_folder_id)
            OUTPUT INSERTED.id, INSERTED.name, INSERTED.parent_folder_id, INSERTED.team_id
            VALUES (@name, @teamId, @parentFolderId)
        `);
    return r.recordset[0];
}

export async function renameFolder(id, name) {
    const pool = await getConnection();
    await pool.request()
        .input('id', sql.Int, id)
        .input('name', sql.NVarChar(200), name)
        .query(`UPDATE doc_folders SET name = @name WHERE id = @id`);
}

export async function deleteFolder(id) {
    const pool = await getConnection();

    // Collect all folder IDs in the subtree (ordered deepest-first so FK constraints pass)
    // This query runs outside the transaction so we can build idList for use inside it.
    const treeResult = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            ;WITH FolderTree AS (
                SELECT id, 0 AS depth
                FROM doc_folders WHERE id = @id
                UNION ALL
                SELECT f.id, ft.depth + 1
                FROM doc_folders f
                INNER JOIN FolderTree ft ON f.parent_folder_id = ft.id
            )
            SELECT id FROM FolderTree ORDER BY depth DESC
            OPTION (MAXRECURSION 50)
        `);

    const folderIds = treeResult.recordset.map(r => r.id);
    if (folderIds.length === 0) return [];

    // All IDs come from SQL as integers — safe to embed in the IN clause
    const idList = folderIds.join(',');

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        // 1. Collect file URLs before deleting
        const urlsRes = await new sql.Request(transaction).query(`
            SELECT a.file_url FROM doc_attachments a
            INNER JOIN doc_chapters c ON a.chapter_id = c.id
            WHERE c.folder_id IN (${idList})
        `);
        const fileUrls = urlsRes.recordset.map(r => r.file_url);

        // 2. Delete attachments, chapters, then folders (deepest first)
        await new sql.Request(transaction).query(`
            DELETE a FROM doc_attachments a
            INNER JOIN doc_chapters c ON a.chapter_id = c.id
            WHERE c.folder_id IN (${idList})
        `);
        await new sql.Request(transaction).query(
            `DELETE FROM doc_chapters WHERE folder_id IN (${idList})`
        );
        for (const fid of folderIds) {
            await new sql.Request(transaction)
                .input('fid', sql.Int, fid)
                .query(`DELETE FROM doc_folders WHERE id = @fid`);
        }

        await transaction.commit();
        return fileUrls;
    } catch (err) {
        await transaction.rollback();
        throw err;
    }
}

// ─── Chapters ─────────────────────────────────────────────────────────────────

export async function getChapter(id) {
    const pool = await getConnection();
    const [chR, attR] = await Promise.all([
        pool.request()
            .input('id', sql.Int, id)
            .query(`
                SELECT c.id, c.title, c.description, c.folder_id, c.created_at, c.updated_at,
                       f.name AS folder_name, f.parent_folder_id, f.team_id,
                       t.name AS team_name,
                       ISNULL(NULLIF(LTRIM(RTRIM(t.icon)), ''), 'folder') AS team_icon
                FROM doc_chapters c
                INNER JOIN doc_folders f ON f.id = c.folder_id
                INNER JOIN doc_teams t   ON t.id = f.team_id
                WHERE c.id = @id
            `),
        pool.request()
            .input('id', sql.Int, id)
            .query(`
                SELECT id, file_type, file_name, file_url, file_size, title, sort_order, created_at
                FROM doc_attachments
                WHERE chapter_id = @id
                ORDER BY sort_order, created_at
            `)
    ]);

    const chapter = chR.recordset[0];
    if (!chapter) return null;

    chapter.attachments = attR.recordset;
    chapter.images = attR.recordset.filter(a => a.file_type === 'image');
    chapter.pdfs   = attR.recordset.filter(a => a.file_type === 'pdf');
    return chapter;
}

export async function createChapter(title, description, folderId) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('title',       sql.NVarChar(300),     title)
        .input('description', sql.NVarChar(sql.MAX),  description ?? '')
        .input('folderId',    sql.Int,               folderId)
        .query(`
            INSERT INTO doc_chapters (title, description, folder_id)
            OUTPUT INSERTED.id, INSERTED.title, INSERTED.folder_id
            VALUES (@title, @description, @folderId)
        `);
    return r.recordset[0];
}

export async function updateChapter(id, title, description) {
    const pool = await getConnection();
    await pool.request()
        .input('id',          sql.Int,              id)
        .input('title',       sql.NVarChar(300),    title)
        .input('description', sql.NVarChar(sql.MAX), description ?? '')
        .query(`
            UPDATE doc_chapters
            SET title = @title, description = @description, updated_at = GETDATE()
            WHERE id = @id
        `);
}

export async function deleteChapter(id) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
        // 1. Collect file URLs before deleting
        const urlsRes = await new sql.Request(transaction)
            .input('id', sql.Int, id)
            .query(`SELECT file_url FROM doc_attachments WHERE chapter_id = @id`);
        const fileUrls = urlsRes.recordset.map(r => r.file_url);

        // 2. Delete attachments then chapter
        await new sql.Request(transaction)
            .input('id', sql.Int, id)
            .query(`DELETE FROM doc_attachments WHERE chapter_id = @id`);
        await new sql.Request(transaction)
            .input('id', sql.Int, id)
            .query(`DELETE FROM doc_chapters WHERE id = @id`);

        await transaction.commit();
        return fileUrls;
    } catch (err) {
        await transaction.rollback();
        throw err;
    }
}

// ─── Attachments ──────────────────────────────────────────────────────────────

export async function addAttachment(chapterId, fileType, fileName, fileUrl, fileSize, title) {
    const pool = await getConnection();

    // Auto-assign sort_order as max + 1 for this chapter
    const maxRes = await pool.request()
        .input('chapterId', sql.Int, chapterId)
        .query(`SELECT ISNULL(MAX(sort_order), -1) + 1 AS next_order FROM doc_attachments WHERE chapter_id = @chapterId`);
    const sortOrder = maxRes.recordset[0].next_order;

    const r = await pool.request()
        .input('chapterId',  sql.Int,           chapterId)
        .input('fileType',   sql.NVarChar(10),  fileType)
        .input('fileName',   sql.NVarChar(300), fileName)
        .input('fileUrl',    sql.NVarChar(500), fileUrl)
        .input('fileSize',   sql.Int,           fileSize ?? 0)
        .input('title',      sql.NVarChar(300), title || null)
        .input('sortOrder',  sql.Int,           sortOrder)
        .query(`
            INSERT INTO doc_attachments (chapter_id, file_type, file_name, file_url, file_size, title, sort_order)
            OUTPUT INSERTED.id, INSERTED.file_type, INSERTED.file_name,
                   INSERTED.file_url, INSERTED.file_size, INSERTED.title, INSERTED.sort_order
            VALUES (@chapterId, @fileType, @fileName, @fileUrl, @fileSize, @title, @sortOrder)
        `);
    return r.recordset[0];
}

export async function reorderAttachments(items) {
    // items: [{ id: number, sort_order: number }, ...]
    if (!items || !items.length) return;
    const pool = await getConnection();
    await Promise.all(items.map(({ id, sort_order }) =>
        pool.request()
            .input('id',        sql.Int, id)
            .input('sortOrder', sql.Int, sort_order)
            .query(`UPDATE doc_attachments SET sort_order = @sortOrder WHERE id = @id`)
    ));
}

export async function getAttachment(id) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            SELECT id, chapter_id, file_type, file_name, file_url, title
            FROM doc_attachments WHERE id = @id
        `);
    return r.recordset[0] || null;
}

export async function updateAttachmentTitle(id, title) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('id', sql.Int, id)
        .input('title', sql.NVarChar(300), title)
        .query(`
            UPDATE doc_attachments
            SET title = @title
            OUTPUT INSERTED.id, INSERTED.chapter_id, INSERTED.file_type,
                   INSERTED.file_name, INSERTED.file_url, INSERTED.title
            WHERE id = @id
        `);
    return r.recordset[0] || null;
}

export async function updateAttachmentFile(id, fileUrl, fileSize) {
    const pool = await getConnection();
    await pool.request()
        .input('id',       sql.Int,          id)
        .input('fileUrl',  sql.NVarChar(500), fileUrl)
        .input('fileSize', sql.Int,           fileSize)
        .query(`UPDATE doc_attachments SET file_url = @fileUrl, file_size = @fileSize WHERE id = @id`);
}

export async function deleteAttachment(id) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('id', sql.Int, id)
        .query(`SELECT file_url FROM doc_attachments WHERE id = @id`);
    const fileUrl = r.recordset[0]?.file_url || null;
    await pool.request()
        .input('id', sql.Int, id)
        .query(`DELETE FROM doc_attachments WHERE id = @id`);
    return fileUrl;
}

// ─── Search ───────────────────────────────────────────────────────────────────

export async function search(query) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('q', sql.NVarChar(300), `%${query}%`)
        .query(`
            SELECT 'chapter' AS type, c.id, c.title AS name,
                   c.folder_id, f.name AS folder_name,
                   f.team_id, t.name AS team_name
            FROM doc_chapters c
            INNER JOIN doc_folders f ON f.id = c.folder_id
            INNER JOIN doc_teams   t ON t.id = f.team_id
            WHERE c.title LIKE @q OR c.description LIKE @q

            UNION ALL

            SELECT 'attachment' AS type, a.id, ISNULL(a.title, a.file_name) AS name,
                   a.chapter_id AS folder_id, c.title AS folder_name,
                   f.team_id, t.name AS team_name
            FROM doc_attachments a
            INNER JOIN doc_chapters c ON c.id = a.chapter_id
            INNER JOIN doc_folders f  ON f.id = c.folder_id
            INNER JOIN doc_teams t    ON t.id = f.team_id
            WHERE a.title IS NOT NULL AND a.title != '' AND a.title LIKE @q

            UNION ALL

            SELECT 'folder' AS type, f.id, f.name AS name,
                   ISNULL(f.parent_folder_id, 0) AS folder_id,
                   ISNULL(p.name, '') AS folder_name,
                   f.team_id, t.name AS team_name
            FROM doc_folders f
            INNER JOIN doc_teams   t ON t.id = f.team_id
            LEFT  JOIN doc_folders p ON p.id = f.parent_folder_id
            WHERE f.name LIKE @q

            ORDER BY type, name
        `);
    return r.recordset;
}

// ─── Breadcrumbs ──────────────────────────────────────────────────────────────

export async function getBreadcrumbs(folderId) {
    const pool = await getConnection();
    const r = await pool.request()
        .input('folderId', sql.Int, folderId)
        .query(`
            ;WITH BreadcrumbCTE AS (
                SELECT id, name, parent_folder_id, team_id, 0 AS depth
                FROM doc_folders WHERE id = @folderId
                UNION ALL
                SELECT f.id, f.name, f.parent_folder_id, f.team_id, b.depth + 1
                FROM doc_folders f
                INNER JOIN BreadcrumbCTE b ON f.id = b.parent_folder_id
            )
            SELECT b.id, b.name, b.depth, b.team_id, t.name AS team_name
            FROM BreadcrumbCTE b
            INNER JOIN doc_teams t ON t.id = b.team_id
            ORDER BY b.depth DESC
            OPTION (MAXRECURSION 50)
        `);
    return r.recordset;
}
