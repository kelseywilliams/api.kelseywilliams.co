import { getRedisClient } from '../utils/redis.js';
import { fail } from '../utils/apiLog.js';
export default async function ValidateRegisterCode(req, res, next){
    try {
        const  { email, code } = req.body;
        if (!email || !code) return res.status(400).json({
            message: "Missing email or code",
        });
        const client = getRedisClient();
        const storedCode = await client.get(`verify:${email}`);
        if (storedCode !== code) {
            return fail(req, res, 164, { body: { message: "Invalid or expired verification code" } });
        }
        client.del(`verify:${email}`);
        next();
    } catch(err) {
        return fail(req, res, 165, { err });
    }
}