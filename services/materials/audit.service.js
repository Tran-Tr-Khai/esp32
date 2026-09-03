import * as auditModel from '../../models/materials/audit-log.model.js';
export async function log(request, data) {
    if (!data.userId) return;
    return auditModel.create(request, data);
}
