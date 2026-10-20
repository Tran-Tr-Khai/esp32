export function createCameraWebSocketUrl(cameraIp, locationRef = globalThis.location) {
    const protocol = locationRef?.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${locationRef.host}/camera/stream/${encodeURIComponent(cameraIp)}`;
}
