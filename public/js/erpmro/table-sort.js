(() => {
    document.querySelectorAll('[data-sortable-table]').forEach((table) => {
        const body = table.tBodies[0];
        const buttons = [...table.querySelectorAll('[data-sort-key]')];
        if (!body || !buttons.length) return;

        const rows = [...body.rows];
        const initialOrder = new Map(rows.map((row, index) => [row, index]));
        const defaultButton =
            buttons.find((button) => button.dataset.sortKey === table.dataset.sortDefaultKey) ||
            buttons[0];
        let sortKey = defaultButton.dataset.sortKey;
        let sortDirection = directionFor(defaultButton);

        function directionFor(button) {
            if (button.dataset.sortDefaultDirection === 'asc') return 1;
            if (button.dataset.sortDefaultDirection === 'desc') return -1;
            return button.dataset.sortType === 'number' ? -1 : 1;
        }

        function valueFor(row, button) {
            const cell = row.cells[Number(button.dataset.sortColumn)];
            const raw = cell?.dataset.sortValue ?? cell?.textContent.trim() ?? '';
            if (raw === '') return null;
            if (button.dataset.sortType === 'number') {
                const value = Number(raw);
                return Number.isFinite(value) ? value : null;
            }
            return String(raw);
        }

        function compareValues(left, right, button) {
            if (left == null || right == null) {
                if (left == null && right != null) return 1;
                if (left != null && right == null) return -1;
                return 0;
            }
            if (button.dataset.sortType === 'number') return left - right;
            return left.localeCompare(right, 'vi', {
                numeric: true,
                sensitivity: 'base'
            });
        }

        function updateSort() {
            const activeButton = buttons.find((button) => button.dataset.sortKey === sortKey);
            if (!activeButton) return;

            [...body.rows]
                .sort((left, right) => {
                    const leftValue = valueFor(left, activeButton);
                    const rightValue = valueFor(right, activeButton);
                    if (leftValue == null || rightValue == null) {
                        if (leftValue == null && rightValue != null) return 1;
                        if (leftValue != null && rightValue == null) return -1;
                    }
                    const comparison =
                        compareValues(leftValue, rightValue, activeButton) * sortDirection;
                    return comparison || initialOrder.get(left) - initialOrder.get(right);
                })
                .forEach((row, index) => {
                    body.append(row);
                    const rank = row.querySelector('[data-sort-rank]');
                    if (rank) rank.textContent = String(index + 1);
                });

            buttons.forEach((button) => {
                const active = button === activeButton;
                const header = button.closest('th');
                header?.setAttribute(
                    'aria-sort',
                    active ? (sortDirection < 0 ? 'descending' : 'ascending') : 'none'
                );
                const indicator = button.querySelector('[data-sort-indicator]');
                if (indicator)
                    indicator.textContent = active ? (sortDirection < 0 ? '▼' : '▲') : '↕';
            });
        }

        buttons.forEach((button) => {
            button.addEventListener('click', () => {
                if (button.dataset.sortKey === sortKey) sortDirection *= -1;
                else {
                    sortKey = button.dataset.sortKey;
                    sortDirection = directionFor(button);
                }
                updateSort();
            });
        });

        updateSort();
    });
})();
