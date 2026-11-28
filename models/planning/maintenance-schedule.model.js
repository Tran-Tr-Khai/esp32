import { query, withTransaction } from '../../utils/postgres.js';

export const MAX_CHECKLIST_EVIDENCE_PER_ITEM = 5;
export const MAX_CHECKLIST_EVIDENCE_SIZE_BYTES = 10 * 1024 * 1024;

const MONTH_STEPS = {
    monthly: 1,
    quarterly: 3,
    semiannual: 6,
    annual: 12
};

/** Chuyển giá trị ngày thành số ngày UTC để so sánh lịch lặp. */
function dayNumber(value) {
    const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
    return Date.UTC(year, month - 1, day) / 86400000;
}

/** Chuyển năm và tháng thành chỉ số liên tục để tính chu kỳ tháng. */
function monthIndex(value) {
    const [year, month] = String(value).slice(0, 10).split('-').map(Number);
    return year * 12 + month - 1;
}

/** Kiểm tra một ngày có trùng với chu kỳ của kế hoạch hay không. */
function matchesFrequency(plan, date) {
    const start = String(plan.start_date).slice(0, 10);
    const target = String(date).slice(0, 10);
    if (target < start || (plan.end_date && target > String(plan.end_date).slice(0, 10))) return false;

    const interval = Math.max(1, Number(plan.interval_count) || 1);
    if (plan.frequency === 'daily') {
        return (dayNumber(target) - dayNumber(start)) % interval === 0;
    }
    if (plan.frequency === 'weekly') {
        const days = dayNumber(target) - dayNumber(start);
        return days >= 0 && days % (7 * interval) === 0;
    }

    const monthStep = MONTH_STEPS[plan.frequency];
    if (!monthStep) return false;
    const months = monthIndex(target) - monthIndex(start);
    if (months < 0 || months % (monthStep * interval) !== 0) return false;

    const [year, month] = target.split('-').map(Number);
    const targetDay = Number(target.slice(8, 10));
    const startDay = Number(start.slice(8, 10));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return targetDay === Math.min(startDay, lastDay);
}

/** Cộng số ngày vào ngày ISO mà không phụ thuộc múi giờ máy chủ. */
function dateAtOffset(value, offset) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

/** Tính ngày bắt đầu và kết thúc cho chế độ xem ngày, tuần hoặc tháng. */
export function dateRangeForPeriod(value, period = 'day') {
    const anchor = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    let start = new Date(anchor);
    let end = new Date(anchor);
    if (period === 'week') {
        const mondayOffset = (anchor.getUTCDay() + 6) % 7;
        start.setUTCDate(start.getUTCDate() - mondayOffset);
        end = new Date(start);
        end.setUTCDate(end.getUTCDate() + 6);
    } else if (period === 'month') {
        start = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
        end = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
    }
    return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10)
    };
}

/** Lấy thiết bị đang hoạt động cùng vị trí và các team liên quan. */
export async function listAssets() {
    const result = await query(`
        SELECT m.id, m.code, m.name, m.model, m.storage_location,
               w.name AS workshop_name,
               COALESCE(teams.items, '[]'::json) AS teams
        FROM materials.machines m
        JOIN materials.workshops w ON w.id = m.workshop_id
        LEFT JOIN LATERAL (
            SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.name) AS items
            FROM materials.machine_teams mt
            JOIN materials.teams t ON t.id = mt.team_id
            WHERE mt.machine_id = m.id
        ) teams ON TRUE
        WHERE COALESCE(m.status, 'Active') = 'Active'
        ORDER BY w.name, m.name
    `);
    return result.rows;
}

/** Lấy danh sách team bảo trì. */
export async function listTeams() {
    const result = await query('SELECT id, name FROM materials.teams ORDER BY name');
    return result.rows;
}

/** Gợi ý các tên đã được sử dụng trong kế hoạch bảo trì. */
export async function listTechnicians() {
    const result = await query(`
        SELECT DISTINCT SUBSTRING(assignee_id FROM 6) AS name
        FROM planning.maintenance_plans
        WHERE assignee_id LIKE 'name:%' AND LENGTH(TRIM(SUBSTRING(assignee_id FROM 6))) > 0
        ORDER BY name
    `);
    return result.rows;
}

