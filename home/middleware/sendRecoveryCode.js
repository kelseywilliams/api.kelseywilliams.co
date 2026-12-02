import crypto from 'crypto';
import { getRedisClient } from '../utils/redis.js';
import { getPool } from '../utils/postgres.js';
import { getMailjet } from '../utils/mailjet.js';
import { fail } from '../utils/apiLog.js';

export default async function SendRecoveryCode(req, res, next) {
    try {
        const  { email } = req.body;
        if(!email) return res.status(400).json({
            message: "Email is required."
        });

        const code = crypto.randomInt(100000, 999999).toString();
        const client = getRedisClient();
        const pool = getPool();
        const exists = await pool.query(
            'select * from users where email = $1',
            [email]
        )
        if(exists.rows.length == 0){
            return res.status(404).json({             
                message: "An account with that email couldn't be found."
            });
        }
        await client.setEx(`recovery:${email}`, 300, code);

        await getMailjet().post('send', { version: 'v3.1' }).request({
            Messages: [
                {
                    From: { Email: 'no-reply@kelseywilliams.co', Name: 'kelseywilliams.co'},
                    To: [{Email: email }],
                    Subject: 'Your account recovery code',
                    TextPart: `Your account recovery code is ${code}. Do not share this code with anyone.  This code will expire in 5 minutes.`
                },
            ],
        });
        next();
    } catch (err) {
        return fail(req, res, 169, { err });
    }
}