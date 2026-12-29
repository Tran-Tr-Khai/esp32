import { createDomainError } from './domain-error.js';

export function checklistNote(input, step, scheduled, today) {
    const value = Object.hasOwn(input, 'note') ? input.note : undefined;
    const note = typeof value === 'string' ? value.trim() : '';
    if (scheduled < today && !note)
        throw createDomainError('Vui lòng ghi rõ lý do quá hạn.');
    const saved = value === undefined ? String(step.note || '').trim() : note;
    if (saved.length > 1000)
        throw createDomainError('Ghi chú checklist không được quá 1000 ký tự.');
    return saved;
}
