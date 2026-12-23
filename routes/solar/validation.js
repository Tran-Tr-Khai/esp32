function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const validators = {
    date: validDate,
    year: (value) => /^\d{4}$/.test(value) && Number(value) >= 2000 && Number(value) <= 2100,
    month: (value) => /^(0?[1-9]|1[0-2])$/.test(value),
    yearMonth: (value) => validators.year(value.slice(0, 4)) && validDate(`${value}-01`),
    mode: (value) => ['daily', 'monthly'].includes(value)
};

export function validateSolarQuery(req, res, next) {
    for (const [key, validate] of Object.entries(validators)) {
        const value = req.query[key];
        if (value !== undefined && (typeof value !== 'string' || !validate(value))) {
            return res.status(400).json({ success: false, message: `Invalid ${key}` });
        }
    }
    next();
}
