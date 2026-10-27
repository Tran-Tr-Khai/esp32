import ping from 'ping';

import {
    CAMERA_LAYOUTS,
    CAMERA_RTSP_PATH,
    CAMERA_STATUS_CONCURRENCY,
    CAMERA_STREAM_OVERRIDES
} from '../config/camera.config.js';

const cameraIndex = new Map();

function getCameraRoles(layout, camera) {
    return camera.allowedRoles || layout.roles;
}

for (const [layoutId, layout] of Object.entries(CAMERA_LAYOUTS)) {
    for (const [cameraId, camera] of Object.entries(layout.cameras)) {
        const existing = cameraIndex.get(camera.ip) || {
            ip: camera.ip,
            layouts: [],
            allowedRoles: new Set()
        };

        existing.layouts.push({ layoutId, cameraId });
        getCameraRoles(layout, camera).forEach((role) => existing.allowedRoles.add(role));
        cameraIndex.set(camera.ip, existing);
    }
}

function getLayoutOrThrow(layoutId) {
    const layout = CAMERA_LAYOUTS[layoutId];
    if (!layout) {
        throw new Error(`Unknown camera layout: ${layoutId}`);
    }
    return layout;
}

function normalizeRtspPath(path) {
    return path.startsWith('/') ? path : `/${path}`;
}

function getCredentialPair(profile) {
    const legacyUser = process.env.RTSP_USER || '';
    const legacyPass = process.env.RTSP_PASS || '';

    if (profile !== 'new') {
        return { user: legacyUser, pass: legacyPass };
    }

    return {
        user: process.env.NEW_RTSP_USER || legacyUser,
        pass: process.env.NEW_RTSP_PASS || legacyPass
    };
}

function toStatusResult(ip, probeResult) {
    return { ip, status: probeResult.alive ? 'Online' : 'Offline' };
}

function toPublicCamera(layout, camera, role) {
    return {
        position: camera.position,
        ip: camera.ip,
        canView: getCameraRoles(layout, camera).includes(role),
        ...(camera.variant ? { variant: camera.variant } : {})
    };
}

function getLayoutCameras(layoutId, role) {
    const layout = getLayoutOrThrow(layoutId);

    return Object.entries(layout.cameras).filter(([, camera]) => {
        if (!role) return true;
        return getCameraRoles(layout, camera).includes(role);
    });
}

export function getCameraPage(layoutId, role) {
    const layout = getLayoutOrThrow(layoutId);

    return {
        layoutId,
        title: layout.title,
        image: layout.image,
        cameras: Object.fromEntries(
            Object.entries(layout.cameras).map(([cameraId, camera]) => [
                cameraId,
                toPublicCamera(layout, camera, role)
            ])
        )
    };
}

export function getCameraLayoutRoles(layoutId) {
    return [...getLayoutOrThrow(layoutId).roles];
}

export function canAccessCamera(camera, role) {
    return Boolean(camera && role && camera.allowedRoles.includes(role));
}

export function canAccessLayout(layoutId, role) {
    return getLayoutOrThrow(layoutId).roles.includes(role);
}

export function findCameraByIp(ip) {
    const camera = cameraIndex.get(String(ip));
    if (!camera) return null;

    return {
        ip: camera.ip,
        layouts: [...camera.layouts],
        allowedRoles: [...camera.allowedRoles]
    };
}

export function getCameraStreamUrl(ip) {
    const camera = findCameraByIp(ip);
    if (!camera) return null;

    const credentials = getCredentialPair(CAMERA_STREAM_OVERRIDES[camera.ip]);
    const user = encodeURIComponent(credentials.user);
    const pass = encodeURIComponent(credentials.pass);

    return `rtsp://${user}:${pass}@${camera.ip}${normalizeRtspPath(CAMERA_RTSP_PATH)}`;
}

export async function getCameraStatuses(
    layoutId,
    { role, probe = ping.promise.probe, concurrency = CAMERA_STATUS_CONCURRENCY } = {}
) {
    const cameras = getLayoutCameras(layoutId, role).map(([, camera]) => camera);
    const results = new Array(cameras.length);
    let nextIndex = 0;

    async function worker() {
        while (nextIndex < cameras.length) {
            const index = nextIndex++;
            const camera = cameras[index];

            try {
                const result = await probe(camera.ip, { timeout: 2 });
                results[index] = toStatusResult(camera.ip, result);
            } catch (_) {
                results[index] = { ip: camera.ip, status: 'Offline' };
            }
        }
    }

    const workerCount = Math.min(Math.max(1, concurrency), cameras.length);
    await Promise.all(Array.from({ length: workerCount }, worker));
    return results;
}
