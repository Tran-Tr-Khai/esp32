export function sendKnownApiError(res, error) {
    if (!error.status) return null;
    return res.status(error.status).json({ error: error.message });
}

export function sendApiError(res, error, fallbackMessage = 'Không thể xử lý yêu cầu.') {
    return res.status(error.status || 500).json({
        error: error.status ? error.message : fallbackMessage
    });
}

export function sendGoogleSheetApiError(res, error, fallbackMessage) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('[erpmro] Google Sheets request failed:', error);
    return res.status(502).json({ error: fallbackMessage });
}
