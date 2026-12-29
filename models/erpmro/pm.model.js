import { query, withTransaction } from '../../utils/postgres.js';
import { createDomainError } from '../../services/erpmro/domain-error.js';
import { checklistNote } from '../../services/erpmro/checklist-note.js';

function numberFields(row, fields) {
    for (const field of fields) {
        if (row[field] != null) row[field] = Number(row[field]);
    }
    return row;
}

function dateOnly(value) {
    if (value == null) return null;
    if (!(value instanceof Date)) return String(value).slice(0, 10);
    // pg parses DATE at local midnight. UTC conversion can change the calendar day.
    return [value.getFullYear(), value.getMonth() + 1, value.getDate()]
        .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
        .join('-');
}

function normalizeWorkflowRows(table, rows) {
    const idsByTable = {
        maintenance_plans: ['id', 'frequency_interval', 'revision'],
        maintenance_plan_assignments: ['id', 'plan_id', 'machine_id', 'team_id'],
        maintenance_plan_steps: ['id', 'plan_id', 'position'],
        maintenance_plan_parts: ['id', 'plan_id', 'item_id'],
        maintenance_work_orders: ['id', 'machine_id', 'plan_id', 'plan_assignment_id', 'team_id'],
        maintenance_work_order_steps: ['id', 'work_order_id', 'source_plan_step_id', 'position']
    };
    const dateFieldsByTable = {
        maintenance_plan_assignments: ['first_due_date'],
        maintenance_work_orders: ['scheduled_for']
    };
    return rows.map((source) => {
        const row = { ...source };
        numberFields(row, idsByTable[table]);
        for (const field of dateFieldsByTable[table] || []) row[field] = dateOnly(row[field]);
        if (row.measured_value != null) row.measured_value = Number(row.measured_value);
        return row;
    });
}

export async function getPmWorkflowRows() {
    const tableNames = [
        'maintenance_plans',
        'maintenance_plan_assignments',
        'maintenance_plan_steps',
        'maintenance_plan_parts',
        'maintenance_work_orders',
        'maintenance_work_order_steps'
    ];
    const results = await Promise.all(
        tableNames.map((table) => query(`SELECT * FROM erpmro.${table} ORDER BY id`))
    );
    return Object.fromEntries(
        tableNames.map((table, index) => [table, normalizeWorkflowRows(table, results[index].rows)])
    );
}

