export function createEmptyState(message, { variant = 'chart', className = '' } = {}) {
    const state = document.createElement('div');
    state.className = `app-empty-state app-empty-state--${variant}`;
    state.setAttribute('role', 'status');
    state.textContent = message;

    className
        .split(/\s+/)
        .filter(Boolean)
        .forEach((name) => state.classList.add(name));

    return state;
}

export function renderEmptyState(container, message, options) {
    if (!container) return null;

    const state = createEmptyState(message, options);
    container.replaceChildren(state);
    return state;
}
