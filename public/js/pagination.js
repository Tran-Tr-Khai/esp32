function createPageItem(page, currentPage) {
    return `<li class="page-item ${page == currentPage ? 'active' : ''}">
        <a class="page-link" href="#" data-page="${page}">${page}</a>
    </li>`;
}

function createPageNumber(pageId, currentPage, totalPages) {
    const pagination = $("#" + pageId); // Ensure #pagination exists
    pagination.empty();

    // Previous Button
    if (currentPage > 1) {
        pagination.append(`<li class="page-item">
            <a class="page-link" href="#" data-page="${currentPage - 1}">&laquo;</a>
        </li>`);
    }

    // First Page
    pagination.append(createPageItem(1, currentPage));

    // Left Ellipsis (if needed)
    if (currentPage > 4) {
        pagination.append(`<li class="page-item disabled"><span class="page-link">...</span></li>`);
    }

    // Page Numbers Around Current
    const startPage = Math.max(2, currentPage - 2);
    const endPage = Math.min(totalPages - 1, currentPage + 2);

    for (let i = startPage; i <= endPage; i++) {
        pagination.append(createPageItem(i, currentPage));
    }

    // Right Ellipsis (if needed)
    if (currentPage < totalPages - 3) {
        pagination.append(`<li class="page-item disabled"><span class="page-link">...</span></li>`);
    }

    // Last Page
    if (totalPages > 1) {
        pagination.append(createPageItem(totalPages, currentPage));
    }

    // Next Button
    if (currentPage < totalPages) {
        pagination.append(`<li class="page-item">
       <a class="page-link" href="#" data-page="${currentPage + 1}">&raquo;</a>
       </li>`);
    }

    if (totalPages > 1) {
        pagination.append(`
            <li class="page-item pagination-jump">
                <input
                    type="number"
                    id="gotoPage"
                    min="1"
                    max="${totalPages}"
                    class="form-control pagination-jump-input"
                    placeholder="Go to page"
                    aria-label="Go to page"
                    inputmode="numeric"
                >
            </li>
        `);
    }
}
