import { google } from 'googleapis';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Google Drive API Helper
 * Sử dụng Service Account hoặc API Key để truy cập Google Drive
 */

let driveClient = null;

/**
 * Initialize Google Drive client
 * Ưu tiên sử dụng Service Account, fallback về API Key
 */
function initializeDrive() {
    if (driveClient) {
        return driveClient;
    }

    try {
        // Phương án 1: Sử dụng Service Account (Khuyến nghị)
        const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
        
        if (serviceAccountPath && fs.existsSync(serviceAccountPath)) {
            const auth = new google.auth.GoogleAuth({
                keyFile: serviceAccountPath,
                scopes: ['https://www.googleapis.com/auth/drive.readonly'],
            });
            
            driveClient = google.drive({ version: 'v3', auth });
            console.log('✓ Google Drive initialized with Service Account');
            return driveClient;
        }

        // Phương án 2: Sử dụng API Key (Chỉ dùng cho public files)
        const apiKey = process.env.GOOGLE_API_KEY;
        
        if (apiKey) {
            driveClient = google.drive({
                version: 'v3',
                auth: apiKey
            });
            console.log('✓ Google Drive initialized with API Key (limited to public files)');
            return driveClient;
        }

        console.warn('⚠ No Google Drive credentials found. Please set GOOGLE_SERVICE_ACCOUNT_PATH or GOOGLE_API_KEY');
        return null;

    } catch (error) {
        console.error('Error initializing Google Drive:', error);
        return null;
    }
}

/**
 * Lấy danh sách files từ một folder
 * @param {string} folderId - Google Drive Folder ID
 * @param {object} options - Query options
 * @returns {Promise<Array>} Danh sách files
 */
export async function listFilesInFolder(folderId, options = {}) {
    const drive = initializeDrive();
    
    if (!drive) {
        throw new Error('Google Drive client not initialized');
    }

    try {
        const {
            pageSize = 100,
            orderBy = 'name',
            fields = 'files(id, name, mimeType, webViewLink, webContentLink, iconLink, thumbnailLink, size, modifiedTime, createdTime)'
        } = options;

        const response = await drive.files.list({
            q: `'${folderId}' in parents and trashed = false`,
            pageSize,
            orderBy,
            fields: `nextPageToken, ${fields}`,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true
        });

        return response.data.files || [];
    } catch (error) {
        console.error('Error fetching files from Google Drive:', error);
        
        // Nếu lỗi 403 hoặc 404, có thể do quyền truy cập
        if (error.code === 403) {
            throw new Error('Access denied. Make sure the folder is shared with the service account email or is public.');
        }
        
        if (error.code === 404) {
            throw new Error('Folder not found. Check GOOGLE_DRIVE_FOLDER_ID in .env');
        }
        
        throw error;
    }
}

/**
 * Lấy thông tin chi tiết của một file
 * @param {string} fileId - Google Drive File ID
 * @returns {Promise<object>} File metadata
 */
export async function getFileMetadata(fileId) {
    const drive = initializeDrive();
    
    if (!drive) {
        throw new Error('Google Drive client not initialized');
    }

    try {
        const response = await drive.files.get({
            fileId,
            fields: 'id, name, mimeType, webViewLink, webContentLink, iconLink, thumbnailLink, size, modifiedTime, createdTime, description',
            supportsAllDrives: true
        });

        return response.data;
    } catch (error) {
        console.error('Error fetching file metadata:', error);
        throw error;
    }
}

/**
 * Kiểm tra xem file có thể preview được không
 * @param {string} mimeType - MIME type của file
 * @returns {boolean}
 */
export function isPreviewable(mimeType) {
    const previewableMimes = [
        // Documents
        'application/vnd.google-apps.document',
        'application/vnd.google-apps.spreadsheet',
        'application/vnd.google-apps.presentation',
        'application/pdf',
        
        // Office files
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/msword',
        'application/vnd.ms-excel',
        'application/vnd.ms-powerpoint',
        
        // Images
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/bmp',
        'image/webp',
        
        // Videos
        'video/mp4',
        'video/webm',
        'video/ogg',
        
        // Text
        'text/plain',
        'text/html',
        'text/css',
        'application/json',
    ];
    
    return previewableMimes.includes(mimeType);
}

/**
 * Lấy icon phù hợp cho file type
 * @param {string} mimeType - MIME type của file
 * @returns {string} Bootstrap icon class
 */
export function getFileIcon(mimeType) {
    const iconMap = {
        // Google Apps
        'application/vnd.google-apps.document': 'bi-file-earmark-text',
        'application/vnd.google-apps.spreadsheet': 'bi-file-earmark-excel',
        'application/vnd.google-apps.presentation': 'bi-file-earmark-slides',
        'application/vnd.google-apps.folder': 'bi-folder',
        
        // Documents
        'application/pdf': 'bi-file-earmark-pdf',
        'application/msword': 'bi-file-earmark-word',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'bi-file-earmark-word',
        
        // Spreadsheets
        'application/vnd.ms-excel': 'bi-file-earmark-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'bi-file-earmark-excel',
        
        // Presentations
        'application/vnd.ms-powerpoint': 'bi-file-earmark-slides',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'bi-file-earmark-slides',
        
        // Images
        'image/jpeg': 'bi-file-earmark-image',
        'image/png': 'bi-file-earmark-image',
        'image/gif': 'bi-file-earmark-image',
        
        // Videos
        'video/mp4': 'bi-file-earmark-play',
        'video/webm': 'bi-file-earmark-play',
        
        // Archives
        'application/zip': 'bi-file-earmark-zip',
        'application/x-rar-compressed': 'bi-file-earmark-zip',
        
        // Code
        'text/html': 'bi-file-earmark-code',
        'text/css': 'bi-file-earmark-code',
        'application/json': 'bi-file-earmark-code',
    };
    
    return iconMap[mimeType] || 'bi-file-earmark';
}

/**
 * Format file size
 * @param {number} bytes - File size in bytes
 * @returns {string} Formatted size
 */
export function formatFileSize(bytes) {
    if (!bytes) return 'N/A';
    
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    if (bytes === 0) return '0 Byte';
    
    const i = parseInt(Math.floor(Math.log(bytes) / Math.log(1024)));
    return Math.round(bytes / Math.pow(1024, i), 2) + ' ' + sizes[i];
}

export default {
    listFilesInFolder,
    getFileMetadata,
    isPreviewable,
    getFileIcon,
    formatFileSize
};