/** Lấy kế hoạch bảo trì định kỳ cùng thông tin thiết bị và phân công. */
export async function listPlans() {
    const result = await query(`
        SELECT p.id, p.machine_id, m.code AS machine_code, m.name AS machine_name,
               w.name AS workshop_name, p.name, p.frequency, p.interval_count,
               p.start_date::text AS start_date, p.end_date::text AS end_date, p.team_id, team.name AS team_name,
               p.assignee_id,
               COALESCE(CASE WHEN p.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(p.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, 'Unassigned') AS assignee_name,
               p.is_active, p.instructions, p.updated_at,
               COUNT(step.id)::int AS step_count
        FROM planning.maintenance_plans p
        LEFT JOIN materials.machines m ON m.id = p.machine_id
        LEFT JOIN materials.workshops w ON w.id = m.workshop_id
        JOIN materials.teams team ON team.id = p.team_id
        LEFT JOIN auth.accounts account ON account.id::text = p.assignee_id
        LEFT JOIN planning.maintenance_plan_checklist_items step ON step.plan_id = p.id
        GROUP BY p.id, m.id, w.name, team.name, account.display_name, account.username
        ORDER BY p.is_active DESC, w.name, m.name, p.name
    `);
    return result.rows;
}

/** Lấy một kế hoạch cùng checklist chuẩn của kế hoạch đó. */
export async function getPlan(id) {
    const [plan, steps] = await Promise.all([
        query(`
            SELECT p.*, p.start_date::text AS start_date, p.end_date::text AS end_date, m.code AS machine_code, m.name AS machine_name,
                   team.name AS team_name,
                   COALESCE(CASE WHEN p.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(p.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, '') AS assignee_name
            FROM planning.maintenance_plans p
            LEFT JOIN materials.machines m ON m.id = p.machine_id
            JOIN materials.teams team ON team.id = p.team_id
            LEFT JOIN auth.accounts account ON account.id::text = p.assignee_id
            WHERE p.id = $1
        `, [id]),
        query(`
            SELECT id, title, instruction, is_required, response_type, unit
            FROM planning.maintenance_plan_checklist_items
            WHERE plan_id = $1 ORDER BY position
        `, [id])
    ]);
    return plan.rows[0] ? { ...plan.rows[0], steps: steps.rows } : null;
}

/** Lấy công việc bảo trì trong khoảng ngày và áp dụng bộ lọc được cung cấp. */
export async function listOccurrences(startDate, endDate, today, filters = {}) {
    const values = [startDate, endDate, today];
    const clauses = filters.status === 'overdue'
        ? ["o.status IN ('scheduled', 'in_progress') AND o.due_date < $3::date"]
        : ['o.due_date BETWEEN $1::date AND $2::date'];
    if (filters.teamId) {
        values.push(filters.teamId);
        clauses.push(`o.team_id = $${values.length}`);
    }
    if (filters.status === 'overdue') {
        // The overdue condition is already applied above and spans earlier due dates.
    } else if (filters.status) {
        values.push(filters.status);
        clauses.push(`o.status = $${values.length}`);
    }
    const result = await query(`
        SELECT o.id, o.plan_id, o.machine_id, o.due_date::text AS due_date, o.status, o.completed_late,
               o.started_at, o.completed_at, o.completed_by, o.skip_reason,
               p.name AS plan_name, p.frequency, p.interval_count,
               m.code AS machine_code, m.name AS machine_name, w.name AS workshop_name,
               team.name AS team_name,
               COALESCE(CASE WHEN o.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(o.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, 'Unassigned') AS assignee_name,
               COUNT(step.id)::int AS step_count,
               COUNT(step.id) FILTER (WHERE step.result <> 'pending')::int AS completed_step_count,
               COUNT(step.id) FILTER (WHERE step.result = 'fail')::int AS failed_step_count,
               COALESCE(json_agg(json_build_object(
                   'id', step.id,
                   'title', step.title,
                   'instruction', step.instruction,
                   'required', step.is_required,
                   'responseType', step.response_type,
                   'unit', step.unit,
                   'result', step.result,
                   'measuredValue', step.measured_value,
                   'note', step.note,
                   'evidence', COALESCE((
                       SELECT json_agg(json_build_object(
                           'id', evidence.id,
                           'file_name', evidence.file_name,
                           'file_url', evidence.file_url,
                           'file_size', evidence.file_size,
                           'content_type', evidence.content_type,
                           'uploaded_at', evidence.uploaded_at
                       ) ORDER BY evidence.uploaded_at, evidence.id)
                       FROM planning.maintenance_job_checklist_evidence evidence
                       WHERE evidence.checklist_item_id = step.id
                   ), '[]'::json)
               ) ORDER BY step.position) FILTER (WHERE step.id IS NOT NULL), '[]'::json) AS steps,
               CASE WHEN o.completed_late THEN 'completed_late'
                    WHEN o.status IN ('scheduled', 'in_progress') AND o.due_date < $3::date
                    THEN 'overdue' ELSE o.status END AS display_status
        FROM planning.maintenance_jobs o
        JOIN planning.maintenance_plans p ON p.id = o.plan_id
        LEFT JOIN materials.machines m ON m.id = o.machine_id
        LEFT JOIN materials.workshops w ON w.id = m.workshop_id
        JOIN materials.teams team ON team.id = o.team_id
        LEFT JOIN auth.accounts account ON account.id::text = o.assignee_id
        LEFT JOIN planning.maintenance_job_checklist_items step ON step.job_id = o.id
        WHERE ${clauses.join(' AND ')}
        GROUP BY o.id, p.name, p.frequency, p.interval_count, m.code, m.name,
                 w.name, team.name, account.display_name, account.username
        ORDER BY CASE o.status WHEN 'in_progress' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                 team.name, m.name, p.name
    `, values);
    return result.rows;
}

