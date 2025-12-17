import sql from "mssql";
import dotenv from "dotenv";

dotenv.config();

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
        // FIX 1: Tắt encrypt khi chạy LAN/IP để tránh lỗi SSPI handshake
        encrypt: false, 
        trustServerCertificate: true,
        requestTimeout: 300000,
        
        // Bổ sung để fix lỗi "ServerName IP" warning
        cryptoCredentialsDetails: {
            minVersion: 'TLSv1'
        }
    },
    requestTimeout: 300000,
};

const appPool = new sql.ConnectionPool(config);

// FIX 2: QUAN TRỌNG NHẤT - Chống sập server
// Bắt lỗi cấp độ Pool. Nếu không có dòng này, khi rớt mạng hoặc lỗi DB, app sẽ tắt ngúm.
appPool.on('error', err => {
    console.error('Database Pool Error (Đã chặn crash):', err);
});

// Logic kết nối tối ưu hơn: Kết nối 1 lần và tái sử dụng
let poolPromise = appPool.connect()
    .then(pool => {
        console.log('Connected to SQL Server!');
        return pool;
    })
    .catch(err => {
        console.error('Database Connection Failed at Startup:', err);
    });

async function getConnection() {
    // Trả về promise kết nối đã khởi tạo
    return poolPromise;
}

async function closeConnection() {
    try {
        await appPool.close();
        console.log('Database connection closed');
    } catch (err) {
        console.error("Error closing connection", err);
    }
}

export { getConnection, closeConnection, sql };