export async function savePmPlan({ input, draft }) {
    return withTransaction(async (client) => {
        const editing = input.planId != null;
        let previous = null;
        if (editing) {
            const found = await client.query(
                'SELECT * FROM erpmro.maintenance_plans WHERE id=$1 FOR UPDATE',
                [Number(input.planId)]
            );
            previous = found.rows[0];
            if (!previous || previous.status !== 'approved')
                throw createDomainError('Không tìm thấy kế hoạch PM.', 404);
            if (Number(previous.revision) !== Number(input.revision))
                throw createDomainError('Kế hoạch đã thay đổi. Vui lòng tải lại trang.', 409);
        }

        const id = editing
            ? Number(previous.id)
            : Number(
                  (
                      await client.query(
                          "SELECT nextval(pg_get_serial_sequence('erpmro.maintenance_plans','id')) AS id"
                      )
                  ).rows[0].id
              );
        const code = previous?.code || `PM-${id}`;
        const revision = editing ? Number(previous.revision) + 1 : 1;
        await client.query(
            'INSERT INTO erpmro.maintenance_plans(id,code,name,task_type,frequency_unit,frequency_interval,status,revision) ' +
                "VALUES($1,$2,$3,$4,$5,$6,'approved',$7) ON CONFLICT(id) DO UPDATE SET " +
                'name=EXCLUDED.name,task_type=EXCLUDED.task_type,frequency_unit=EXCLUDED.frequency_unit,' +
                "frequency_interval=EXCLUDED.frequency_interval,status='approved',revision=EXCLUDED.revision,updated_at=now()",
            [id, code, draft.name, draft.taskType, draft.unit, draft.interval, revision]
        );

        const oldAssignmentsResult = await client.query(
            'SELECT * FROM erpmro.maintenance_plan_assignments WHERE plan_id=$1 ORDER BY id FOR UPDATE',
            [id]
        );
        const oldAssignments = oldAssignmentsResult.rows;
        const oldByMachine = new Map(oldAssignments.map((row) => [Number(row.machine_id), row]));
        const selectedMachineIds = draft.machines.map((machine) => Number(machine.id));
        await client.query(
            "UPDATE erpmro.maintenance_plan_assignments SET status='retired',updated_at=now() " +
                'WHERE plan_id=$1 AND NOT (machine_id = ANY($2::bigint[]))',
            [id, selectedMachineIds]
        );
        const previousDue = oldAssignments.find((row) => row.status === 'approved')?.first_due_date;
        const assignmentDates = draft.machines.map((machine) => {
            const old = oldByMachine.get(Number(machine.id));
            return old && draft.due === dateOnly(previousDue)
                ? dateOnly(old.first_due_date)
                : draft.due;
        });
        const assignmentTeams = draft.machines.map(
            (machine) => oldByMachine.get(Number(machine.id))?.team_id ?? machine.team_id ?? null
        );
        const savedAssignments = await client.query(
            'INSERT INTO erpmro.maintenance_plan_assignments(plan_id,machine_id,first_due_date,team_id,status) ' +
                "SELECT $1, input.machine_id, input.first_due_date, input.team_id, 'approved' " +
                'FROM UNNEST($2::bigint[], $3::date[], $4::bigint[]) ' +
                'AS input(machine_id, first_due_date, team_id) ' +
                'ON CONFLICT(plan_id,machine_id) DO UPDATE SET ' +
                'first_due_date=EXCLUDED.first_due_date,team_id=EXCLUDED.team_id,' +
                "status='approved',updated_at=now() RETURNING *",
            [id, selectedMachineIds, assignmentDates, assignmentTeams]
        );
        const assignments = normalizeWorkflowRows(
            'maintenance_plan_assignments',
            savedAssignments.rows
        );

        const oldStepsResult = await client.query(
            'SELECT * FROM erpmro.maintenance_plan_steps WHERE plan_id=$1 ORDER BY position FOR UPDATE',
            [id]
        );
        const oldStepsByPosition = new Map(
            oldStepsResult.rows.map((step) => [Number(step.position), step])
        );
        const keptStepIds = new Set();
        for (const [offset, title] of draft.checklist.entries()) {
            const position = offset + 1;
            const old = oldStepsByPosition.get(position);
            const saved = old
                ? await client.query(
                      'UPDATE erpmro.maintenance_plan_steps SET title=$2 WHERE id=$1 RETURNING *',
                      [old.id, title]
                  )
                : await client.query(
                      "INSERT INTO erpmro.maintenance_plan_steps(plan_id,position,title,response_type,is_required) VALUES($1,$2,$3,'check',TRUE) RETURNING *",
                      [id, position, title]
                  );
            keptStepIds.add(Number(saved.rows[0].id));
        }
        for (const old of oldStepsResult.rows) {
            if (!keptStepIds.has(Number(old.id))) {
                await client.query('DELETE FROM erpmro.maintenance_plan_steps WHERE id=$1', [
                    old.id
                ]);
            }
        }

        const partIds = draft.parts.map((part) => part.itemId);
        const partQuantities = draft.parts.map((part) => part.quantity);
        await client.query(
            'DELETE FROM erpmro.maintenance_plan_parts WHERE plan_id=$1 ' +
                'AND NOT (item_id = ANY($2::bigint[]))',
            [id, partIds]
        );
        if (partIds.length) {
            await client.query(
                'INSERT INTO erpmro.maintenance_plan_parts(plan_id,item_id,quantity_expected) ' +
                    'SELECT $1, part.item_id, part.quantity_expected ' +
                    'FROM UNNEST($2::bigint[], $3::numeric[]) ' +
                    'AS part(item_id, quantity_expected) ' +
                    'ON CONFLICT(plan_id,item_id) DO UPDATE SET ' +
                    'quantity_expected=EXCLUDED.quantity_expected',
                [id, partIds, partQuantities]
            );
        }

        return {
            id,
            code,
            name: draft.name,
            task_type: draft.taskType,
            frequency_unit: draft.unit,
            frequency_interval: draft.interval,
            status: 'approved',
            revision,
            assignments
        };
    });
}