/** Gắn ảnh bằng chứng vào đúng mục checklist trong công việc bảo trì. */
export async function addChecklistEvidence(jobId, stepId, evidence, userId, options = {}) {
    return withTransaction(async (client) => {
        const item = await client.query(`
            SELECT checklist_item.id, job.due_date::text AS due_date, job.status
            FROM planning.maintenance_job_checklist_items checklist_item
            JOIN planning.maintenance_jobs job ON job.id = checklist_item.job_id
            WHERE job.id = $1 AND checklist_item.id = $2
            FOR UPDATE OF job, checklist_item
        `, [jobId, stepId]);
        if (!item.rowCount) return null;
        assertOccurrenceEditable(item.rows[0], options, 'Adding or removing checklist photos');

        const count = await client.query(`
            SELECT COUNT(*)::int AS total
            FROM planning.maintenance_job_checklist_evidence
            WHERE checklist_item_id = $1
        `, [stepId]);
        if (Number(count.rows[0].total) >= MAX_CHECKLIST_EVIDENCE_PER_ITEM) {
            const error = new Error(`Each checklist item can have up to ${MAX_CHECKLIST_EVIDENCE_PER_ITEM} photos.`);
            error.code = 'EVIDENCE_LIMIT';
            throw error;
        }

        const result = await client.query(`
            INSERT INTO planning.maintenance_job_checklist_evidence
                (checklist_item_id, file_name, file_url, object_key, content_type, file_size, uploaded_by)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id, file_name, file_url, file_size, content_type, uploaded_at
        `, [stepId, evidence.fileName, evidence.fileUrl, evidence.objectKey,
            evidence.contentType, evidence.fileSize, String(userId)]);
        return result.rows[0] || null;
    });
}

/** Xóa ảnh bằng chứng nếu ảnh thuộc đúng mục checklist và công việc được yêu cầu. */
export async function deleteChecklistEvidence(jobId, stepId, evidenceId, options = {}) {
    return withTransaction(async (client) => {
        const job = await client.query(`
            SELECT due_date::text AS due_date, status
            FROM planning.maintenance_jobs
            WHERE id = $1
            FOR UPDATE
        `, [jobId]);
        if (!job.rowCount) return null;
        assertOccurrenceEditable(job.rows[0], options, 'Adding or removing checklist photos');
        const result = await client.query(`
            DELETE FROM planning.maintenance_job_checklist_evidence evidence
            USING planning.maintenance_job_checklist_items checklist_item
            WHERE evidence.id = $3
              AND evidence.checklist_item_id = checklist_item.id
              AND checklist_item.id = $2
              AND checklist_item.job_id = $1
            RETURNING evidence.object_key
        `, [jobId, stepId, evidenceId]);
        return result.rows[0]?.object_key || null;
    });
}

/** Từ chối sửa occurrence quá hạn ngoài luồng ghi nhận hoàn thành muộn. */
function assertOccurrenceEditable(occurrence, options, action) {
    const dueDate = String(occurrence.due_date).slice(0, 10);
    const isPastDue = Boolean(options.today && dueDate < options.today);
    if (!isPastDue) {
        if (options.lateCompletion) {
            const error = new Error('Late completion can only be recorded for a past-due maintenance visit.');
            error.code = 'INVALID_INPUT';
            throw error;
        }
        return;
    }
    if (['completed', 'skipped'].includes(occurrence.status)) {
        const error = new Error('This past maintenance visit is closed and cannot be changed.');
        error.code = 'INVALID_INPUT';
        throw error;
    }
    if (!options.lateCompletion) {
        const error = new Error(`${action} is locked after the due date. Use Record late completion to record work done late.`);
        error.code = 'INVALID_INPUT';
        throw error;
    }
}

