import { Redis } from "ioredis";
import { config } from "./config";

/** Cache clé/valeur JSON avec expiration. Redis si REDIS_URL est défini, sinon mémoire. */
export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export class MemoryCache implements Cache {
  private map = new Map<string, { json: string; expires: number }>();
  constructor(private max = 20_000) {}
  async get<T>(key: string) {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (hit.expires < Date.now()) {
      this.map.delete(key);
      return null;
    }
    return JSON.parse(hit.json) as T;
  }
  async set(key: string, value: unknown, ttl: number) {
    this.map.delete(key);
    this.map.set(key, { json: JSON.stringify(value), expires: Date.now() + ttl * 1000 });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
  async del(key: string) {
    this.map.delete(key);
  }
}

class RedisCache implements Cache {
  constructor(private redis: Redis) {}
  async get<T>(key: string) {
    try {
      const v = await this.redis.get(config.redisPrefix + key);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  }
  async set(key: string, value: unknown, ttl: number) {
    await this.redis.set(config.redisPrefix + key, JSON.stringify(value), "EX", ttl).catch(() => {});
  }
  async del(key: string) {
    await this.redis.del(config.redisPrefix + key).catch(() => {});
  }
}

function connect(): Cache {
  if (!config.redisUrl) return new MemoryCache();
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
  let down = false;
  redis.on("error", (e: Error) => {
    if (!down) console.error("[redis] indisponible :", e.message);
    down = true;
  });
  redis.on("ready", () => {
    down = false;
    console.log("[redis] connecté");
  });
  return new RedisCache(redis);
}

export const cache: Cache = connect();
