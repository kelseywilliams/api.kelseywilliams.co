import jwt from "jsonwebtoken";
import { PUBLIC_KEY } from "../config/index.js";
import { getRedisClient } from "../utils/redis.js";
import { getPool } from "../utils/postgres.js";
import { fail } from "../utils/apiLog.js";

const INVALID = { message: "This session is invalid or has expired. Please login." };

export default async function VerifyValidSession(req, res, next) {
    let verify;
    try {
        const client = getRedisClient();
        const token = req.cookies.SessionID;

        // No token: an ordinary logged-out request, so a plain 401 with no code.
        if (!token) return res.status(401).json(INVALID);

        // A token that was blacklisted at logout and is being used again.
        if (await client.exists(token)) return fail(req, res, 175, { body: INVALID });

        try {
            verify = jwt.verify(token, PUBLIC_KEY, { algorithms: ["RS256"] });
        } catch (err) {
            // Bad signature or malformed: worth a code. Expired (TokenExpiredError) is ordinary.
            if (err.name === "JsonWebTokenError") return fail(req, res, 174, { body: INVALID });
            return res.status(401).json(INVALID);
        }

        const pool = getPool();
        const exists = await pool.query(`select id, username, email, role from users where id = $1`, [verify.id]);
        // The account was deleted while the token was still valid.
        if (exists.rows.length == 0) return res.status(401).json(INVALID);

        const user = exists.rows[0];
        req.id = user.id;
        req.username = user.username;
        req.email = user.email;
        req.role = user.role;
    } catch (err) {
        return fail(req, res, 173, { err });
    }
    next();
}
