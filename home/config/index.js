import * as dotenv from 'dotenv';
import fs from 'fs';

dotenv.config();

// Secrets are read by loadSecrets(), called at the start of startup, so a missing file becomes a
// startup record (code 101) instead of a crash at import time. ES module exports are live
// bindings, so importers see these values once loadSecrets() has run.
let REDIS_URI, POSTGRES_WORKER_URI, PRIVATE_KEY, PUBLIC_KEY, MAILJET_API_KEY, MAILJET_SECRET, USER, ADMIN;

const readSecret = (name) => fs.readFileSync(`/run/secrets/${name}`, 'utf-8').trim();

function loadSecrets() {
    const postgres_worker_pwd = readSecret('postgres_worker_secret');
    readSecret('postgres_readonly_secret'); // not used yet; still required, as before
    const redis_pwd = readSecret('redis_secret');
    PRIVATE_KEY = readSecret('jwt_private');
    PUBLIC_KEY = readSecret('jwt_public');
    MAILJET_API_KEY = readSecret('mailjet_api_key');
    MAILJET_SECRET = readSecret('mailjet_secret');
    USER = readSecret('user_secret');
    ADMIN = readSecret('admin_secret');
    REDIS_URI = `redis://api:${redis_pwd}@redis:6379`;
    POSTGRES_WORKER_URI = `postgresql://worker:${postgres_worker_pwd}@postgres:5432/apidb`;
}

const {
    PORT,
    TOKEN_EXPIRY_MINS,
    API_DOMAIN,
    DOMAIN
} = process.env;

export {
    loadSecrets,
    REDIS_URI,
    POSTGRES_WORKER_URI,
    PORT,
    PRIVATE_KEY,
    PUBLIC_KEY,
    ADMIN,
    USER,
    TOKEN_EXPIRY_MINS,
    MAILJET_API_KEY,
    MAILJET_SECRET,
    API_DOMAIN,
    DOMAIN
};
