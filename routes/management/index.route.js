import express from 'express';
import { authenticate } from '../../middlewares/middleware.js';
import pcAssetsRouter from '../erpmro/pc-assets.route.js';
import { listFilesInFolder, getFileIcon, formatFileSize, isPreviewable } from '../../utils/google-drive.js';


const router = express.Router();

// Require a signed-in session for all Management routes.
router.use(authenticate);

// Render the embedded Google Sheet page with tabs
router.get('/', authenticate, (req, res) => {
    res.redirect('/management/energy-kpi');
});

// Removed accidental self-redirect for /maintenance-plan (handled below)

router.get('/energy-kpi', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID2 || '';
    // Allow specifying a sheet tab by gid via query string or env var
    // e.g. /management/energy-kpi?gid=123456789
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    // Optional range like A1, A1:B20 or named range via query
    const range = req.query.range || '';
    // mode=pub will use the published-to-web (pubhtml) view which hides tabs/toolbars (read-only)
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Energy KPI' });
});

router.get('/maintenance-plan', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID3 || '';
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    const range = req.query.range || '';
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Maintenance Plan' });
});

router.get('/machine-repair', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID4 || '';
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    const range = req.query.range || '';
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'Machine Repair' });
});

router.get('/pns2', authenticate, (req, res) => {
    const sheetId = process.env.GOOGLE_SHEET_ID5 || '';
    const gid = req.query.gid || process.env.GOOGLE_SHEET_GID || '';
    const range = req.query.range || '';
    const mode = req.query.mode || 'editor';
    res.render('management/index', { sheetId, gid, range, mode, title: 'pns2' });
});


router.get('/maintenance-bom', authenticate, (req, res) => {
    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID || '';
    res.render('management/drive-folder', { folderId, title: 'Maintenance BOM' });
});

router.use(pcAssetsRouter);

// API endpoint to get files from Google Drive folder
router.get('/api/drive-files', authenticate, async (req, res) => {
    try {
        const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
        
        if (!folderId) {
            return res.status(400).json({ 
                error: 'GOOGLE_DRIVE_FOLDER_ID not configured in .env' 
            });
        }

        const files = await listFilesInFolder(folderId);
        
        // Enhance files with additional info
        const enhancedFiles = files.map(file => ({
            ...file,
            icon: getFileIcon(file.mimeType),
            formattedSize: formatFileSize(file.size),
            isPreviewable: isPreviewable(file.mimeType),
            previewUrl: file.id ? `https://drive.google.com/file/d/${file.id}/preview` : null,
            isFolder: file.mimeType === 'application/vnd.google-apps.folder'
        }));
        
        // Sort: Folders first, then files (alphabetically)
        enhancedFiles.sort((a, b) => {
            if (a.isFolder && !b.isFolder) return -1;
            if (!a.isFolder && b.isFolder) return 1;
            return a.name.localeCompare(b.name);
        });

        res.json({
            success: true,
            files: enhancedFiles,
            total: enhancedFiles.length
        });
    } catch (error) {
        console.error('Error fetching Drive files:', error);
        res.status(500).json({ 
            error: error.message || 'Failed to fetch files from Google Drive' 
        });
    }
});

export default router;
