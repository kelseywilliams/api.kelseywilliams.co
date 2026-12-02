// log.js: records -> stdout, human text -> stderr. Docker keeps both in the container's log;
// the logging service (logsrv) sends valid stdout records to Loki and drops stderr.
//
// - A record is schema v1: one JSON object per line, every string from a fixed list or format.
//   Never put user input in one (usernames, emails, bodies, cookies, raw URLs).
// - Every record gets a log_id. The human line about the same thing prints the same timestamp,
//   log_id and code, so `docker logs <container> 2>&1 | grep <log_id>` finds the stack trace.
// - Call sites name an error code by number. Its level, and an http code's HTTP status, come
//   from codes.json (a copy of logsrv/codes.json, the same whole file in every service).
// - On Linux, Node writes to stdout/stderr pipes synchronously, so a crash's last record isn't lost.
//
// This file is the same in every Node service; copy it, don't fork it.
import fs from "node:fs";
import { STATUS_CODES } from "node:http";
import os from "node:os";
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";

const { codes: CODES } = JSON.parse(fs.readFileSync(new URL("./codes.json", import.meta.url), "utf8"));

// Docker sets a container's hostname to its 12-hex short ID, and logsrv checks log_id against it.
// Outside Docker (local runs, k8s pod names) it falls back to zeros.
const CONTAINER = /^[0-9a-f]{12}$/.test(os.hostname()) ? os.hostname() : "000000000000";
const newLogId = () => `${CONTAINER}-${randomBytes(8).toString("hex")}`;

// The methods schema v1 allows. A request with any other method gets no record (it would only
// become a quarantine note); its human line still goes to stderr.
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

/**
 * @param {object} opts
 * @param {string} opts.service      the service's name in logsrv/vector/allowed.csv
 * @param {Iterable<string>} opts.routes  its allowed routes; any other path is recorded as "*"
 */
export function createLog({ service, routes }) {
    const ROUTES = new Set(routes);
    const record = (rec) => process.stdout.write(`${JSON.stringify(rec)}\n`);
    const human = (rec, text, err) =>
        process.stderr.write(`${rec.timestamp} ${rec.level.toUpperCase()} ${service} ${rec.log_id}` +
            `${rec.error_code ? ` [${rec.error_code}]` : ""} ${text}${err ? `\n${err.stack ?? err}` : ""}\n`);

    // A code's level, and an http code's one HTTP status, come from the list.
    const codeInfo = (n) => {
        if (CODES[n]) return CODES[n];
        process.stderr.write(`${new Date().toISOString()} WARN ${service} unknown error code ${n}; update codes.json\n`);
        return { level: "error", status: [500] };
    };

    // The route pattern for a request: its path if that's an allowed route, else "*". Never the
    // raw URL, which can carry user input. (All of this service's routes are static paths.)
    const routeOf = (req) => {
        const path = (req.originalUrl ?? req.url ?? "").split("?")[0];
        return ROUTES.has(path) ? path : "*";
    };

    /**
     * A srv record. Pass `code` (a number from codes.json) for warn/error; omit it for info.
     * `err` and `note` only go to the human line on stderr, never into the record.
     */
    function event(name, { code, latency_ms, err, note } = {}) {
        const rec = {
            timestamp: new Date().toISOString(),
            level: code ? codeInfo(code).level : "info",
            service, type: "srv", log_id: newLogId(), event: name,
        };
        if (latency_ms !== undefined) rec.latency_ms = Math.max(0, Math.round(latency_ms));
        if (code) rec.error_code = code;
        record(rec);
        if (code || err || note) human(rec, note ?? name, err);
    }

    // First middleware: one http record per request, written when the response is done.
    function requestLogger(req, res, next) {
        req.logId = newLogId();
        const start = performance.now();
        let done = false;
        const write = () => {
            if (done) return;
            done = true;
            const code = res.locals.logCode;
            const rec = {
                timestamp: new Date().toISOString(),
                level: code ? codeInfo(code).level : "info",
                service, type: "http", log_id: req.logId,
                method: req.method, route: routeOf(req), status: res.statusCode,
                latency_ms: Math.round(performance.now() - start),
            };
            if (code) rec.error_code = code;
            if (METHODS.has(req.method)) record(rec);
            else human(rec, `request with unsupported method; no record written`);
            if (res.locals.logErr) human(rec, `${rec.method} ${rec.route} ${rec.status}`, res.locals.logErr);
        };
        res.on("finish", write);
        res.on("close", write); // the client went away before the response finished
        next();
    }

    /**
     * Use in place of logger.error + res.status(...).json(...). The HTTP status comes from the
     * code; the stack is printed when the response finishes, next to the record's log_id.
     */
    function fail(req, res, code, { err, body = { message: "Internal Server Error" } } = {}) {
        res.locals.logCode = code;
        res.locals.logErr = err;
        return res.status((codeInfo(code).status ?? [500])[0]).json(body);
    }

    // Last middleware. Never prints the request body or a JSON parse message (V8 quotes the input).
    function errorHandler(err, req, res, _next) {
        if (res.headersSent) return res.end();
        if (err?.message?.includes("CORS")) return fail(req, res, 140, { body: { message: "Forbidden" } });
        if (err?.type === "entity.parse.failed") return fail(req, res, 141, { body: { message: "Invalid JSON" } });
        if (err?.type === "entity.too.large" || err?.type === "parameters.too.many") {
            return fail(req, res, 142, { body: { message: "Payload too large" } });
        }
        // Any other client error that carries its own 4xx status (unsupported charset or encoding,
        // aborted request, a malformed URL...) keeps it: an ordinary 4xx, info level, no code.
        // The body is the generic status text, never err.message, which can quote the input.
        const status = err?.status ?? err?.statusCode;
        if (Number.isInteger(status) && status >= 400 && status < 500) {
            return res.status(status).json({ message: STATUS_CODES[status] ?? "Bad Request" });
        }
        return fail(req, res, 143, { err });
    }

    return { event, requestLogger, fail, errorHandler };
}
