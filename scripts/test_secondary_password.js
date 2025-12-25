import bcrypt from 'bcrypt';
import { getConnection } from '../db.js';

/**
 * Script to test/verify a secondary password for a user
 * Usage: node scripts/test_secondary_password.js <username> <password>
 */

const username = process.argv[2];
const password = process.argv[3];

if (!username || !password) {
    console.error('❌ Error: Missing arguments\n');
    console.log('Usage: node scripts/test_secondary_password.js <username> <password>');
    console.log('Example: node scripts/test_secondary_password.js admin SecurePass123\n');
    process.exit(1);
}

async function testSecondaryPassword() {
    console.log('🧪 Testing secondary password...\n');
    
    try {
        // Connect to database
        console.log('⏳ Connecting to database...');
        const pool = await getConnection();
        console.log('✅ Connected to database\n');
        
        // Get user with secondary password
        const result = await pool.request().query(`
            SELECT id, username, role, secondary_password 
            FROM account 
            WHERE username = '${username}'
        `);
        
        if (result.recordset.length === 0) {
            console.error(`❌ Error: User '${username}' not found in database\n`);
            process.exit(1);
        }
        
        const user = result.recordset[0];
        console.log('👤 User found:');
        console.log(`   ID: ${user.id}`);
        console.log(`   Username: ${user.username}`);
        console.log(`   Role: ${user.role}\n`);
        
        // Check if secondary password is set
        if (!user.secondary_password) {
            console.error('❌ No secondary password set for this user');
            console.log('\n💡 Tip: Set one using:');
            console.log(`   node scripts/set_secondary_password.js ${username} YourPassword\n`);
            process.exit(1);
        }
        
        console.log('✅ Secondary password is configured\n');
        
        // Test password
        console.log('⏳ Verifying password...');
        const isMatch = await bcrypt.compare(password, user.secondary_password);
        
        console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        if (isMatch) {
            console.log('✅ Password is CORRECT!');
        } else {
            console.log('❌ Password is INCORRECT!');
        }
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
        
        process.exit(isMatch ? 0 : 1);
        
    } catch (error) {
        console.error('❌ Error occurred:', error.message);
        console.error('\nFull error:', error);
        process.exit(1);
    }
}

// Execute
testSecondaryPassword();
