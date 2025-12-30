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
        useUTC: false, // Bổ sung để lấy đúng giờ địa phương từ SQL Server
        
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

// Optional second database (e.g. for powermeter) - reads DATABASE2 / DB_USERNAME2 etc from .env
const hasDb2 = !!process.env.DATABASE2;
let appPool2;
let poolPromise2;
if (hasDb2) {
    const config2 = {
        user: process.env.DB_USERNAME2 || process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD2 || process.env.DB_PASSWORD,
        database: process.env.DATABASE2,
        server: process.env.SERVER2 || process.env.SERVER,
        pool: {
            max: 10,
            min: 0,
            idleTimeoutMillis: 30000
        },
        options: {
            encrypt: false,
            trustServerCertificate: true,
            requestTimeout: 300000,
            useUTC: false, // Bổ sung để lấy đúng giờ địa phương từ SQL Server
            cryptoCredentialsDetails: {
                minVersion: 'TLSv1'
            }
        },
        requestTimeout: 300000,
    };

    appPool2 = new sql.ConnectionPool(config2);

    appPool2.on('error', err => {
        console.error('Database2 Pool Error (Đã chặn crash):', err);
    });

    poolPromise2 = appPool2.connect()
        .then(pool => {
            console.log('Connected to SQL Server (DATABASE2)!');
            return pool;
        })
        .catch(err => {
            console.error('Database2 Connection Failed at Startup:', err);
        });
}

async function getConnection() {
    // Trả về promise kết nối đã khởi tạo
    return poolPromise;
}

async function getConnection2() {
    if (!poolPromise2) {
        throw new Error('Second database not configured. Set DATABASE2 (and optional DB_USERNAME2, DB_PASSWORD2, SERVER2) in .env');
    }
    return poolPromise2;
}

async function closeConnection() {
    try {
        await appPool.close();
        console.log('Database connection closed');
    } catch (err) {
        console.error("Error closing connection", err);
    }
}

async function closeConnection2() {
    if (!appPool2) return;
    try {
        await appPool2.close();
        console.log('Database2 connection closed');
    } catch (err) {
        console.error('Error closing DATABASE2 connection', err);
    }
}

export { getConnection, getConnection2, closeConnection, closeConnection2, sql };