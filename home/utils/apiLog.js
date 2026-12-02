// The api's logger. Routes must match the api rows in logsrv/vector/allowed.csv; a path that
// isn't listed is recorded as "*". Add a route there before adding it here.
import { createLog } from "./log.js";

const ROUTES = [
    "/", "/healthz", "/readyz",
    "/auth/send-code", "/auth/register", "/auth/login", "/auth/user", "/auth/admin",
    "/auth/logout", "/auth/delete", "/auth/send-recovery", "/auth/forgot",
    "/chat/new", "/chat/read", "/chat/delete",
    "/resource/projects", "/resource/blog_list", "/resource/blog", "/resource/about", "/resource/contact",
];

export const { event, requestLogger, fail, errorHandler } = createLog({ service: "api", routes: ROUTES });
