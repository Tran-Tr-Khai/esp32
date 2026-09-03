import { getConnection, sql } from '../../db.js';

export async function withTransaction(work) {
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const result = await work(() => new sql.Request(transaction), transaction);
        await transaction.commit();
        return result;
    } catch (error) {
        await transaction.rollback();
        throw error;
    }
}
