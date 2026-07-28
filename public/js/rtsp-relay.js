// @ts-check
//
// this file is run in the browser! see the README for more infomation
//

/** @typedef {import("./jsmpeg").Player} Player */

(() => {
    /** @returns {Promise<void>} */
    const importJSMpeg = () =>
        new Promise((resolve, reject) => {
            if (window.JSMpeg) {
                resolve(); // already loaded
                return;
            }

            const script = Object.assign(document.createElement('script'), {
                src: 'https://cdn.jsdelivr.net/gh/phoboslab/jsmpeg@b5799bf/jsmpeg.min.js',
                onload: resolve,
                onerror: reject
            });
            document.head.appendChild(script);
        });

    /**
     * Creates a `Player`. If you intend to create multiple players, you must
     * await for this promise to complete before creating the next player.
     * @param {import("./jsmpeg").PlayerOptions} options
     * @returns {Promise<Player>}
     */
    const loadPlayer = ({
        url,
        onDisconnect,
        disconnectThreshold = 3e3,
        connectionTimeout = 5e3,
        ...options
    }) =>
        importJSMpeg().then(() => {
            return new Promise((resolve, reject) => {
                // hide the canvas until it's loaded and the correct size
                const originalDisplay = options.canvas.style.display;
                // eslint-disable-next-line no-param-reassign
                options.canvas.style.display = 'none';

                let lastRx = Date.now();
                let settled = false;
                let disconnectTimer = null;
                let connectionTimer = null;
                let observer = null;
                let player;

                const cleanupConnectionAttempt = () => {
                    if (observer) {
                        observer.disconnect();
                        observer = null;
                    }
                    if (connectionTimer) {
                        clearTimeout(connectionTimer);
                        connectionTimer = null;
                    }
                };

                const cleanup = () => {
                    cleanupConnectionAttempt();
                    if (disconnectTimer) {
                        clearInterval(disconnectTimer);
                        disconnectTimer = null;
                    }
                };

                const restoreCanvas = () => {
                    options.canvas.style.display = originalDisplay;
                };

                const fail = (error) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    cleanup();
                    restoreCanvas();
                    try {
                        player?.destroy?.();
                    } catch (destroyError) {
                        console.warn('Failed to destroy player after stream error', destroyError);
                    }
                    reject(error);
                };

                const succeed = () => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    cleanupConnectionAttempt();
                    restoreCanvas();
                    resolve(player);
                };

                if (options.onVideoDecode && onDisconnect) {
                    reject(new Error('You cannot specify both onDisconnect and onVideoDecode'));
                    return;
                }

                player = new window.JSMpeg.Player(url, {
                    // for performance reasons, only record last packet Rx time if onDisconnect is specified
                    onVideoDecode:
                        onDisconnect || disconnectThreshold
                            ? () => {
                                  lastRx = Date.now();
                              }
                            : undefined,

                    // MutationObserver doesn't always work, see #202
                    onSourceEstablished: (...args) => {
                        succeed();
                        return options?.onSourceEstablished?.(...args);
                    },

                    ...options
                });

                const originalDestroy = player.destroy?.bind(player);
                if (originalDestroy) {
                    player.destroy = (...args) => {
                        cleanup();
                        return originalDestroy(...args);
                    };
                }

                observer = new MutationObserver((mutations) => {
                    if (mutations.some((m) => m.type === 'attributes')) {
                        succeed();
                    }
                });
                observer.observe(options.canvas, { attributes: true });

                connectionTimer = setTimeout(() => {
                    fail(new Error('Stream connection timeout'));
                }, connectionTimeout);

                if (onDisconnect || disconnectThreshold) {
                    disconnectTimer = setInterval(() => {
                        if (Date.now() - lastRx > disconnectThreshold) {
                            if (!settled) {
                                fail(new Error('Stream disconnected before video was received'));
                                return;
                            }
                            if (onDisconnect) {
                                onDisconnect(player);
                            } else {
                                player.destroy?.();
                            }
                            clearInterval(disconnectTimer);
                            disconnectTimer = null;
                        }
                    }, disconnectThreshold / 2);
                }
            });
        });

    if (typeof module !== 'undefined') {
        // being imported
        module.exports = { loadPlayer };
    } else {
        // loaded via script tag
        window.loadPlayer = loadPlayer;
    }
})();
