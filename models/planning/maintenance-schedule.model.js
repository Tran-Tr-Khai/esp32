import { todayInVietnam, query, withTransaction } from '../../utils/postgres.js';

/** Monday identifies the ISO week throughout maintenance planning. */
export function weekStart(value) {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return date.toISOString().slice(0, 10);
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
               w.name AS workshop_name, p.name, p.repeat_weeks,
               p.start_week::text AS start_week, p.end_week::text AS end_week, p.team_id, team.name AS team_name,
               p.assignee_id,
               COALESCE(CASE WHEN p.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(p.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, 'Unassigned') AS assignee_name,
               p.is_active, p.updated_at
        FROM planning.maintenance_plans p
        LEFT JOIN materials.machines m ON m.id = p.machine_id
        LEFT JOIN materials.workshops w ON w.id = m.workshop_id
        JOIN materials.teams team ON team.id = p.team_id
        LEFT JOIN auth.accounts account ON account.id::text = p.assignee_id
        ORDER BY p.is_active DESC, w.name, m.name, p.name
    `);
    return result.rows;
}

/** Lấy một kế hoạch cùng checklist chuẩn của kế hoạch đó. */
export async function getPlan(id) {
    const [plan, steps] = await Promise.all([
        query(`
            SELECT p.id, p.machine_id, p.name, p.team_id, p.assignee_id, p.repeat_weeks, p.is_active, p.start_week::text AS start_week, p.end_week::text AS end_week, m.code AS machine_code, m.name AS machine_name,
                   team.name AS team_name,
                   COALESCE(CASE WHEN p.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(p.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, '') AS assignee_name
            FROM planning.maintenance_plans p
            LEFT JOIN materials.machines m ON m.id = p.machine_id
            JOIN materials.teams team ON team.id = p.team_id
            LEFT JOIN auth.accounts account ON account.id::text = p.assignee_id
            WHERE p.id = $1
        `, [id]),
        query(`
            SELECT id, title
            FROM planning.maintenance_plan_checklist_items
            WHERE plan_id = $1 ORDER BY position
        `, [id])
    ]);
    return plan.rows[0] ? { ...plan.rows[0], steps: steps.rows } : null;
}

/** Lấy công việc bảo trì trong khoảng ngày và áp dụng bộ lọc được cung cấp. */
export async function listOccurrences(startDate, endDate, today, filters = {}) {
    const values = [weekStart(startDate), weekStart(endDate), weekStart(today)];
    const clauses = filters.status === 'overdue'
        ? ["o.status IN ('scheduled', 'in_progress') AND o.week_start < $3::date"]
        : ['o.week_start BETWEEN $1::date AND $2::date'];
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
        SELECT o.id, o.plan_id, o.machine_id, o.week_start::text AS week_start, o.status, o.completed_late,
               o.started_at, o.completed_at, o.completed_by, o.skip_reason,
               p.name AS plan_name, p.repeat_weeks,
               m.code AS machine_code, m.name AS machine_name, w.name AS workshop_name,
               team.name AS team_name,
               COALESCE(CASE WHEN o.assignee_id LIKE 'name:%' THEN NULLIF(SUBSTRING(o.assignee_id FROM 6), '') END, NULLIF(account.display_name, ''), account.username, 'Unassigned') AS assignee_name,
               COALESCE((SELECT json_agg(json_build_object('title', item.title) ORDER BY item.position)
                   FROM planning.maintenance_plan_checklist_items item WHERE item.plan_id = p.id), '[]'::json) AS steps,
               CASE WHEN o.completed_late THEN 'completed_late'
                    WHEN o.status IN ('scheduled', 'in_progress') AND o.week_start < $3::date
                    THEN 'overdue' ELSE o.status END AS display_status
        FROM planning.maintenance_jobs o
        JOIN planning.maintenance_plans p ON p.id = o.plan_id
        LEFT JOIN materials.machines m ON m.id = o.machine_id
        LEFT JOIN materials.workshops w ON w.id = m.workshop_id
        JOIN materials.teams team ON team.id = o.team_id
        LEFT JOIN auth.accounts account ON account.id::text = o.assignee_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY CASE o.status WHEN 'in_progress' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                 team.name, m.name, p.name
    `, values);
    return result.rows;
}

/** Từ chối sửa occurrence quá hạn ngoài luồng ghi nhận hoàn thành muộn. */
function assertOccurrenceEditable(occurrence, options) {
    const isPast = Boolean(options.today && occurrence.week_start < weekStart(options.today));
    if (options.lateCompletion && !isPast) {
        const error = new Error('Late completion can only be recorded for a past week.');
        error.code = 'INVALID_INPUT'; throw error;
    }
    if (isPast && (['completed', 'skipped'].includes(occurrence.status) || !options.lateCompletion)) {
        const error = new Error('This past week is locked. Use Record late completion for unfinished work.');
        error.code = 'INVALID_INPUT'; throw error;
    }
}

/** Generate one job per matching plan and ISO week. */
export async function ensureOccurrencesBetween(startDate, endDate, userId) {
    const first = weekStart(startDate);
    const last = weekStart(endDate);
    await query(`
        INSERT INTO planning.maintenance_jobs (plan_id, machine_id, week_start, team_id, assignee_id, status, created_by)
        SELECT p.id, p.machine_id, weeks.week_start::date, p.team_id, p.assignee_id, 'scheduled', $3
        FROM planning.maintenance_plans p
        CROSS JOIN LATERAL generate_series(GREATEST(p.start_week, $1::date)::timestamp, LEAST(COALESCE(p.end_week, $2::date), $2::date)::timestamp, interval '1 week') AS weeks(week_start)
        WHERE p.is_active AND p.start_week <= $2::date AND (p.end_week IS NULL OR p.end_week >= $1::date)
          AND ((weeks.week_start::date - p.start_week) / 7) % p.repeat_weeks = 0
        ON CONFLICT (plan_id, week_start) DO NOTHING
    `, [first, last, String(userId)]);
}

/** Tạo hoặc cập nhật kế hoạch và các mục checklist chuẩn trong một giao dịch. */
export async function savePlan(input, userId, id = null) {
    return withTransaction(async (client) => {
        let plan;
        if (id) {
            await client.query(`
                DELETE FROM planning.maintenance_jobs
                WHERE plan_id = $1 AND week_start >= $2::date AND status = 'scheduled' AND started_at IS NULL
                  AND NOT is_manual
            `, [id, weekStart(todayInVietnam())]);
            const result = await client.query(`
                UPDATE planning.maintenance_plans
                SET machine_id = $2, name = $3, team_id = $4, assignee_id = $5,
                    repeat_weeks = $6, start_week = $7, end_week = $8, is_active = $9,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 RETURNING id
            `, [id, input.machineId, input.name, input.teamId, input.assigneeId,
                input.repeatWeeks, input.startWeek, input.endWeek, input.isActive]);
            plan = result.rows[0];
            if (!plan) return null;
            await client.query(`
                UPDATE planning.maintenance_jobs
                SET machine_id = $2, team_id = $3, assignee_id = $4, updated_at = CURRENT_TIMESTAMP
                WHERE plan_id = $1 AND is_manual AND week_start >= $5::date
                  AND status = 'scheduled' AND started_at IS NULL
            `, [id, input.machineId, input.teamId, input.assigneeId, weekStart(todayInVietnam())]);
        } else {
            const result = await client.query(`
                INSERT INTO planning.maintenance_plans
                    (machine_id, name, team_id, assignee_id, repeat_weeks, start_week, end_week, is_active, created_by)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id
            `, [input.machineId, input.name, input.teamId, input.assigneeId,
                input.repeatWeeks, input.startWeek, input.endWeek, input.isActive, String(userId)]);
            plan = result.rows[0];
        }

        const retainedIds = [];
        for (const [position, step] of input.steps.entries()) {
            if (id && step.id) {
                const updated = await client.query(
                    'UPDATE planning.maintenance_plan_checklist_items SET position = $1, title = $2 WHERE id = $3 AND plan_id = $4 RETURNING id',
                    [position, step.title, step.id, plan.id]
                );
                if (!updated.rowCount) {
                    const error = new Error('Checklist item does not belong to this plan.');
                    error.code = 'INVALID_INPUT';
                    throw error;
                }
                retainedIds.push(String(updated.rows[0].id));
            } else {
                const inserted = await client.query(
                    'INSERT INTO planning.maintenance_plan_checklist_items (plan_id, position, title) VALUES ($1, $2, $3) RETURNING id',
                    [plan.id, position, step.title]
                );
                retainedIds.push(String(inserted.rows[0].id));
            }
        }
        if (id) {
            await client.query('DELETE FROM planning.maintenance_plan_checklist_items WHERE plan_id = $1 AND NOT (id = ANY($2::bigint[]))', [id, retainedIds]);
        }
        return plan;
    });
}

/** Add an extra week to an existing plan without changing its recurrence. */
export async function addManualOccurrence(planId, selectedWeek, userId) {
    return withTransaction(async (client) => {
        const result = await client.query(`
            SELECT id, machine_id, team_id, assignee_id, is_active
            FROM planning.maintenance_plans WHERE id = $1 FOR UPDATE
        `, [planId]);
        if (!result.rowCount) return null;
        const plan = result.rows[0];
        if (!plan.is_active) {
            const error = new Error('Activate this plan before adding another week.');
            error.code = 'INVALID_INPUT';
            throw error;
        }
        const inserted = await client.query(`
            INSERT INTO planning.maintenance_jobs
                (plan_id, machine_id, week_start, team_id, assignee_id, status, is_manual, created_by)
            VALUES ($1, $2, $3::date, $4, $5, 'scheduled', TRUE, $6)
            ON CONFLICT (plan_id, week_start) DO NOTHING RETURNING id
        `, [plan.id, plan.machine_id, selectedWeek, plan.team_id, plan.assignee_id, String(userId)]);
        if (!inserted.rowCount) {
            const error = new Error('This plan already has a job in the selected week.');
            error.code = 'WEEK_EXISTS';
            throw error;
        }
        return inserted.rows[0];
    });
}

/** Delete a plan and its weekly jobs. */
export async function deletePlan(id) {
    return withTransaction(async (client) => {
        const plan = await client.query('SELECT id FROM planning.maintenance_plans WHERE id = $1 FOR UPDATE', [id]);
        if (!plan.rowCount) return false;
        await client.query('DELETE FROM planning.maintenance_jobs WHERE plan_id = $1', [id]);
        await client.query('DELETE FROM planning.maintenance_plans WHERE id = $1', [id]);
        return true;
    });
}

/** Lưu trạng thái công việc và kết quả checklist sau khi kiểm tra điều kiện hoàn tất. */
export async function saveOccurrence(id, input, userId, options = {}) {
    return withTransaction(async (client) => {
        const occurrence = await client.query(
            'SELECT id, status, week_start::text AS week_start, completed_late FROM planning.maintenance_jobs WHERE id = $1 FOR UPDATE', [id]
        );
        if (!occurrence.rowCount) return null;
        assertOccurrenceEditable(occurrence.rows[0], { ...options, lateCompletion: input.lateCompletion });
        const isPastDue = String(occurrence.rows[0].week_start).slice(0, 10) < weekStart(options.today);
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

        if (input.status === 'skipped' && !String(input.skipReason || '').trim()) {
            const error = new Error('Add a reason before skipping this maintenance visit.');
            error.code = 'INVALID_INPUT';
            throw error;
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