/** Tạo công việc còn thiếu trong khoảng ngày và sao chép checklist chuẩn. */
export async function ensureOccurrencesBetween(startDate, endDate, userId) {
    const result = await query(`
        SELECT p.id, p.machine_id, p.team_id, p.assignee_id, p.start_date::text AS start_date,
               p.end_date::text AS end_date, p.frequency, p.interval_count
        FROM planning.maintenance_plans p
        WHERE p.is_active AND p.start_date <= $2::date
          AND (p.end_date IS NULL OR p.end_date >= $1::date)
    `, [startDate, endDate]);
    if (!result.rows.length) return;

    const candidates = [];
    for (const plan of result.rows) {
        for (let offset = 0; ; offset += 1) {
            const date = dateAtOffset(startDate, offset);
            if (date > endDate) break;
            if (matchesFrequency(plan, date)) candidates.push({ ...plan, date });
        }
    }
    if (!candidates.length) return;

    await query(`
        WITH candidates AS (
            SELECT * FROM unnest($1::bigint[], $2::date[], $3::int[], $4::text[])
                AS row(plan_id, due_date, team_id, assignee_id)
        ), inserted AS (
            INSERT INTO planning.maintenance_jobs
                (plan_id, machine_id, due_date, team_id, assignee_id, status, created_by)
            SELECT candidate.plan_id, plan.machine_id, candidate.due_date,
                   candidate.team_id, candidate.assignee_id, 'scheduled', $5
            FROM candidates candidate
            JOIN planning.maintenance_plans plan ON plan.id = candidate.plan_id
            ON CONFLICT (plan_id, due_date) DO NOTHING
            RETURNING id, plan_id
        )
        INSERT INTO planning.maintenance_job_checklist_items
            (job_id, plan_checklist_item_id, position, title, instruction,
             is_required, response_type, unit)
        SELECT inserted.id, source.id, source.position, source.title,
               source.instruction, source.is_required, source.response_type, source.unit
        FROM inserted
        JOIN planning.maintenance_plan_checklist_items source ON source.plan_id = inserted.plan_id
    `, [
        candidates.map((item) => item.id),
        candidates.map((item) => item.date),
        candidates.map((item) => item.team_id),
        candidates.map((item) => item.assignee_id),
        String(userId)
    ]);
}

/** Tạo hoặc cập nhật kế hoạch và các mục checklist chuẩn trong một giao dịch. */
export async function savePlan(input, userId, id = null) {
    return withTransaction(async (client) => {
        let plan;
        if (id) {
            await client.query(`
                DELETE FROM planning.maintenance_jobs
                WHERE plan_id = $1 AND due_date >= CURRENT_DATE
                  AND status = 'scheduled' AND started_at IS NULL
            `, [id]);
            const result = await client.query(`
                UPDATE planning.maintenance_plans
                SET machine_id = $2, name = $3, team_id = $4, assignee_id = $5,
                    frequency = $6, interval_count = $7, start_date = $8,
                    end_date = $9, instructions = $10, is_active = $11,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 RETURNING *
            `, [id, input.machineId, input.name, input.teamId, input.assigneeId,
                input.frequency, input.intervalCount, input.startDate, input.endDate,
                input.instructions || null, input.isActive]);
            plan = result.rows[0];
            if (!plan) return null;
            await client.query('DELETE FROM planning.maintenance_plan_checklist_items WHERE plan_id = $1', [id]);
        } else {
            const result = await client.query(`
                INSERT INTO planning.maintenance_plans
                    (machine_id, name, team_id, assignee_id, frequency, interval_count,
                     start_date, end_date, instructions, is_active, created_by)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10)
                RETURNING *
            `, [input.machineId, input.name, input.teamId, input.assigneeId,
                input.frequency, input.intervalCount, input.startDate, input.endDate,
                input.instructions || null, String(userId)]);
            plan = result.rows[0];
        }

        for (const [position, step] of input.steps.entries()) {
            await client.query(`
                INSERT INTO planning.maintenance_plan_checklist_items
                    (plan_id, position, title, instruction, is_required, response_type, unit)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
            `, [plan.id, position, step.title, step.instruction || null,
                step.isRequired, step.responseType, step.unit || null]);
        }
        return plan;
    });
}

