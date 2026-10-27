import { query, withTransaction } from '../utils/postgres.js';

export async function getTeams() {
    return (await query("SELECT id,name,COALESCE(NULLIF(TRIM(icon),''),'folder') AS icon FROM docs.teams ORDER BY name")).rows;
}
export async function getTeam(id) {
    return (await query("SELECT id,name,COALESCE(NULLIF(TRIM(icon),''),'folder') AS icon FROM docs.teams WHERE id=$1", [id])).rows[0] || null;
}
export async function getFoldersByTeam(id) {
    return (await query('SELECT id,name,parent_folder_id,team_id FROM docs.folders WHERE team_id=$1 ORDER BY name', [id])).rows;
}
export async function getFolder(id) {
    return (await query(`SELECT f.id,f.name,f.parent_folder_id,f.team_id,t.name AS team_name,
        COALESCE(NULLIF(TRIM(t.icon),''),'folder') AS team_icon
        FROM docs.folders f JOIN docs.teams t ON t.id=f.team_id WHERE f.id=$1`, [id])).rows[0] || null;
}
export async function getFolderContents(id) {
    const [folders, chapters, attachments] = await Promise.all([
        query('SELECT id,name FROM docs.folders WHERE parent_folder_id=$1 ORDER BY name', [id]),
        query(`SELECT c.id,c.title,c.created_at,c.updated_at,
            (SELECT count(*)::int FROM docs.attachments a WHERE a.chapter_id=c.id) AS attachment_count
            FROM docs.chapters c WHERE c.folder_id=$1 ORDER BY c.title`, [id]),
        query(`SELECT a.id,a.chapter_id,COALESCE(NULLIF(a.title,''),a.file_name) AS label,a.file_type,a.file_name,a.title
            FROM docs.attachments a JOIN docs.chapters c ON c.id=a.chapter_id WHERE c.folder_id=$1
            ORDER BY a.chapter_id,a.sort_order,a.created_at,a.id`, [id])
    ]);
    return { folders: folders.rows, chapters: chapters.rows.map(c => ({
        ...c, docs: attachments.rows.filter(a => a.chapter_id === c.id)
    })) };
}
export async function createFolder(name, teamId, parentFolderId) {
    return (await query('INSERT INTO docs.folders (name,team_id,parent_folder_id) VALUES ($1,$2,$3) RETURNING id,name,parent_folder_id,team_id', [name,teamId,parentFolderId ?? null])).rows[0];
}
export async function renameFolder(id, name) {
    await query('UPDATE docs.folders SET name=$2 WHERE id=$1', [id,name]);
}
export async function deleteFolder(id) {
    return withTransaction(async client => {
        // Serialize subtree deletion against uploads and new descendants.
        await client.query('LOCK TABLE docs.folders, docs.chapters, docs.attachments IN SHARE ROW EXCLUSIVE MODE');
        const result = await client.query(`WITH RECURSIVE tree AS (
            SELECT id FROM docs.folders WHERE id=$1
            UNION ALL SELECT f.id FROM docs.folders f JOIN tree t ON f.parent_folder_id=t.id
        ) SELECT a.file_url FROM docs.attachments a JOIN docs.chapters c ON c.id=a.chapter_id
        JOIN tree t ON t.id=c.folder_id`, [id]);
        await client.query('DELETE FROM docs.folders WHERE id=$1', [id]);
        return result.rows.map(row => row.file_url);
    });
}
export async function getChapter(id) {
    const [chapters, attachments] = await Promise.all([
        query(`SELECT c.id,c.title,c.description,c.folder_id,c.created_at,c.updated_at,
            f.name AS folder_name,f.parent_folder_id,f.team_id,t.name AS team_name,
            COALESCE(NULLIF(TRIM(t.icon),''),'folder') AS team_icon
            FROM docs.chapters c JOIN docs.folders f ON f.id=c.folder_id
            JOIN docs.teams t ON t.id=f.team_id WHERE c.id=$1`, [id]),
        query('SELECT id,file_type,file_name,file_url,file_size,title,sort_order,created_at FROM docs.attachments WHERE chapter_id=$1 ORDER BY sort_order,created_at,id', [id])
    ]);
    const chapter = chapters.rows[0];
    if (!chapter) return null;
    return { ...chapter, attachments: attachments.rows,
        images: attachments.rows.filter(a => a.file_type === 'image'),
        pdfs: attachments.rows.filter(a => a.file_type === 'pdf') };
}
export async function createChapter(title, description, folderId) {
    return (await query('INSERT INTO docs.chapters (title,description,folder_id) VALUES ($1,$2,$3) RETURNING id,title,folder_id', [title,description ?? '',folderId])).rows[0];
}
export async function updateChapter(id, title, description) {
    await query("UPDATE docs.chapters SET title=$2,description=$3,updated_at=timezone('UTC',now()) WHERE id=$1", [id,title,description ?? '']);
}
export async function deleteChapter(id) {
    return withTransaction(async client => {
        await client.query('SELECT id FROM docs.chapters WHERE id=$1 FOR UPDATE', [id]);
        const files = await client.query('DELETE FROM docs.attachments WHERE chapter_id=$1 RETURNING file_url', [id]);
        await client.query('DELETE FROM docs.chapters WHERE id=$1', [id]);
        return files.rows.map(row => row.file_url);
    });
}
export async function addAttachment(chapterId, fileType, fileName, fileUrl, fileSize, title) {
    return withTransaction(async client => {
        const chapter = await client.query('SELECT id FROM docs.chapters WHERE id=$1 FOR UPDATE', [chapterId]);
        if (!chapter.rowCount) throw new Error('Chapter not found.');
        return (await client.query(`INSERT INTO docs.attachments (chapter_id,file_type,file_name,file_url,file_size,title,sort_order)
            VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM docs.attachments WHERE chapter_id=$1))
            RETURNING id,file_type,file_name,file_url,file_size,title,sort_order`,
        [chapterId,fileType,fileName,fileUrl,fileSize ?? 0,title || null])).rows[0];
    });
}
export async function reorderAttachments(items) {
    await withTransaction(async client => {
        for (const item of items) await client.query('UPDATE docs.attachments SET sort_order=$2 WHERE id=$1', [item.id,item.sort_order]);
    });
}
export async function getAttachment(id) {
    return (await query('SELECT id,chapter_id,file_type,file_name,file_url,title FROM docs.attachments WHERE id=$1', [id])).rows[0] || null;
}
export async function updateAttachmentTitle(id, title) {
    return (await query('UPDATE docs.attachments SET title=$2 WHERE id=$1 RETURNING id,chapter_id,file_type,file_name,file_url,title', [id,title])).rows[0] || null;
}
export async function updateAttachmentFile(id, fileUrl, fileSize, oldUrl) {
    return (await query('UPDATE docs.attachments SET file_url=$2,file_size=$3 WHERE id=$1 AND file_url=$4 RETURNING id', [id,fileUrl,fileSize,oldUrl])).rowCount > 0;
}
export async function deleteAttachment(id) {
    return (await query('DELETE FROM docs.attachments WHERE id=$1 RETURNING file_url', [id])).rows[0]?.file_url || null;
}
export async function search(value) {
    return (await query(`SELECT 'chapter' AS type,c.id,c.title AS name,c.folder_id,f.name AS folder_name,f.team_id,t.name AS team_name
        FROM docs.chapters c JOIN docs.folders f ON f.id=c.folder_id JOIN docs.teams t ON t.id=f.team_id
        WHERE c.title ILIKE $1 OR c.description ILIKE $1
        UNION ALL
        SELECT 'attachment',a.id,COALESCE(a.title,a.file_name),a.chapter_id,c.title,f.team_id,t.name
        FROM docs.attachments a JOIN docs.chapters c ON c.id=a.chapter_id JOIN docs.folders f ON f.id=c.folder_id JOIN docs.teams t ON t.id=f.team_id
        WHERE a.title IS NOT NULL AND a.title<>'' AND a.title ILIKE $1
        UNION ALL
        SELECT 'folder',f.id,f.name,COALESCE(f.parent_folder_id,0),COALESCE(p.name,''),f.team_id,t.name
        FROM docs.folders f JOIN docs.teams t ON t.id=f.team_id LEFT JOIN docs.folders p ON p.id=f.parent_folder_id
        WHERE f.name ILIKE $1 ORDER BY type,name`, [`%${value}%`])).rows;
}
export async function getBreadcrumbs(folderId) {
    return (await query(`WITH RECURSIVE crumbs AS (
        SELECT id,name,parent_folder_id,team_id,0 AS depth FROM docs.folders WHERE id=$1
        UNION ALL SELECT f.id,f.name,f.parent_folder_id,f.team_id,c.depth+1
        FROM docs.folders f JOIN crumbs c ON f.id=c.parent_folder_id
    ) SELECT c.id,c.name,c.depth,c.team_id,t.name AS team_name
    FROM crumbs c JOIN docs.teams t ON t.id=c.team_id ORDER BY c.depth DESC`, [folderId])).rows;
}
