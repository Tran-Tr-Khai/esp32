import sql from "mssql";
import dotenv from "dotenv";

dotenv.config();

/**
 * Shared SQL Server config for DATABASE and DATABASE2.
 *
 * Realtime dashboards should fail slow queries early. A 5-minute request
 * timeout can exhaust the pool while polling is still active.
 */
const baseDbConfig = {
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30000,
    },
    options: {
        encrypt: false,
        trustServerCertificate: true,
        // Keep this while the SQL Server/certificate still requires TLSv1.
        // Remove it when the database server supports a modern TLS baseline.
        cryptoCredentialsDetails: {
            minVersion: "TLSv1",
        },
    },
    connectionTimeout: 15000,
    requestTimeout: 30000,
};

const config = {
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DATABASE,
    server: process.env.SERVER,
    ...baseDbConfig,
};

const appPool = new sql.ConnectionPool(config);

appPool.on("error", (err) => {
    console.error("Database pool error:", err);
});

let poolPromise = appPool
    .connect()
    .then((pool) => {
        console.log("Connected to SQL Server!");
        return pool;
    })
    .catch((err) => {
        console.error("Database Connection Failed at Startup:", err);

        // Do not swallow startup failures; callers should never receive undefined.
        throw err;
    });

const hasDb2 = !!process.env.DATABASE2;

let appPool2 = null;
let poolPromise2 = null;

if (hasDb2) {
    const config2 = {
        user: process.env.DB_USERNAME2 || process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD2 || process.env.DB_PASSWORD,
        database: process.env.DATABASE2,
        server: process.env.SERVER2 || process.env.SERVER,
        ...baseDbConfig,
    };

    appPool2 = new sql.ConnectionPool(config2);

    appPool2.on("error", (err) => {
        console.error("Database2 pool error:", err);
    });

    poolPromise2 = appPool2
        .connect()
        .then((pool) => {
            console.log("Connected to SQL Server (DATABASE2)!");
            return pool;
        })
        .catch((err) => {
            console.error("Database2 Connection Failed at Startup:", err);

            // Do not swallow startup failures; callers should never receive undefined.
            throw err;
        });
}

async function getConnection() {
    const pool = await poolPromise;

    if (!pool || !pool.connected) {
        throw new Error("Database pool is not connected");
    }

    return pool;
}

async function getConnection2() {
    if (!poolPromise2) {
        throw new Error(
            "Second database is not configured. Set DATABASE2 in .env"
        );
    }

    const pool = await poolPromise2;

    if (!pool || !pool.connected) {
        throw new Error("Database2 pool is not connected");
    }

    return pool;
}

async function closeConnection() {
    try {
        if (appPool) {
            await appPool.close();
            console.log("Database connection closed");
        }
    } catch (err) {
        console.error("Error closing database connection:", err);
    }
}

async function closeConnection2() {
    try {
        if (appPool2) {
            await appPool2.close();
            console.log("Database2 connection closed");
        }
    } catch (err) {
        console.error("Error closing DATABASE2 connection:", err);
    }
}

export {
    getConnection,
    getConnection2,
    closeConnection,
    closeConnection2,
    sql,
};
