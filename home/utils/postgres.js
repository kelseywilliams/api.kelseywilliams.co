import pg from "pg";
import { event } from "./apiLog.js";
import { POSTGRES_WORKER_URI } from "../config/index.js";

const { Pool } = pg;

let pool = null;

export const connectPool = async () => {
    if (pool) return pool;
    try {
        pool = new Pool({
            connectionString: POSTGRES_WORKER_URI,
            max: 20, // Maximum number of clients in pool
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 3000,
        });

        // Handle errors on idle clients (e.g. postgres restarted). Without a listener they crash the process.
        pool.on("error", (err) => event("postgres.pool", { code: 131, err }));

        // Test connection
        const client = await pool.connect();
        client.release();
        event("postgres.connection");

        return pool;
    } catch (err) {
        event("postgres.connection", { code: 130, err });
        pool = null;
        throw err;
    }
};

export const getPool = () => {
    if (!pool) {
        throw new Error("Database pool not initialized. Call connectPool() first.")
    }
    return pool;
};

export const disconnectPool = async () => {
    if (pool) {
        await pool.end();
        pool = null;
        event("postgres.quit");
    }
};

// Helper function for transactions
export const withTransaction = async (callback) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await callback(client);
        await client.query("COMMIT");
        return result;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}
