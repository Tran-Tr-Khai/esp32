import bcrypt from 'bcrypt';
import { getConnection } from '../db.js';

// Lấy tham số gọn gàng
const [,, username, password] = process.argv;

if (!username || !password) {
    console.error('Usage: node scripts/set-secondary-password.js <username> <password>');
    process.exit(1);
}

(async () => {
    try {
        const pool = await getConnection();

        // 1. Kiểm tra user có tồn tại không
        const userCheck = await pool.request().query(`
            SELECT id FROM account WHERE username = '${username}'
        `);

        if (userCheck.recordset.length === 0) {
            throw new Error(`User '${username}' not found.`);
        }

        // 2. Hash và Update
        const hashedPassword = await bcrypt.hash(password, 10);
        
        await pool.request().query(`
            UPDATE account 
            SET secondary_password = '${hashedPassword}'
            WHERE username = '${username}'
        `);

        console.log(`Success: Secondary password updated for user '${username}'.`);
        process.exit(0);

    } catch (error) {
        console.error('Error:', error.message);
        process.exit(1);
    }
})();