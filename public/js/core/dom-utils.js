export function getElement(target, root = globalThis.document) {
    if (typeof target !== 'string') {
        return target || null;
    }

    return root?.getElementById?.(target) || root?.querySelector?.(target) || null;
}

export function setText(target, value, root = globalThis.document) {
    const element = getElement(target, root);
    if (element) {
        element.textContent = value;
    }
    return element;
}

export function setHidden(target, isHidden, root = globalThis.document) {
    const element = getElement(target, root);
    if (element) {
        element.hidden = Boolean(isHidden);
    }
    return element;
}

export function onReady(callback, documentRef = globalThis.document) {
    if (!documentRef) {
        return;
    }

    if (documentRef.readyState === 'loading') {
        documentRef.addEventListener('DOMContentLoaded', callback, { once: true });
        return;
    }

    callback();
}
