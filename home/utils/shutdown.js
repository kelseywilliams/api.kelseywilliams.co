import { disconnectPool } from "./postgres.js";
import { disconnectRedis } from "./redis.js";
import { event } from "./apiLog.js";

let shuttingDown = false;

// Closes the HTTP server, then Postgres and Redis, then exits: 0 after a signal, 1 after a crash.
export default async function shutdown(server, reason, { crashed = false } = {}) {
    if (shuttingDown) return;
    shuttingDown = true;

    event("shutdown", { note: `shutting down (${reason})` });
    let failed = crashed;

    if (server) {
        try {
            await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
        } catch (err) {
            event("shutdown", { code: 104, err });
            failed = true;
        }
    }

    const results = await Promise.allSettled([disconnectPool(), disconnectRedis()]);
    for (const r of results) {
        if (r.status === "rejected") {
            event("shutdown", { code: 105, err: r.reason });
            failed = true;
        }
    }

    process.exit(failed ? 1 : 0);
}
