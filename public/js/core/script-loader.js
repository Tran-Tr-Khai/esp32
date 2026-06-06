const pendingScripts = new Map();

export function loadScript(src, { documentRef = globalThis.document, attributes = {} } = {}) {
    if (!documentRef?.createElement) {
        return Promise.reject(new Error('A document is required to load scripts'));
    }
    if (pendingScripts.has(src)) {
        return pendingScripts.get(src);
    }

    const existing = documentRef.querySelector?.(`script[src="${src}"]`);
    if (existing?.dataset.loaded === 'true') {
        return Promise.resolve(existing);
    }

    const promise = new Promise((resolve, reject) => {
        const script = existing || documentRef.createElement('script');
        script.src = src;

        Object.entries(attributes).forEach(([name, value]) => {
            script.setAttribute(name, value);
        });

        script.addEventListener(
            'load',
            () => {
                script.dataset.loaded = 'true';
                resolve(script);
            },
            { once: true }
        );
        script.addEventListener(
            'error',
            () => {
                pendingScripts.delete(src);
                reject(new Error(`Failed to load script: ${src}`));
            },
            { once: true }
        );

        if (!existing) {
            documentRef.head.appendChild(script);
        }
    });

    pendingScripts.set(src, promise);
    return promise;
}