export async function savePmChecklistStep({ params, plan, input, today, actor }) {
    const planOccurrence = Boolean(params.planId);

    return withTransaction(async (client) => {
        let order;
        if (planOccurrence) {
            const active = await client.query(
                `SELECT 1 FROM erpmro.maintenance_plans p
                 JOIN erpmro.maintenance_plan_assignments a ON a.plan_id=p.id
                 WHERE p.id=$1 AND p.revision=$2 AND a.id=$3 AND a.machine_id=$4
                   AND p.status='approved' AND a.status='approved' AND a.first_due_date=$5
                 FOR SHARE OF p,a`,
                [plan.id, plan.revision, plan.assignment_id, params.machineId, plan.first_due_date]
            );
            if (!active.rowCount)
                throw createDomainError('Kế hoạch đã thay đổi. Vui lòng tải lại trang.', 409);
            const inserted = await client.query(
                'INSERT INTO erpmro.maintenance_work_orders(title,machine_id,plan_id,plan_assignment_id,scheduled_for,status,team_id,created_by) ' +
                    "VALUES($1,$2,$3,$4,$5,'scheduled',$6,$7) " +
                    'ON CONFLICT(plan_assignment_id,scheduled_for) WHERE plan_assignment_id IS NOT NULL DO NOTHING RETURNING *',
                [
                    plan.name,
                    plan.machine_id,
                    plan.id,
                    plan.assignment_id,
                    params.date,
                    plan.team_id || null,
                    actor
                ]
            );
            order = inserted.rows[0];
            if (order) {
                await client.query(
                    'INSERT INTO erpmro.maintenance_work_order_steps(work_order_id,source_plan_step_id,position,title_snapshot,response_type,unit,is_required) ' +
                        'SELECT $1,id,position,title,response_type,unit,is_required FROM erpmro.maintenance_plan_steps WHERE plan_id=$2 ORDER BY position',
                    [order.id, plan.id]
                );
            } else {
                const found = await client.query(
                    'SELECT * FROM erpmro.maintenance_work_orders WHERE plan_assignment_id=$1 AND scheduled_for=$2 FOR UPDATE',
                    [plan.assignment_id, params.date]
                );
                order = found.rows[0];
            }
        } else {
            const active = await client.query(
                `SELECT 1 FROM erpmro.maintenance_work_orders w
                 JOIN erpmro.maintenance_plans p ON p.id=w.plan_id
                 JOIN erpmro.maintenance_plan_assignments a ON a.id=w.plan_assignment_id
                    AND a.plan_id=p.id AND a.machine_id=w.machine_id
                 WHERE w.id=$1 AND w.machine_id=$2 AND p.status='approved' AND a.status='approved'
                 FOR SHARE OF p,a`,
                [params.id, params.machineId]
            );
            const found = await client.query(
                'SELECT * FROM erpmro.maintenance_work_orders WHERE id=$1 AND machine_id=$2 FOR UPDATE',
                [params.id, params.machineId]
            );
            order = found.rows[0];
            if (order?.plan_id != null && !active.rowCount)
                throw createDomainError('Lượt PM không hợp lệ hoặc quy tắc chưa được duyệt.');
        }
        if (!order) throw createDomainError('Không tìm thấy lệnh bảo trì.', 404);
        if (String(order.machine_id) !== String(params.machineId))
            throw createDomainError('Không tìm thấy lệnh bảo trì của máy.', 404);
        if (dateOnly(order.scheduled_for) > today)
            throw createDomainError('Chưa đến ngày thực hiện checklist.');
        if (['completed', 'verified', 'closed', 'cancelled'].includes(order.status))
            throw createDomainError('Lệnh đã kết thúc, không thể sửa checklist.');

        const stepResult = planOccurrence
            ? await client.query(
                  'SELECT * FROM erpmro.maintenance_work_order_steps WHERE work_order_id=$1 AND source_plan_step_id=$2 FOR UPDATE',
                  [order.id, params.stepId]
              )
            : await client.query(
                  'SELECT * FROM erpmro.maintenance_work_order_steps WHERE work_order_id=$1 AND id=$2 FOR UPDATE',
                  [order.id, params.stepId]
              );
        const step = stepResult.rows[0];
        if (!step) throw createDomainError('Không tìm thấy bước checklist.', 404);
        const result = String(input.result || '');
        if (!['pass', 'fail'].includes(result))
            throw createDomainError('Vui lòng chọn Đạt hoặc Không đạt.');
        const note = checklistNote(input, step, dateOnly(order.scheduled_for), today);
        const performedByName = Object.hasOwn(input, 'performedByName')
            ? String(input.performedByName || '').trim()
            : String(step.performed_by_name || '').trim();
        if (result === 'pass' && !performedByName)
            throw createDomainError('Vui lòng nhập tên nhân viên thực hiện.');
        if (performedByName.length > 100)
            throw createDomainError('Tên nhân viên không được quá 100 ký tự.');
        const measured = String(input.measuredValue || '').trim();
        if (
            result === 'pass' &&
            step.response_type === 'measurement' &&
            (!measured || !Number.isFinite(Number(measured)))
        ) {
            throw createDomainError('Vui lòng nhập giá trị đo hợp lệ.');
        }

        const savedStepResult = await client.query(
            'UPDATE erpmro.maintenance_work_order_steps SET result=$3,measured_value=$4,note=$5,performed_by=$6,performed_by_name=$7,photo_filename=$8,performed_at=now() ' +
                'WHERE work_order_id=$1 AND id=$2 RETURNING *',
            [
                order.id,
                step.id,
                result,
                measured ? Number(measured) : null,
                note || null,
                actor,
                performedByName || null,
                input.photoFilename || step.photo_filename || null
            ]
        );
        const counts = await client.query(
            "SELECT count(*) FILTER(WHERE is_required) AS required,count(*) FILTER(WHERE is_required AND result='pass') AS passed " +
                'FROM erpmro.maintenance_work_order_steps WHERE work_order_id=$1',
            [order.id]
        );
        const requiredCount = Number(counts.rows[0].required);
        const isComplete = requiredCount > 0 && requiredCount === Number(counts.rows[0].passed);
        const nextStatus = isComplete
            ? 'completed'
            : order.status === 'in_progress'
              ? 'in_progress'
              : 'scheduled';
        const savedOrderResult = await client.query(
            'UPDATE erpmro.maintenance_work_orders SET status=$2,completed_at=$3,updated_at=now() WHERE id=$1 RETURNING *',
            [order.id, nextStatus, isComplete ? new Date() : null]
        );
        return {
            step: normalizeWorkflowRows('maintenance_work_order_steps', savedStepResult.rows)[0],
            order: normalizeWorkflowRows('maintenance_work_orders', savedOrderResult.rows)[0],
            previousPhotoFilename: step.photo_filename || null
        };
    });
}
