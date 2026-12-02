import { createClient } from "redis";
import { event } from "./apiLog.js";
import { REDIS_URI } from "../config/index.js";

let client = null;
let connecting = null;
let reconnecting = false; // true from the first failed attempt until "ready" again
let closing = false;      // set by disconnectRedis, so a planned close isn't logged as a failure

export const connectRedis = async () => {
  if (client?.isOpen) return client;
  if (connecting) return connecting;

  connecting = (async () => {
    client = createClient({
      url: REDIS_URI,
      socket: {
        connectTimeout: 10_000,
        reconnectStrategy: (retries, cause) => {
          // Keep trying, with capped backoff. One record per batch of 10 attempts, not one per try.
          reconnecting = true;
          if (retries % 10 === 0) {
            event("redis.connection", { code: 121, err: cause, note: `redis reconnecting, attempt ${retries}` });
          }
          return Math.min(50 * 2 ** retries, 3000);
        },
      },
    });

    // While reconnecting, every attempt raises "error"; the 121 batches above cover those.
    client.on("error", (err) => { if (!reconnecting && !closing) event("redis.connection", { code: 120, err }); });
    client.on("connect", () => event("redis.connection"));
    client.on("ready", () => { reconnecting = false; event("redis.ready"); });
    client.on("end", () => { if (!closing) event("redis.connection", { code: 122 }); });

    await client.connect();
    return client;
  })();

  try {
    return await connecting;
  } finally {
    connecting = null;
  }
};

export const getRedisClient = () => {
  if (!client) throw new Error("Redis client not initialized. Call connectRedis() first.");
  if (!client.isReady) throw new Error("Redis client not ready.");
  return client;
};

export const disconnectRedis = async () => {
  if (!client) return;

  const c = client;
  client = null;
  closing = true;

  // Quit with timeout to avoid hanging shutdown.
  await Promise.race([
    c.quit(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("Redis quit timeout")), 3000)),
  ]).catch((err) => {
    event("redis.quit", { code: 123, err });
    try {
      c.disconnect();
    } catch (err2) {
      event("redis.quit", { code: 124, err: err2 });
    }
  });
  event("redis.quit");
};
