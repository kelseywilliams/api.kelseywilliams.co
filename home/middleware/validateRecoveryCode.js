import { getRedisClient } from '../utils/redis.js';
import { fail } from '../utils/apiLog.js';
export default async function ValidateRecoveryCode(req, res, next){
    try {
        const  { email, password, code } = req.body;
        if (!email || !password || !code) return res.status(400).json({
            message: "Must have email, password, and code",
        });
        const client = getRedisClient();
        const storedCode = await client.get(`recovery:${email}`);
        if (storedCode !== code) {
            return fail(req, res, 167, { body: { message: "Invalid or expired verification code" } });
        }
        client.del(`recovery:${email}`);
        next();
    } catch(err) {
        return fail(req, res, 168, { err });
    }
}