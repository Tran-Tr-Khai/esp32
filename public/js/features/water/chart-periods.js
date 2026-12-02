export function dailyCategories(year, month) {
    const days = new Date(year, month, 0).getDate();
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    return Array.from(
        { length: days },
        (_, index) => `${prefix}-${String(index + 1).padStart(2, '0')}`
    );
}

export function monthlyCategories(year) {
    return Array.from(
        { length: 12 },
        (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`
    );
}