/** Lưu trạng thái công việc và kết quả checklist sau khi kiểm tra điều kiện hoàn tất. */
export async function saveOccurrence(id, input, userId, options = {}) {
    return withTransaction(async (client) => {
        const occurrence = await client.query(
            'SELECT id, status, due_date::text AS due_date, completed_late FROM planning.maintenance_jobs WHERE id = $1 FOR UPDATE', [id]
        );
        if (!occurrence.rowCount) return null;
        assertOccurrenceEditable(occurrence.rows[0], { ...options, lateCompletion: input.lateCompletion }, 'This checklist');
        const isPastDue = String(occurrence.rows[0].due_date).slice(0, 10) < String(options.today || '');
        if (input.lateCompletion && (!isPastDue || input.status !== 'completed')) {
            const error = new Error('Record late completion must close a past-due visit as completed.');
            error.code = 'INVALID_INPUT';
            throw error;
        }
        if (['completed', 'skipped'].includes(occurrence.rows[0].status)
            && input.status !== occurrence.rows[0].status) {
            const error = new Error('A closed maintenance visit cannot be reopened.');
            error.code = 'INVALID_INPUT';
            throw error;
        }

        const stepsResult = await client.query(`
            SELECT id, is_required, response_type
            FROM planning.maintenance_job_checklist_items
            WHERE job_id = $1 ORDER BY position
        `, [id]);
        const allowedStepIds = new Set(stepsResult.rows.map((step) => String(step.id)));
        const inputSteps = new Map(input.steps.map((step) => [String(step.id), step]));
        if ([...inputSteps.keys()].some((stepId) => !allowedStepIds.has(stepId))) {
            const error = new Error('Checklist item does not belong to this maintenance visit.');
            error.code = 'INVALID_INPUT';
            throw error;
        }
        if (input.status === 'completed') {
            for (const step of stepsResult.rows) {
                const saved = inputSteps.get(String(step.id));
                if (step.is_required && (!saved || saved.result === 'pending')) {
                    const error = new Error('Complete every required checklist item before closing this visit.');
                    error.code = 'INVALID_INPUT';
                    throw error;
                }
                if (saved?.result === 'fail' && !String(saved.note || '').trim()) {
                    const error = new Error('Add a note for each failed checklist item.');
                    error.code = 'INVALID_INPUT';
                    throw error;
                }
                if (step.response_type === 'measurement' && saved && saved.result !== 'pending' && saved.result !== 'na'
                    && (saved?.measuredValue == null || !Number.isFinite(Number(saved.measuredValue)))) {
                    const error = new Error('Enter a numeric reading for every measurement item.');
                    error.code = 'INVALID_INPUT';
                    throw error;
                }
            }
        }
        if (input.status === 'skipped' && !String(input.skipReason || '').trim()) {
            const error = new Error('Add a reason before skipping this maintenance visit.');
            error.code = 'INVALID_INPUT';
            throw error;
        }

        for (const step of input.steps) {
            await client.query(`
                UPDATE planning.maintenance_job_checklist_items
                SET result = $2::text, measured_value = $3, note = $4,
                    completed_by = CASE WHEN $2::text = 'pending' THEN NULL ELSE $5 END,
                    completed_at = CASE WHEN $2::text = 'pending' THEN NULL ELSE CURRENT_TIMESTAMP END
                WHERE id = $1 AND job_id = $6
            `, [step.id, step.result, step.measuredValue, step.note || null, String(userId), id]);
        }

        const saved = await client.query(`
            UPDATE planning.maintenance_jobs
            SET status = $2::text,
                completed_late = CASE WHEN $5 THEN TRUE ELSE completed_late END,
                started_at = CASE WHEN $2::text IN ('in_progress', 'completed')
                    THEN COALESCE(started_at, CURRENT_TIMESTAMP) ELSE started_at END,
                completed_at = CASE WHEN $2::text = 'completed'
                    THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE NULL END,
                completed_by = CASE WHEN $2::text = 'completed'
                    THEN COALESCE(completed_by, $3) ELSE NULL END,
                skip_reason = CASE WHEN $2::text = 'skipped' THEN $4 ELSE NULL END,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1
            RETURNING id, status, completed_at, completed_by, skip_reason, completed_late
        `, [id, input.status, String(userId), input.skipReason || null, Boolean(input.lateCompletion)]);
        return saved.rows[0] || null;
    });
}

/** Kiểm tra thiết bị có tồn tại và đang hoạt động. */
export async function machineExists(id) {
    const result = await query("SELECT 1 FROM materials.machines WHERE id = $1 AND status = 'Active'", [id]);
    return result.rowCount > 0;
}

/** Kiểm tra team có tồn tại. */
export async function teamExists(id) {
    const result = await query('SELECT 1 FROM materials.teams WHERE id = $1', [id]);
    return result.rowCount > 0;
}
