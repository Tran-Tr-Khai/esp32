const loggedDeprecations = new Set();

export function resetDeprecationLogForTest() {
    loggedDeprecations.clear();
}

export function logDeprecatedApi({ legacyPath, canonicalPath, logger = console }) {
    const key = `${legacyPath}->${canonicalPath}`;
    if (loggedDeprecations.has(key)) return false;

    loggedDeprecations.add(key);
    logger.warn(`[deprecated-api] ${legacyPath} -> use ${canonicalPath}`);
    return true;
}

export function createDeprecatedApiMiddleware({ legacyPath, canonicalPath, logger = console }) {
    return (req, res, next) => {
        logDeprecatedApi({ legacyPath, canonicalPath, logger });
        next();
    };
}
