import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { connectRedis, getRedisClient } from "./utils/redis.js";
import { connectPool, getPool } from "./utils/postgres.js";
import { PORT, loadSecrets } from "./config/index.js";
import Router from "./routes/index.js";
import { event, requestLogger, fail, errorHandler } from "./utils/apiLog.js";
import shutdown from "./utils/shutdown.js";
import { fileURLToPath } from "url";
import { corsOptions } from "./utils/corsOptions.js";
const server = express();

server.use(requestLogger); // first, so every request gets one http record
server.use(cors(corsOptions));
server.disable("x-powered-by"); // Reduce fingerprinting
server.use(cookieParser());
server.use(express.urlencoded({ extended: false }));
server.use(express.json());

// HEALTH ENDPOINTS (k8s probes; no auth)
// Liveness: is the process up and the event loop responsive? Keep it dependency-free so a
// transient Redis/Postgres blip can't fail liveness and trigger a pod restart loop.
server.get("/healthz", (req, res) => {
    res.status(200).json({ status: "ok" });
});

// Readiness: should this pod receive traffic? Verify Redis + Postgres are actually usable.
server.get("/readyz", async (req, res) => {
    try {
        // EXISTS is in the app's least-privilege Redis ACL (del/setex/exists/get) and round-trips
        // to the server, unlike PING which would NOPERM under that documented ACL. The key need
        // not exist — a 0 reply still proves Redis is reachable and the command is authorized.
        await getRedisClient().exists("readyz:probe");
        await getPool().query("SELECT 1");
        res.status(200).json({ status: "ready" });
    } catch (err) {
        fail(req, res, 144, { err, body: { status: "not ready" } });
    }
});

server.get("/", (req, res) => {
    // Resolve an absolute path from this module's URL — robust across Node versions/load contexts
    // (import.meta.dirname came back undefined in the container build).
    res.sendFile(fileURLToPath(new URL("./public/index.html", import.meta.url)));
});

Router(server);

server.use(errorHandler); // last: CORS rejections, bad JSON, oversized bodies, unhandled errors

let httpServer;

const startServer = async () => {
    try {
        loadSecrets();
    } catch (err) {
        // The path of the missing file is in err.message; it names a file, not its contents.
        event("startup", { code: 101, err });
        process.exit(1);
    }
    try {
        await connectRedis();
        await connectPool();

        httpServer = server.listen(PORT, () => event("startup", { note: `listening on port ${PORT}` }));
        httpServer.on("error", (err) => {
            event("startup", { code: 106, err });
            process.exit(1);
        });
    } catch (err) {
        event("startup", { code: 100, err });
        process.exit(1);
    }
}

process.on("SIGINT", () => shutdown(httpServer, "SIGINT"));
process.on("SIGTERM", () => shutdown(httpServer, "SIGTERM"));

process.on("uncaughtException", (err) => {
    event("process", { code: 102, err });
    shutdown(httpServer, "uncaughtException", { crashed: true });
});

process.on("unhandledRejection", (reason) => {
    event("process", { code: 103, err: reason });
    shutdown(httpServer, "unhandledRejection", { crashed: true });
});

await startServer();
