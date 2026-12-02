import { ADMIN } from "../config/index.js";
import { fail } from "../utils/apiLog.js";

export default async function VerifyAdmin(req, res, next){
    if (req.role != ADMIN) {
        req.admin = false;
        return fail(req, res, 176, { body: { message: "Invalid permissions." } });
    }
    req.admin = true;
    next();
}
