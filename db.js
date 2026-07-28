import sql from 'mssql';
import dotenv from 'dotenv';

dotenv.config();

const BASE_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

const baseDbConfig = {
    pool: {
        max: 10,
        min: 0,
        idleTimeoutMillis: 30_000,
        acquireTimeoutMillis: 30_000
    },
    options: {
        encrypt: false,
        trustServerCertificate: true,
        // Keep this until SQL Server supports a modern TLS baseline.
        cryptoCredentialsDetails: {
            minVersion: 'TLSv1'
        }
    },
    connectionTimeout: 15_000,
    requestTimeout: 30_000
};

function buildConfig({ user, password, database, server }) {
    return {
        user,
        password,
        database,
        server,
        pool: { ...baseDbConfig.pool },
        options: {
            ...baseDbConfig.options,
            cryptoCredentialsDetails: {
                ...baseDbConfig.options.cryptoCredentialsDetails
            }
        },
        connectionTimeout: baseDbConfig.connectionTimeout,
        requestTimeout: baseDbConfig.requestTimeout
    };
}

function createCooldownError(label, retryAt, cause, currentTime) {
    const waitMs = Math.max(0, retryAt - currentTime);
    const error = new Error(`${label} is reconnecting; retry in ${Math.ceil(waitMs / 1000)}s`, {
        cause
    });
    error.code = 'EDBRETRY';
    return error;
}

export class SqlConnectionManager {
    constructor({
        config,
        label,
        logger = console,
        poolFactory = (poolConfig) => new sql.ConnectionPool(poolConfig),
        now = Date.now
    }) {
        this.config = config;
        this.label = label;
        this.logger = logger;
        this.poolFactory = poolFactory;
        this.now = now;

        this.pool = null;
        this.poolErrorHandlers = new WeakMap();
        this.connectPromise = null;
        this.retryAt = 0;
        this.retryDelayMs = BASE_RETRY_MS;
        this.lastError = null;
        this.closed = false;
    }

    async disposePool(pool) {
        if (!pool) return;
        const errorHandler = this.poolErrorHandlers.get(pool);
        if (errorHandler) pool.off?.('error', errorHandler);
        this.poolErrorHandlers.delete(pool);
        try {
            await pool.close();
        } catch {
            // The failed transport may already be closed.
        }
    }

    async connect() {
        if (this.closed) {
            throw new Error(`${this.label} connection manager is closed`);
        }
        if (this.pool?.connected) return this.pool;
        if (this.connectPromise) return this.connectPromise;

        const currentTime = this.now();
        if (currentTime < this.retryAt) {
            throw createCooldownError(this.label, this.retryAt, this.lastError, currentTime);
        }

        const previousPool = this.pool;
        this.pool = null;
        if (previousPool) void this.disposePool(previousPool);

        const pool = this.poolFactory(this.config);
        const onPoolError = (error) => {
            this.lastError = error;
            this.logger.error(`${this.label} pool error: ${error.message}`);
        };
        this.poolErrorHandlers.set(pool, onPoolError);
        pool.on('error', onPoolError);
        this.pool = pool;

        this.connectPromise = pool
            .connect()
            .then((connectedPool) => {
                if (this.closed) {
                    void this.disposePool(connectedPool);
                    throw new Error(`${this.label} connection manager is closed`);
                }

                this.retryAt = 0;
                this.retryDelayMs = BASE_RETRY_MS;
                this.lastError = null;
                this.logger.log(`Connected to ${this.label}`);
                return connectedPool;
            })
            .catch(async (error) => {
                if (this.pool === pool) this.pool = null;
                await this.disposePool(pool);

                if (!this.closed) {
                    this.lastError = error;
                    this.retryAt = this.now() + this.retryDelayMs;
                    this.retryDelayMs = Math.min(this.retryDelayMs * 2, MAX_RETRY_MS);
                    this.logger.error(`${this.label} connection failed: ${error.message}`);
                }
                throw error;
            })
            .finally(() => {
                this.connectPromise = null;
            });

        return this.connectPromise;
    }

    async close() {
        this.closed = true;

        if (this.connectPromise) {
            void this.connectPromise.catch(() => {});
        }

        const pool = this.pool;
        this.pool = null;
        await this.disposePool(pool);
    }
}

const primaryManager = new SqlConnectionManager({
    label: 'SQL Server',
    config: buildConfig({
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        database: process.env.DATABASE,
        server: process.env.SERVER
    })
});

const secondaryManager = process.env.DATABASE2
    ? new SqlConnectionManager({
          label: 'SQL Server (DATABASE2)',
          config: buildConfig({
              user: process.env.DB_USERNAME2 || process.env.DB_USERNAME,
              password: process.env.DB_PASSWORD2 || process.env.DB_PASSWORD,
              database: process.env.DATABASE2,
              server: process.env.SERVER2 || process.env.SERVER
          })
      })
    : null;

async function getConnection() {
    return primaryManager.connect();
}

async function getConnection2() {
    if (!secondaryManager) {
        throw new Error('Second database is not configured. Set DATABASE2 in .env');
    }
    return secondaryManager.connect();
}

async function closeConnection() {
    await primaryManager.close();
    console.log('Database connection closed');
}

async function closeConnection2() {
    if (!secondaryManager) return;
    await secondaryManager.close();
    console.log('Database2 connection closed');
}

export { getConnection, getConnection2, closeConnection, closeConnection2, sql };
