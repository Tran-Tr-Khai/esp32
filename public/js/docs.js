/**
 * docs.js — Knowledge Base Reader
 * Master-Detail layout: Folder tree (left) + Chapter ToC (left-bottom) + PDF Reader (right)
 *
 * window.DOCS_DATA: { teamId, teamName, currentFolderId, currentChapterId, folders, chapterId, breadcrumbs }
 */
(function () {
    'use strict';

    // ── Helpers ──────────────────────────────────────────────────────────────

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function displayText(value) {
        const source = String(value || '');
        const looksLikeMojibake = /(?:Ã.|Â.|Ä.|Æ.|á[º»])/u.test(source);
        let text = source;

        if (looksLikeMojibake) {
            try {
                const bytes = Uint8Array.from([...source], (character) => character.charCodeAt(0));
                const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
                if (decoded) text = decoded;
            } catch (_) {
                // Keep the original label when it is not a UTF-8 byte sequence.
            }
        }

        return text.replace(/\bORTHER\b/gi, 'OTHER');
    }

    function getModal(id) {
        return bootstrap.Modal.getOrCreateInstance(document.getElementById(id));
    }

    function showToast(message, type = 'success') {
        const t = document.createElement('div');
        t.className = `alert alert-${type} docs-toast`;
        t.textContent = message;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 3000);
    }

    async function getApiErrorMessage(res, fallback) {
        const contentType = (res.headers.get('content-type') || '').toLowerCase();

        if (contentType.includes('application/json')) {
            try {
                const payload = await res.json();
                if (payload && payload.error) return payload.error;
            } catch (_) { /* ignore */ }
        } else {
            try {
                const text = await res.text();
                if (/maxAllowedContentLength|request entity too large|content length/i.test(text)) {
                    return 'File is too large for current server limits.';
                }
            } catch (_) { /* ignore */ }
        }

        return fallback;
    }

    const data = window.DOCS_DATA || {};

    // ── Folder Tree ───────────────────────────────────────────────────────────

    function buildTree(folders, parentId, depth) {
        const children = folders.filter(f =>
            parentId === null ? f.parent_folder_id === null : f.parent_folder_id === parentId
        );
        if (!children.length) return null;

        // Shared inline SVGs
        const chevronSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>';
        const folderSvg  = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="docs-tree-folder-icon"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
        const editSvg    = '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>';
        const trashSvg   = '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>';

        const ul = document.createElement('ul');
        ul.className = 'docs-tree-list';

        children.forEach(folder => {
            const hasChildren = folders.some(f => f.parent_folder_id === folder.id);
            const isActive = folder.id === data.currentFolderId;

            const li = document.createElement('li');
            li.className = 'docs-tree-item';
            li.dataset.folderId = folder.id;

            const row = document.createElement('div');
            row.className = 'docs-tree-row' + (isActive ? ' active' : '');
            row.addEventListener('click', () => { window.location.href = `/docs/folder/${folder.id}`; });

            // Chevron toggle (always rendered for consistent spacing; hidden for leaf nodes)
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'docs-tree-toggle';
            toggle.innerHTML = chevronSvg;
            if (hasChildren) {
                toggle.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const sub = li.querySelector(':scope > ul');
                    if (sub) {
                        const open = sub.style.display !== 'none';
                        sub.style.display = open ? 'none' : '';
                        toggle.classList.toggle('open', !open);
                    }
                });
            } else {
                toggle.style.visibility = 'hidden';
                toggle.setAttribute('aria-hidden', 'true');
            }

            // Folder icon
            const icon = document.createElement('span');
            icon.innerHTML = folderSvg;
            icon.style.flexShrink = '0';

            // Folder name
            const name = document.createElement('span');
            name.className = 'docs-tree-folder-name';
            name.textContent = displayText(folder.name);

            // Hover actions: rename + delete
            const actions = document.createElement('div');
            actions.className = 'docs-tree-actions';

            const renameBtn = document.createElement('button');
            renameBtn.type = 'button';
            renameBtn.className = 'docs-tree-action-btn';
            renameBtn.title = 'Rename';
            renameBtn.innerHTML = editSvg;
            renameBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                docsUI.openRenameFolderModal(folder.id, displayText(folder.name));
            });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'docs-tree-action-btn docs-tree-action-danger';
            deleteBtn.title = 'Delete';
            deleteBtn.innerHTML = trashSvg;
            deleteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                docsUI.confirmDeleteFolder(folder.id, displayText(folder.name));
            });

            actions.appendChild(renameBtn);
            actions.appendChild(deleteBtn);

            row.appendChild(toggle);
            row.appendChild(icon);
            row.appendChild(name);
            row.appendChild(actions);
            li.appendChild(row);

            if (hasChildren) {
                const sub = buildTree(folders, folder.id, depth + 1);
                if (sub) li.appendChild(sub);
            }

            ul.appendChild(li);
        });

        return ul;
    }

    function autoExpandToActive(folders, activeId) {
        const toExpand = new Set();
        if (!activeId) return toExpand;
        let cur = folders.find(f => f.id === activeId);
        while (cur && cur.parent_folder_id !== null) {
            toExpand.add(cur.parent_folder_id);
            cur = folders.find(f => f.id === cur.parent_folder_id);
        }
        return toExpand;
    }

    function initTree() {
        const container = document.getElementById('docsTree');
        if (!container || !data.folders) return;

        const folders = data.folders;
        const toExpand = autoExpandToActive(folders, data.currentFolderId);
        const tree = buildTree(folders, null, 0);
        container.innerHTML = '';

        if (tree) {
            container.appendChild(tree);
        } else {
            container.innerHTML = '<p class="text-muted small px-3 py-2">No folders yet.</p>';
        }

        container.querySelectorAll('.docs-tree-item').forEach(li => {
            const fid = parseInt(li.dataset.folderId, 10);
            const sub = li.querySelector(':scope > ul');
            if (!sub) return;
            const shouldExpand = toExpand.has(fid) || fid === data.currentFolderId;
            sub.style.display = shouldExpand ? '' : 'none';
            const toggle = li.querySelector(':scope > .docs-tree-row > .docs-tree-toggle');
            if (toggle) toggle.classList.toggle('open', shouldExpand);
        });
    }

    function initTreePanelToggle() {
        const tree = document.getElementById('docsTree');
        const toggle = document.getElementById('docsTreeToggle');
        if (!tree || !toggle) return;

        const setExpanded = (expanded) => {
            tree.classList.toggle('is-collapsed', !expanded);
            toggle.classList.toggle('is-collapsed', !expanded);
            toggle.setAttribute('aria-expanded', String(expanded));
            toggle.title = expanded ? 'Collapse folders' : 'Expand folders';
        };

        setExpanded(true);
        toggle.addEventListener('click', () => {
            const expanded = toggle.getAttribute('aria-expanded') === 'true';
            setExpanded(!expanded);
        });
    }

    function getFolderById(id) {
        return Array.isArray(data.folders)
            ? data.folders.find(folder => folder.id === id) || null
            : null;
    }

    function getFolderDeleteRedirectUrl(id) {
        const folder = getFolderById(id);
        if (!folder) {
            return `/docs/team/${data.teamId}`;
        }
        return folder.parent_folder_id
            ? `/docs/folder/${folder.parent_folder_id}`
            : `/docs/team/${folder.team_id || data.teamId}`;
    }

    function removeFolderFromUi(id) {
        if (Array.isArray(data.folders)) {
            data.folders = data.folders.filter(folder => folder.id !== id && folder.parent_folder_id !== id);
        }

        const treeItem = document.querySelector(`.docs-tree-item[data-folder-id="${id}"]`);
        if (treeItem) {
            const parentList = treeItem.parentElement;
            treeItem.remove();
            if (parentList && !parentList.children.length) {
                const parentItem = parentList.closest('.docs-tree-item');
                if (parentItem) {
                    const toggle = parentItem.querySelector(':scope > .docs-tree-row > .docs-tree-toggle');
                    if (toggle) {
                        toggle.style.visibility = 'hidden';
                        toggle.classList.remove('open');
                        toggle.setAttribute('aria-hidden', 'true');
                    }
                }
            }
        }

        const subfolderChip = document.querySelector(`.docs-subfolder-chip[data-folder-id="${id}"]`);
        if (subfolderChip) {
            const chipsContainer = subfolderChip.parentElement;
            const section = chipsContainer && chipsContainer.closest('.docs-subfolders-bar');
            subfolderChip.remove();
            if (chipsContainer && !chipsContainer.children.length && section) {
                section.remove();
            }
        }
    }

    // ── Chapter ToC ───────────────────────────────────────────────────────────

    async function initChapterToc() {
        const tocList = document.getElementById('docsTocList');
        if (!tocList || !data.currentFolderId) return;

        try {
            const res = await fetch(`/docs/api/folders/${data.currentFolderId}/chapters`);
            if (!res.ok) return;
            const chapters = await res.json();

            const pdfIco = '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#dc3545" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>';
            const imgIco = '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>';

            tocList.innerHTML = chapters.map((ch, idx) => {
                const isActive = ch.id === data.currentChapterId;
                const docs = ch.docs || [];
                const subList = docs.length
                    ? `<ul class="docs-toc-doc-list">${docs.map(d => `
                        <li class="docs-toc-doc-item">
                            <div class="docs-toc-doc-row${d.id === data.currentAttachmentId ? ' active' : ''}" data-attachment-id="${d.id}">
                                <a href="${d.file_type === 'pdf' ? `/docs/chapter/${ch.id}?attachmentId=${d.id}` : `/docs/chapter/${ch.id}`}" class="docs-toc-doc-link">
                                    ${d.file_type === 'pdf' ? pdfIco : imgIco}
                                    <span class="docs-toc-doc-title">${escapeHtml(displayText(d.label))}</span>
                                </a>
                                ${d.file_type === 'pdf' ? `<button type="button" class="docs-toc-doc-action" data-action="manage-pages" data-attachment-id="${d.id}" data-attachment-label="${escapeHtml(d.title || d.label || d.file_name)}" title="Manage Pages">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>
                                </button>
                                <button type="button" class="docs-toc-doc-action" data-action="rename-attachment" data-attachment-id="${d.id}" data-attachment-label="${escapeHtml(d.title || d.label)}" data-attachment-file-name="${escapeHtml(d.file_name || '')}" title="Rename PDF">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                </button>
                                <button type="button" class="docs-toc-doc-action docs-tree-action-danger" data-action="delete-attachment" data-attachment-id="${d.id}" data-attachment-name="${escapeHtml(d.file_name || d.label)}" title="Delete PDF">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>
                                </button>` : ''}
                            </div>
                        </li>`).join('')}</ul>`
                    : '';
                return `
                <li class="docs-toc-item">
                    <a href="/docs/chapter/${ch.id}"
                       class="docs-toc-link${isActive ? ' active' : ''}">
                        <span class="docs-toc-num">${idx + 1}</span>
                        <span class="docs-toc-title">${escapeHtml(displayText(ch.title))}</span>
                        ${ch.attachment_count ? `<span class="docs-toc-badge">${ch.attachment_count}</span>` : ''}
                    </a>
                    ${subList}
                </li>`;
            }).join('');

            tocList.querySelectorAll('[data-action="manage-pages"]').forEach(btn => {
                btn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    docsUI.openPdfPagesModal(
                        parseInt(btn.dataset.attachmentId, 10),
                        btn.dataset.attachmentLabel || ''
                    );
                });
            });

            tocList.querySelectorAll('[data-action="rename-attachment"]').forEach(btn => {
                btn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    docsUI.openRenameAttachmentModal(
                        parseInt(btn.dataset.attachmentId, 10),
                        btn.dataset.attachmentLabel || '',
                        btn.dataset.attachmentFileName || ''
                    );
                });
            });

            tocList.querySelectorAll('[data-action="delete-attachment"]').forEach(btn => {
                btn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    docsUI.confirmDeleteAttachment(
                        parseInt(btn.dataset.attachmentId, 10),
                        btn.dataset.attachmentName || ''
                    );
                });
            });

            if (window.feather) feather.replace();
        } catch (_) { /* silent */ }
    }

    // ── Search ────────────────────────────────────────────────────────────────

    function initSearch() {
        const input   = document.getElementById('docsSearchInput');
        const results = document.getElementById('docsSearchResults');
        if (!input || !results) return;

        let timer = null;

        input.addEventListener('input', () => {
            clearTimeout(timer);
            const q = input.value.trim();
            if (q.length < 2) { results.classList.add('d-none'); results.innerHTML = ''; return; }
            timer = setTimeout(() => fetchSearch(q), 250);
        });

        document.addEventListener('click', (e) => {
            if (!input.contains(e.target) && !results.contains(e.target))
                results.classList.add('d-none');
        });
    }

    async function fetchSearch(q) {
        const results = document.getElementById('docsSearchResults');
        try {
            const res   = await fetch(`/docs/api/search?q=${encodeURIComponent(q)}`);
            const items = await res.json();

            if (!items.length) {
                results.innerHTML = '<div class="docs-search-item text-muted small">No results found.</div>';
            } else {
                results.innerHTML = items.map(item => {
                    let url, icon;
                    if (item.type === 'chapter') {
                        url  = `/docs/chapter/${item.id}`;
                        icon = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>';
                    } else if (item.type === 'attachment') {
                        // folder_id holds chapter_id for attachment results
                        url  = `/docs/chapter/${item.folder_id}?attachmentId=${item.id}`;
                        icon = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#dc3545" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>';
                    } else {
                        url  = `/docs/folder/${item.id}`;
                        icon = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
                    }
                    const meta = item.type === 'attachment'
                        ? `${escapeHtml(item.team_name)} › ${escapeHtml(item.folder_name)}`
                        : `${escapeHtml(item.team_name)}${item.folder_name ? ' › ' + escapeHtml(item.folder_name) : ''}`;
                    return `<a class="docs-search-item" href="${url}">
                        <span style="flex-shrink:0;color:#888;">${icon}</span>
                        <span>
                            <div class="docs-search-item-title">${escapeHtml(displayText(item.name))}</div>
                            <div class="docs-search-item-meta">${meta}</div>
                        </span></a>`;
                }).join('');
            }
            results.classList.remove('d-none');
        } catch (e) { console.error('Search failed:', e); }
    }

    // ── Upload panel toggle ───────────────────────────────────────────────────

    function toggleUploadPanel() {
        const panel = document.getElementById('docsUploadPanel');
        if (!panel) return;
        const isHidden = panel.style.display === 'none' || panel.style.display === '';
        panel.style.display = isHidden ? 'block' : 'none';
        const noContent = document.getElementById('docsNoContent');
        if (noContent && isHidden) noContent.style.display = 'none';
    }

    // ── CRUD UI ───────────────────────────────────────────────────────────────

    const docsUI = {

        // ── Folders ──────────────────────────────────────────────

        openCreateFolderModal(teamId, parentFolderId) {
            this._folderMode     = 'create';
            this._folderTeamId   = teamId;
            this._folderParentId = parentFolderId;
            this._folderEditId   = null;
            document.getElementById('folderModalTitle').textContent = 'New Folder';
            document.getElementById('folderNameInput').value = '';
            getModal('folderModal').show();
            setTimeout(() => document.getElementById('folderNameInput').focus(), 300);
        },

        openRenameFolderModal(id, currentName) {
            this._folderMode   = 'rename';
            this._folderEditId = id;
            document.getElementById('folderModalTitle').textContent = 'Rename';
            document.getElementById('folderNameInput').value = currentName;
            getModal('folderModal').show();
        },

        async _saveFolderModal() {
            const name = document.getElementById('folderNameInput').value.trim();
            if (!name) { document.getElementById('folderNameInput').classList.add('is-invalid'); return; }
            document.getElementById('folderNameInput').classList.remove('is-invalid');

            try {
                if (this._folderMode === 'create') {
                    const res = await fetch('/docs/api/folders', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name, teamId: this._folderTeamId, parentFolderId: this._folderParentId })
                    });
                    if (!res.ok) throw new Error((await res.json()).error);
                } else {
                    const res = await fetch(`/docs/api/folders/${this._folderEditId}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name })
                    });
                    if (!res.ok) throw new Error((await res.json()).error);
                }
                getModal('folderModal').hide();
                window.location.reload();
            } catch (e) { showToast(e.message || 'Error.', 'danger'); }
        },

        confirmDeleteFolder(id, name) {
            document.getElementById('confirmDeleteMessage').innerHTML =
                `Delete folder <strong>${escapeHtml(name)}</strong> and all its contents?<br>
                 <small class="text-muted">This action cannot be undone.</small>`;
            const btn = document.getElementById('confirmDeleteBtn');
            btn.onclick = async () => {
                try {
                    const res = await fetch(`/docs/api/folders/${id}`, { method: 'DELETE' });
                    if (!res.ok) throw new Error((await res.json()).error);
                    getModal('confirmDeleteModal').hide();
                    if (data.currentFolderId === id) {
                        window.location.assign(getFolderDeleteRedirectUrl(id));
                        return;
                    }

                    removeFolderFromUi(id);
                    showToast('Folder deleted.');
                } catch (e) { showToast(e.message || 'Delete failed.', 'danger'); }
            };
            getModal('confirmDeleteModal').show();
        },

        // ── Chapters ─────────────────────────────────────────────

        openCreateChapterModal(folderId) {
            this._chapterMode     = 'create';
            this._chapterFolderId = folderId;
            this._chapterEditId   = null;
            document.getElementById('chapterModalTitle').textContent = 'New Chapter';
            document.getElementById('chapterTitleInput').value = '';
            document.getElementById('chapterDescInput').value  = '';
            getModal('chapterModal').show();
        },

        async openEditChapterModal(id) {
            this._chapterMode   = 'edit';
            this._chapterEditId = id;
            const titleEl = document.getElementById('chapterTitle');
            const descEl  = document.getElementById('chapterDesc');
            document.getElementById('chapterModalTitle').textContent = 'Edit Chapter';
            document.getElementById('chapterTitleInput').value = titleEl ? titleEl.textContent.trim() : '';
            document.getElementById('chapterDescInput').value  = descEl  ? descEl.textContent.trim() : '';
            getModal('chapterModal').show();
        },

        async _saveChapterModal() {
            const title = document.getElementById('chapterTitleInput').value.trim();
            const desc  = document.getElementById('chapterDescInput').value;
            if (!title) { document.getElementById('chapterTitleInput').classList.add('is-invalid'); return; }
            document.getElementById('chapterTitleInput').classList.remove('is-invalid');

            try {
                if (this._chapterMode === 'create') {
                    const res = await fetch('/docs/api/chapters', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ title, description: desc, folderId: this._chapterFolderId })
                    });
                    if (!res.ok) throw new Error((await res.json()).error);
                    const created = await res.json();
                    getModal('chapterModal').hide();
                    window.location.href = `/docs/chapter/${created.id}`;
                } else {
                    const res = await fetch(`/docs/api/chapters/${this._chapterEditId}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ title, description: desc })
                    });
                    if (!res.ok) throw new Error((await res.json()).error);
                    getModal('chapterModal').hide();
                    window.location.reload();
                }
            } catch (e) { showToast(e.message || 'Error.', 'danger'); }
        },

        confirmDeleteChapter(id, name) {
            document.getElementById('confirmDeleteMessage').innerHTML =
                `Delete chapter <strong>${escapeHtml(name)}</strong> and all its attachments?<br>
                 <small class="text-muted">This action cannot be undone.</small>`;
            const btn = document.getElementById('confirmDeleteBtn');
            btn.onclick = async () => {
                try {
                    const res = await fetch(`/docs/api/chapters/${id}`, { method: 'DELETE' });
                    if (!res.ok) throw new Error((await res.json()).error);
                    getModal('confirmDeleteModal').hide();
                    window.location.href = `/docs/folder/${data.currentFolderId}`;
                } catch (e) { showToast(e.message || 'Delete failed.', 'danger'); }
            };
            getModal('confirmDeleteModal').show();
        },

        // ── Attachments ───────────────────────────────────────────

        confirmDeleteAttachment(id, name) {
            document.getElementById('confirmDeleteMessage').innerHTML =
                `Delete file <strong>${escapeHtml(name)}</strong>?`;
            const btn = document.getElementById('confirmDeleteBtn');
            btn.onclick = async () => {
                try {
                    const res = await fetch(`/docs/api/attachments/${id}`, { method: 'DELETE' });
                    if (!res.ok) throw new Error((await res.json()).error);
                    getModal('confirmDeleteModal').hide();
                    const el = document.querySelector(`[data-attachment-id="${id}"]`);
                    if (el) el.remove();
                    showToast('File deleted.');
                    const iframe = document.getElementById('docsPdfIframe');
                    if (iframe && iframe.src) window.location.reload();
                } catch (e) { showToast(e.message || 'Delete failed.', 'danger'); }
            };
            getModal('confirmDeleteModal').show();
        },

        openRenameAttachmentModal(id, currentLabel, fileName) {
            this._attachmentEditId = id;
            const input = document.getElementById('attachmentTitleInput');
            const defaultTitle = (currentLabel || fileName || '').replace(/\.[^.]+$/, '').trim();
            input.value = defaultTitle;
            input.classList.remove('is-invalid');
            getModal('attachmentModal').show();
            setTimeout(() => input.focus(), 200);
        },

        async _saveAttachmentModal() {
            const input = document.getElementById('attachmentTitleInput');
            const title = input.value.trim();
            if (!title) {
                input.classList.add('is-invalid');
                return;
            }
            input.classList.remove('is-invalid');

            try {
                const res = await fetch(`/docs/api/attachments/${this._attachmentEditId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title })
                });
                if (!res.ok) throw new Error((await res.json()).error || 'Rename failed.');

                const attachment = await res.json();
                document.querySelectorAll(`.docs-toc-doc-row[data-attachment-id="${attachment.id}"]`).forEach(row => {
                    const titleEl = row.querySelector('.docs-toc-doc-title');
                    const actionBtn = row.querySelector('[data-action="rename-attachment"]');
                    if (titleEl) titleEl.textContent = attachment.title || attachment.file_name;
                    if (actionBtn) actionBtn.dataset.attachmentLabel = attachment.title || attachment.file_name;
                });

                getModal('attachmentModal').hide();
                showToast('PDF renamed.');
            } catch (e) {
                showToast(e.message || 'Rename failed.', 'danger');
            }
        },

        toggleUploadPanel() { toggleUploadPanel(); },

        openImageLightbox(attachmentId) {
            const gallery = document.getElementById('imageGallery');
            if (!gallery) return;
            this._lightboxImages = [...gallery.querySelectorAll('.docs-image-thumb')].map(t => ({
                id:      parseInt(t.dataset.attachmentId, 10),
                url:     t.querySelector('img').src,
                caption: t.querySelector('img').alt,
            }));
            this._lightboxIndex = this._lightboxImages.findIndex(img => img.id === attachmentId);
            if (this._lightboxIndex === -1) this._lightboxIndex = 0;
            this._updateLightbox();
            getModal('lightboxModal').show();
        },

        _updateLightbox() {
            const images = this._lightboxImages;
            const idx    = this._lightboxIndex;
            if (!images || !images.length) return;
            const { url, caption } = images[idx];
            document.getElementById('lightboxImg').src        = url;
            document.getElementById('lightboxCaption').textContent = caption;
            const counter = document.getElementById('lightboxCounter');
            if (counter) counter.textContent = images.length > 1 ? `${idx + 1} / ${images.length}` : '';
            const prevBtn = document.getElementById('lightboxPrev');
            const nextBtn = document.getElementById('lightboxNext');
            if (prevBtn) prevBtn.disabled = idx === 0;
            if (nextBtn) nextBtn.disabled = idx === images.length - 1;
        },

        navigateLightbox(delta) {
            const images = this._lightboxImages;
            if (!images || !images.length) return;
            const newIdx = this._lightboxIndex + delta;
            if (newIdx < 0 || newIdx >= images.length) return;
            this._lightboxIndex = newIdx;
            this._updateLightbox();
        },

        // ── PDF Page Management ────────────────────────────────────────────────

        openPdfPagesModal(attachmentId, label) {
            this._pdfPagesId   = attachmentId;
            this._pdfPageCount = null;

            // Title
            const titleEl = document.getElementById('pdfPagesModalTitle');
            if (titleEl) titleEl.textContent = `Manage Pages \u2013 ${label || 'PDF'}`;

            // Reset page count
            const countEl = document.getElementById('pdfPagesCount');
            if (countEl) countEl.textContent = '\u2026';

            // Reset segmented control to Insert panel
            const track = document.querySelector('.ppm-seg-track');
            if (track) track.classList.remove('is-delete');
            document.querySelectorAll('.ppm-seg-btn').forEach(b => b.classList.remove('ppm-seg-active'));
            const insertSegBtn = document.querySelector('.ppm-seg-btn[data-panel="insert"]');
            if (insertSegBtn) insertSegBtn.classList.add('ppm-seg-active');
            const panelInsert = document.getElementById('ppmPanelInsert');
            const panelDelete = document.getElementById('ppmPanelDelete');
            if (panelInsert) panelInsert.classList.remove('ppm-panel-hidden');
            if (panelDelete) panelDelete.classList.add('ppm-panel-hidden');

            // Reset inputs
            ['pdfInsertAfterPage', 'pdfDeletePages'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            const fileInput = document.getElementById('pdfInsertFileInput');
            if (fileInput) fileInput.value = '';
            const drop = document.getElementById('ppmFileDrop');
            const fileText = document.getElementById('ppmFileText');
            if (drop) drop.classList.remove('has-file', 'drag-over');
            if (fileText) fileText.innerHTML = 'Drop PDF here or <u>browse</u>';

            const statusEl = document.getElementById('pdfPagesStatus');
            if (statusEl) { statusEl.textContent = ''; statusEl.className = 'ppm-status'; }

            getModal('pdfPagesModal').show();

            // Fetch current page count
            fetch(`/docs/api/attachments/${attachmentId}/pages`)
                .then(r => r.json())
                .then(d => {
                    this._pdfPageCount = d.pageCount;
                    if (countEl) countEl.textContent = d.pageCount;
                    const maxHint = document.getElementById('pdfInsertMaxHint');
                    if (maxHint) maxHint.textContent = `(0 \u2013 ${d.pageCount})`;
                })
                .catch(() => { if (countEl) countEl.textContent = '?'; });
        },

        async _insertPdfPages() {
            const fileInput  = document.getElementById('pdfInsertFileInput');
            const afterInput = document.getElementById('pdfInsertAfterPage');
            const statusEl   = document.getElementById('pdfPagesStatus');
            const btn        = document.getElementById('pdfInsertBtn');

            if (!fileInput || !fileInput.files.length) {
                showToast('Please choose a PDF file to insert.', 'warning'); return;
            }
            const insertAfterPage = parseInt(afterInput.value, 10);
            if (isNaN(insertAfterPage) || insertAfterPage < 0) {
                showToast('Please enter a valid page position (0 = beginning).', 'warning'); return;
            }

            if (btn) btn.disabled = true;
            if (statusEl) { statusEl.textContent = 'Inserting pages\u2026'; statusEl.className = 'ppm-status ppm-status-loading'; }

            try {
                const fd = new FormData();
                fd.append('file', fileInput.files[0]);
                fd.append('insertAfterPage', insertAfterPage);

                const res = await fetch(`/docs/api/attachments/${this._pdfPagesId}/pages/insert`, { method: 'POST', body: fd });
                if (!res.ok) {
                    const message = await getApiErrorMessage(res, 'Insert failed');
                    throw new Error(message);
                }
                const result = await res.json();

                this._pdfPageCount = result.pageCount;
                const countEl = document.getElementById('pdfPagesCount');
                if (countEl) countEl.textContent = result.pageCount;
                const maxHint = document.getElementById('pdfInsertMaxHint');
                if (maxHint) maxHint.textContent = `(0 \u2013 ${result.pageCount})`;

                if (statusEl) { statusEl.textContent = `\u2713 Done \u2014 PDF now has ${result.pageCount} pages.`; statusEl.className = 'ppm-status ppm-status-success'; }

                const iframe = document.getElementById('docsPdfIframe');
                if (iframe && parseInt(iframe.dataset.attachmentId, 10) === this._pdfPagesId) {
                    iframe.src = result.fileUrl;
                }

                fileInput.value = '';
                afterInput.value = '';
                const drop = document.getElementById('ppmFileDrop');
                const fileText = document.getElementById('ppmFileText');
                if (drop) drop.classList.remove('has-file');
                if (fileText) fileText.innerHTML = 'Drop PDF here or <u>browse</u>';
                showToast('Pages inserted successfully.');
            } catch (e) {
                if (statusEl) { statusEl.textContent = e.message; statusEl.className = 'ppm-status ppm-status-error'; }
                showToast(e.message || 'Insert failed.', 'danger');
            } finally {
                if (btn) btn.disabled = false;
            }
        },

        async _deletePdfPages() {
            const pagesInput = document.getElementById('pdfDeletePages');
            const statusEl   = document.getElementById('pdfPagesStatus');
            const btn        = document.getElementById('pdfDeletePagesBtn');

            const pages = (pagesInput && pagesInput.value.trim()) || '';
            if (!pages) { showToast('Please enter page numbers to delete.', 'warning'); return; }

            if (btn) btn.disabled = true;
            if (statusEl) { statusEl.textContent = 'Deleting pages\u2026'; statusEl.className = 'ppm-status ppm-status-loading'; }

            try {
                const res = await fetch(`/docs/api/attachments/${this._pdfPagesId}/pages`, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pages }),
                });
                if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
                const result = await res.json();

                this._pdfPageCount = result.pageCount;
                const countEl = document.getElementById('pdfPagesCount');
                if (countEl) countEl.textContent = result.pageCount;
                const maxHint = document.getElementById('pdfInsertMaxHint');
                if (maxHint) maxHint.textContent = `(0 \u2013 ${result.pageCount})`;

                if (statusEl) { statusEl.textContent = `\u2713 Done \u2014 PDF now has ${result.pageCount} pages.`; statusEl.className = 'ppm-status ppm-status-success'; }

                const iframe = document.getElementById('docsPdfIframe');
                if (iframe && parseInt(iframe.dataset.attachmentId, 10) === this._pdfPagesId) {
                    iframe.src = result.fileUrl;
                }

                pagesInput.value = '';
                showToast('Pages deleted successfully.');
            } catch (e) {
                if (statusEl) { statusEl.textContent = e.message; statusEl.className = 'ppm-status ppm-status-error'; }
                showToast(e.message || 'Delete failed.', 'danger');
            } finally {
                if (btn) btn.disabled = false;
            }
        },
    };

    window.docsUI = docsUI;

    // ── Modal save button wiring ──────────────────────────────────────────────

    function initModalButtons() {
        const folderSave = document.getElementById('folderModalSave');
        if (folderSave) folderSave.addEventListener('click', () => docsUI._saveFolderModal());

        const folderInput = document.getElementById('folderNameInput');
        if (folderInput) folderInput.addEventListener('keydown', e => { if (e.key === 'Enter') docsUI._saveFolderModal(); });

        const chapterSave = document.getElementById('chapterModalSave');
        if (chapterSave) chapterSave.addEventListener('click', () => docsUI._saveChapterModal());

        const attachmentSave = document.getElementById('attachmentModalSave');
        if (attachmentSave) attachmentSave.addEventListener('click', () => docsUI._saveAttachmentModal());

        const attachmentInput = document.getElementById('attachmentTitleInput');
        if (attachmentInput) attachmentInput.addEventListener('keydown', e => { if (e.key === 'Enter') docsUI._saveAttachmentModal(); });

        // PDF page management
        const pdfInsertBtn = document.getElementById('pdfInsertBtn');
        if (pdfInsertBtn) pdfInsertBtn.addEventListener('click', () => docsUI._insertPdfPages());

        const pdfDeletePagesBtn = document.getElementById('pdfDeletePagesBtn');
        if (pdfDeletePagesBtn) pdfDeletePagesBtn.addEventListener('click', () => docsUI._deletePdfPages());

        // Segmented control (Insert / Delete)
        document.querySelectorAll('.ppm-seg-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.panel;
                const track  = document.querySelector('.ppm-seg-track');
                document.querySelectorAll('.ppm-seg-btn').forEach(b => b.classList.remove('ppm-seg-active'));
                btn.classList.add('ppm-seg-active');
                if (track) track.classList.toggle('is-delete', target === 'delete');
                const panelInsert = document.getElementById('ppmPanelInsert');
                const panelDelete = document.getElementById('ppmPanelDelete');
                if (panelInsert) panelInsert.classList.toggle('ppm-panel-hidden', target !== 'insert');
                if (panelDelete) panelDelete.classList.toggle('ppm-panel-hidden', target !== 'delete');
                // Clear status when switching tabs
                const statusEl = document.getElementById('pdfPagesStatus');
                if (statusEl) { statusEl.textContent = ''; statusEl.className = 'ppm-status'; }
            });
        });

        // File drop zone: update label on file pick
        const pdfFileInput = document.getElementById('pdfInsertFileInput');
        if (pdfFileInput) {
            pdfFileInput.addEventListener('change', () => {
                const drop = document.getElementById('ppmFileDrop');
                const fileText = document.getElementById('ppmFileText');
                if (pdfFileInput.files.length) {
                    if (drop) drop.classList.add('has-file');
                    if (fileText) fileText.textContent = pdfFileInput.files[0].name;
                } else {
                    if (drop) drop.classList.remove('has-file');
                    if (fileText) fileText.innerHTML = 'Drop PDF here or <u>browse</u>';
                }
            });
        }

        // Lightbox prev / next buttons
        const prevBtn = document.getElementById('lightboxPrev');
        const nextBtn = document.getElementById('lightboxNext');
        if (prevBtn) prevBtn.addEventListener('click', () => docsUI.navigateLightbox(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => docsUI.navigateLightbox(1));

        // Lightbox keyboard navigation (← →)
        document.addEventListener('keydown', (e) => {
            const lightboxEl = document.getElementById('lightboxModal');
            if (!lightboxEl || !lightboxEl.classList.contains('show')) return;
            if (e.key === 'ArrowLeft')  { e.preventDefault(); docsUI.navigateLightbox(-1); }
            if (e.key === 'ArrowRight') { e.preventDefault(); docsUI.navigateLightbox(1);  }
        });
    }

    // ── Image gallery drag-to-reorder ─────────────────────────────────────────

    async function persistImageOrder(gallery) {
        const items = [...gallery.querySelectorAll('.docs-image-thumb')].map((t, i) => ({
            id:         parseInt(t.dataset.attachmentId, 10),
            sort_order: i,
        }));
        try {
            const res = await fetch('/docs/api/attachments/reorder', {
                method:  'PUT',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ items }),
            });
            if (!res.ok) throw new Error('Reorder failed');
        } catch (_) {
            showToast('Failed to save new order.', 'danger');
        }
    }

    function initImageReorder() {
        const gallery = document.getElementById('imageGallery');
        if (!gallery) return;

        let dragSrc = null;

        gallery.addEventListener('dragstart', (e) => {
            dragSrc = e.target.closest('.docs-image-thumb');
            if (!dragSrc) return;
            e.dataTransfer.effectAllowed = 'move';
            // Delay class add so the drag ghost looks normal
            requestAnimationFrame(() => dragSrc.classList.add('docs-drag-active'));
        });

        gallery.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const target = e.target.closest('.docs-image-thumb');
            if (!target || target === dragSrc) return;
            gallery.querySelectorAll('.docs-image-thumb').forEach(t =>
                t.classList.remove('docs-drop-before', 'docs-drop-after')
            );
            const rect = target.getBoundingClientRect();
            target.classList.add(e.clientX < rect.left + rect.width / 2 ? 'docs-drop-before' : 'docs-drop-after');
        });

        gallery.addEventListener('dragleave', (e) => {
            if (!gallery.contains(e.relatedTarget)) {
                gallery.querySelectorAll('.docs-image-thumb').forEach(t =>
                    t.classList.remove('docs-drop-before', 'docs-drop-after')
                );
            }
        });

        gallery.addEventListener('dragend', () => {
            if (dragSrc) dragSrc.classList.remove('docs-drag-active');
            gallery.querySelectorAll('.docs-image-thumb').forEach(t =>
                t.classList.remove('docs-drop-before', 'docs-drop-after')
            );
            dragSrc = null;
        });

        gallery.addEventListener('drop', async (e) => {
            e.preventDefault();
            const target = e.target.closest('.docs-image-thumb');
            if (!target || target === dragSrc || !dragSrc) return;
            gallery.querySelectorAll('.docs-image-thumb').forEach(t =>
                t.classList.remove('docs-drop-before', 'docs-drop-after')
            );
            const rect = target.getBoundingClientRect();
            if (e.clientX < rect.left + rect.width / 2) {
                gallery.insertBefore(dragSrc, target);
            } else {
                target.after(dragSrc);
            }
            dragSrc.classList.remove('docs-drag-active');
            dragSrc = null;
            await persistImageOrder(gallery);
        });
    }

    // ── File upload (two-step: stage → title → upload) ────────────────────────

    function initUpload() {
        const zone       = document.getElementById('uploadZone');
        const input      = document.getElementById('fileUploadInput');
        const progress   = document.getElementById('uploadProgress');
        const staged     = document.getElementById('uploadStaged');
        const stagedList = document.getElementById('uploadStagedList');
        const stagedBtn  = document.getElementById('uploadStagedBtn');
        if (!zone || !input) return;

        const chapterId = data.chapterId;
        if (!chapterId) return;

        let pendingFiles = [];

        zone.addEventListener('click', (e) => {
            if (!e.target.closest('label') && e.target !== input) input.click();
        });
        zone.addEventListener('dragover',  (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
            stageFiles(Array.from(e.dataTransfer.files));
        });
        input.addEventListener('change', () => {
            if (input.files.length) stageFiles(Array.from(input.files));
            input.value = '';
        });

        function stageFiles(files) {
            files.forEach(file => {
                const uid  = `sf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                const stem = file.name.replace(/\.[^.]+$/, '');
                pendingFiles.push({ uid, file });

                const isPdf  = file.name.toLowerCase().endsWith('.pdf');
                const fileIco = isPdf
                    ? '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#dc3545" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>'
                    : '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#6c757d" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>';

                const item = document.createElement('div');
                item.className = 'docs-staged-item';
                item.dataset.fileUid = uid;
                item.innerHTML = `
                    <div class="docs-staged-filename" title="${escapeHtml(file.name)}">
                        ${fileIco}
                        <span class="text-truncate">${escapeHtml(file.name)}</span>
                    </div>
                    <input type="text" class="form-control form-control-sm docs-staged-title"
                           placeholder="Document title (used for search)" value="${escapeHtml(stem)}" maxlength="300">
                    <button class="btn btn-xs btn-icon text-danger docs-staged-remove" title="Remove">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>`;

                item.querySelector('.docs-staged-remove').addEventListener('click', () => {
                    pendingFiles = pendingFiles.filter(pf => pf.uid !== uid);
                    item.remove();
                    updateStagedUI();
                });

                stagedList.appendChild(item);
            });
            updateStagedUI();
        }

        function updateStagedUI() {
            const n = pendingFiles.length;
            if (staged)  staged.style.display = n > 0 ? 'block' : 'none';
            const countEl = document.getElementById('uploadStagedCount');
            if (countEl) countEl.textContent = n === 1 ? '1 file ready' : `${n} files ready`;
        }

        if (stagedBtn) stagedBtn.addEventListener('click', uploadPending);

        async function uploadPending() {
            if (!pendingFiles.length) return;
            stagedBtn.disabled = true;

            for (const { uid, file } of [...pendingFiles]) {
                const itemEl     = stagedList.querySelector(`[data-file-uid="${uid}"]`);
                const titleInput = itemEl && itemEl.querySelector('.docs-staged-title');
                const title      = titleInput ? titleInput.value.trim() : '';

                const progressItem = document.createElement('div');
                progressItem.className = 'docs-upload-item';
                const statusId = `us-${Date.now()}`;
                progressItem.innerHTML = `
                    <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(file.name)}</span>
                    <span class="text-muted" id="${statusId}">Uploading…</span>`;
                progress.appendChild(progressItem);
                const statusEl = document.getElementById(statusId);

                try {
                    const fd = new FormData();
                    fd.append('file', file);
                    fd.append('chapterId', chapterId);
                    if (title) fd.append('title', title);

                    const res = await fetch('/docs/api/attachments', { method: 'POST', body: fd });
                    if (!res.ok) {
                        const message = await getApiErrorMessage(res, 'Upload failed');
                        throw new Error(message);
                    }

                    const attachment = await res.json();
                    statusEl.textContent = '✓ Done';
                    statusEl.className   = 'text-success';

                    pendingFiles = pendingFiles.filter(pf => pf.uid !== uid);
                    if (itemEl) itemEl.remove();
                    updateStagedUI();

                    injectAttachment(attachment);
                    setTimeout(() => progressItem.remove(), 2000);
                } catch (e) {
                    statusEl.textContent = '✗ ' + e.message;
                    statusEl.className   = 'text-danger';
                }
            }
            stagedBtn.disabled = false;
        }
    }

    // ── Inject newly-uploaded attachment into DOM ─────────────────────────────

    function injectAttachment(att) {
        const label = att.title || att.file_name;

        if (att.file_type === 'image') {
            let gallery = document.getElementById('imageGallery');
            if (!gallery) {
                const section = document.createElement('div');
                section.className = 'docs-attachments-section';
                section.innerHTML = `
                    <div class="docs-section-label">
                        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                        Images
                    </div>
                    <div class="docs-image-gallery" id="imageGallery"></div>`;
                const uploadPanel = document.getElementById('docsUploadPanel');
                if (uploadPanel) uploadPanel.parentNode.insertBefore(section, uploadPanel);
                gallery = document.getElementById('imageGallery');
            }
            if (gallery) {
                const thumb = document.createElement('div');
                thumb.className = 'docs-image-thumb';
                thumb.dataset.attachmentId = att.id;
                thumb.setAttribute('draggable', 'true');
                thumb.innerHTML = `
                    <img src="${att.file_url}" alt="${escapeHtml(label)}"
                         onclick="docsUI.openImageLightbox(${att.id})">
                    <button class="docs-image-delete" title="Delete"
                            onclick="docsUI.confirmDeleteAttachment(${att.id},'${escapeHtml(att.file_name)}')">
                        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>`;
                gallery.appendChild(thumb);
            }
        } else {
            // PDF — inject viewer with bare iframe
            let viewer = document.getElementById('docsPdfViewer');
            if (!viewer) {
                const noContent = document.getElementById('docsNoContent');
                viewer = document.createElement('div');
                viewer.id = 'docsPdfViewer';
                viewer.className = 'docs-pdf-viewer';
                viewer.innerHTML = `<iframe id="docsPdfIframe" src="${att.file_url}" data-attachment-id="${att.id}" class="docs-pdf-iframe" title="${escapeHtml(label)}"></iframe>`;
                if (noContent) {
                    noContent.replaceWith(viewer);
                } else {
                    const uploadPanel = document.getElementById('docsUploadPanel');
                    if (uploadPanel) uploadPanel.parentNode.insertBefore(viewer, uploadPanel);
                }
            } else {
                // Already have a viewer — reload to show new PDF in ToC
                setTimeout(() => window.location.reload(), 800);
            }
        }

        if (window.feather) feather.replace();
    }

    // ── Breadcrumb ────────────────────────────────────────────────────────────

    function setBreadcrumbFromData() {
        const bc = document.getElementById('topbar-breadcrumb');
        if (!bc || !data.breadcrumbs || !data.breadcrumbs.length) return;
        const items = [{ label: 'Documents', href: '/docs' }, ...data.breadcrumbs];
        bc.innerHTML = items.map((item, i) => {
            const sep = i > 0 ? '<span class="bc-sep">›</span>' : '';
            const cls = i === items.length - 1 ? 'bc-current' : 'bc-muted';
            return `${sep}<a href="${item.href}" class="${cls}">${escapeHtml(item.label)}</a>`;
        }).join('');
    }

    // ── Init ──────────────────────────────────────────────────────────────────

    document.addEventListener('DOMContentLoaded', () => {
        initTree();
        initTreePanelToggle();
        initSearch();
        initChapterToc();
        initModalButtons();
        initUpload();
        initImageReorder();
        setBreadcrumbFromData();
        if (window.feather) {
            // Remove invalid data-feather attributes before replacing to prevent
            // one NULL/unknown icon name from aborting the entire replace call.
            document.querySelectorAll('[data-feather]').forEach(el => {
                const name = el.getAttribute('data-feather');
                if (!name || !feather.icons[name]) el.removeAttribute('data-feather');
            });
            feather.replace();
        }
    });

})();
