export function getMachineGroupFromCode(code) {
    // Machine codes are <site>-<machine family>-<serial>; the middle tokens form the group.
    const segments = String(code || '')
        .trim()
        .toUpperCase()
        .split(/[-_]+/)
        .filter(Boolean);
    if (segments.length < 3 || !/^\d+[A-Z]*$/.test(segments[segments.length - 1])) return null;

    const group = segments.slice(1, -1).join('-');
    return group || null;
}
