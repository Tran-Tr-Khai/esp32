import sql from "mssql";
import dotenv from "dotenv";

dotenv.config(); 

// Database configuration
const config = {
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DATABASE,
    server: process.env.SERVER,
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000
    },
    options: {
        encrypt: false, // Đặt false nếu mạng nội bộ (LAN) để đỡ lỗi SSL
        trustServerCertificate: true, 
        enableArithAbort: true, // Nên bật để tránh lỗi query
    },
    requestTimeout: 60000,
};

// 1. Khởi tạo Pool (Nhưng chưa connect ngay)
const appPool = new sql.ConnectionPool(config);

// 2. Tạo một Promise kết nối để dùng chung
const poolConnect = appPool.connect()
    .then(pool => {
        console.log('Connected to MSSQL Database');
        return pool;
    })
    .catch(err => {
        console.error('Database Connection Failed! ', err);
        // Không throw ở đây để server vẫn chạy, retry sau
    });

// 3. QUAN TRỌNG: Bắt lỗi kết nối ngầm (Tránh crash app khi rớt mạng)
appPool.on('error', err => {
    console.error('MSSQL Pool Error:', err);
});

// Function to get a connection pool
async function getConnection() {
    try {
        // Chờ kết nối hoàn tất rồi mới trả về
        const pool = await poolConnect;
        return pool;
    } catch (err) {
        console.error("Error getting connection", err);
        throw err;
    }
}

// Function to close the pool
async function closeConnection() {
    try {
        await appPool.close();
        console.log("Database connection closed.");
    } catch (err) {
        console.error("Error closing connection", err);
    }
}

// Export thêm object 'sql' để dùng các type như sql.Int, sql.VarChar ở model
export { getConnection, closeConnection, sql };