import { readFileSync } from "node:fs";
import pg from "pg";
import type { RoomSettings } from "../shared/types";
import type { RoundAnswer } from "./engine/scoring";
import type { Taste } from "./engine/taste";
import type { Track } from "./engine/track";
import { cache } from "./cache";
import { config } from "./config";
import { decrypt, encrypt } from "./crypto";

export interface OAuthAccount {
  displayName: string | null;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface FinishedGame {
  roomCode: string;
  settings: RoomSettings;
  players: { userId: string; name: string; score: number; rank: number }[];
  rounds: { track: Track; owners: string[]; answers: Record<string, RoundAnswer> }[];
}

const pool = config.databaseUrl ? new pg.Pool({ connectionString: config.databaseUrl, max: 10 }) : null;
pool?.on("error", (e) => console.error("[postgres]", e.message));

/** Repli en mémoire : les jetons y restent chiffrés, comme en base. */
const memoryAccounts = new Map<string, string>();

export async function initDb() {
  if (!pool) return;
  // Requête unique, donc une seule transaction : le verrou évite que deux instances créent les tables en même temps.
  await pool.query(`SELECT pg_advisory_xact_lock(7337);\n${readFileSync("server/schema.sql", "utf8")}`);
  console.log("[postgres] connecté");
}

export async function getAccount(userId: string): Promise<OAuthAccount | null> {
  if (!pool) {
    const v = memoryAccounts.get(userId);
    return v ? (JSON.parse(decrypt(v)) as OAuthAccount) : null;
  }
  const { rows } = await pool.query(
    "SELECT * FROM connected_accounts WHERE user_id = $1 AND provider = 'spotify'", [userId]);
  const r = rows[0];
  if (!r) return null;
  return {
    displayName: r.display_name,
    accessToken: decrypt(r.access_token_encrypted),
    refreshToken: decrypt(r.refresh_token_encrypted),
    expiresAt: r.expires_at.getTime(),
  };
}

export async function saveAccount(userId: string, a: OAuthAccount) {
  if (!pool) {
    memoryAccounts.set(userId, encrypt(JSON.stringify(a)));
    return;
  }
  await pool.query(
    `INSERT INTO connected_accounts VALUES ($1, 'spotify', $2, $3, $4, $5)
     ON CONFLICT (user_id, provider) DO UPDATE SET display_name = $2,
       access_token_encrypted = $3, refresh_token_encrypted = $4, expires_at = $5`,
    [userId, a.displayName, encrypt(a.accessToken), encrypt(a.refreshToken), new Date(a.expiresAt)]);
}

export async function deleteAccount(userId: string) {
  memoryAccounts.delete(userId);
  await pool?.query("DELETE FROM connected_accounts WHERE user_id = $1 AND provider = 'spotify'", [userId]);
}

const TASTE_TTL = 180 * 86_400;

export async function loadTaste(userId: string): Promise<Taste | null> {
  if (!pool) return cache.get<Taste>(`taste:${userId}`);
  const { rows } = await pool.query("SELECT data FROM taste_profiles WHERE user_id = $1", [userId]);
  return rows[0]?.data ?? null;
}

export async function storeTaste(userId: string, t: Taste) {
  // Un profil remis à zéro est effacé, pas conservé vide.
  const empty = !t.swipes.length && !t.scenes.length;
  if (!pool) return empty ? cache.del(`taste:${userId}`) : cache.set(`taste:${userId}`, t, TASTE_TTL);
  if (empty) return void (await pool.query("DELETE FROM taste_profiles WHERE user_id = $1", [userId]));
  await pool.query(
    `INSERT INTO taste_profiles (user_id, data) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data = $2, updated_at = now()`, [userId, t]);
}

export async function saveGame(g: FinishedGame) {
  if (!pool) return;
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    for (const p of g.players) {
      await c.query(
        `INSERT INTO users (id, username) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET username = $2, seen_at = now()`, [p.userId, p.name]);
    }
    const { rows } = await c.query("INSERT INTO games (room_code, settings) VALUES ($1, $2) RETURNING id",
      [g.roomCode, g.settings]);
    const gameId = rows[0].id;
    for (const p of g.players) {
      await c.query("INSERT INTO game_players VALUES ($1, $2, $3, $4)", [gameId, p.userId, p.score, p.rank]);
    }
    for (const [i, r] of g.rounds.entries()) {
      const t = r.track;
      await c.query(
        `INSERT INTO tracks VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET popularity_score = excluded.popularity_score`,
        [t.id, t.isrc, t.title, t.artists, t.album, t.year, t.popularity, t.deezerId, t.youtubeId, t.coverUrl]);
      await c.query("INSERT INTO round_results VALUES ($1, $2, $3, $4, $5)",
        [gameId, i + 1, t.id, r.owners, r.answers]);
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
