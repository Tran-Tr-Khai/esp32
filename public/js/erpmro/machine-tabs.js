(() => {
    const tabs = [...document.querySelectorAll('[data-machine-tab]:not(:disabled)')];
    const panels = [...document.querySelectorAll('[data-machine-panel]')];
    const tabHashes = { orders: '#repairs', plans: '#plans', parts: '#parts' };
    const contextLink = document.querySelector('[data-machine-context-link]');
    const contextLabel = contextLink?.querySelector('[data-machine-context-label]');

    const updateContextLink = (tab) => {
        if (!contextLink || !contextLabel) return;
        const isPlansTab = tab.dataset.machineTab === 'plans';
        const isPartsTab = tab.dataset.machineTab === 'parts';
        contextLink.href = isPlansTab
            ? contextLink.dataset.planHref
            : isPartsTab
              ? contextLink.dataset.partsHref
              : contextLink.dataset.historyHref;
        contextLabel.textContent = isPlansTab
            ? 'Tổng quan PM →'
            : isPartsTab
              ? 'Danh mục vật tư →'
              : 'Lịch sử bảo trì →';
        window.AppI18n?.translatePage();
    };

    const activateTab = (tab) => {
        updateContextLink(tab);
        tabs.forEach((item) => {
            const active = item === tab;
            item.setAttribute('aria-selected', String(active));
            item.tabIndex = active ? 0 : -1;
        });
        panels.forEach((panel) => {
            const active = panel.dataset.machinePanel === tab.dataset.machineTab;
            panel.hidden = !active;
            panel.inert = !active;
        });
    };

    const syncTabFromHash = () => {
        const tab =
            tabs.find((item) => tabHashes[item.dataset.machineTab] === location.hash) || tabs[0];
        if (!tab) return;
        activateTab(tab);
        if (
            !tabHashes[tab.dataset.machineTab] ||
            location.hash === tabHashes[tab.dataset.machineTab]
        )
            return;
        history.replaceState(
            null,
            '',
            `${location.pathname}${location.search}${tabHashes[tab.dataset.machineTab]}`
        );
    };

    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => {
            const hash = tabHashes[tab.dataset.machineTab];
            if (hash && location.hash !== hash) location.hash = hash;
            else activateTab(tab);
        });
        tab.addEventListener('keydown', (event) => {
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            event.preventDefault();
            const offset = event.key === 'ArrowRight' ? 1 : -1;
            const nextTab = tabs[(index + offset + tabs.length) % tabs.length];
            nextTab.focus();
            const hash = tabHashes[nextTab.dataset.machineTab];
            if (hash && location.hash !== hash) location.hash = hash;
            else activateTab(nextTab);
        });
    });

    window.addEventListener('hashchange', syncTabFromHash);
    window.addEventListener('app-language-change', () => {
        const activeTab = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
        if (activeTab) updateContextLink(activeTab);
    });
    syncTabFromHash();
})();
