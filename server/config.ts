import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const env = process.env;
const production = env.NODE_ENV === "production";

if (production && (env.APP_SECRET ?? "").length < 32) {
  throw new Error("APP_SECRET doit contenir au moins 32 caractères en production (openssl rand -hex 32).");
}

const port = Number(env.PORT) || 3000;

export const config = {
  production,
  port,
  secret: env.APP_SECRET || "deepcut-dev-secret-ne-pas-utiliser-en-production",
  publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || `http://127.0.0.1:${port}`).replace(/\/$/, ""),
  redisUrl: env.REDIS_URL || null,
  redisPrefix: env.REDIS_PREFIX || "deepcut:",
  databaseUrl: env.DATABASE_URL || null,
  spotify: {
    clientId: env.SPOTIFY_CLIENT_ID || null,
    clientSecret: env.SPOTIFY_CLIENT_SECRET || null,
  },
  lastfmKey: env.LASTFM_API_KEY || null,
  youtubeKey: env.YOUTUBE_API_KEY || null,
  /** Surchargés par les tests pour pointer vers le catalogue simulé. */
  hosts: {
    deezer: env.DEEZER_API_BASE || "https://api.deezer.com",
    spotifyOpen: env.SPOTIFY_OPEN_BASE || "https://open.spotify.com",
    spotifyApi: env.SPOTIFY_API_BASE || "https://api.spotify.com/v1",
    spotifyAccounts: env.SPOTIFY_ACCOUNTS_BASE || "https://accounts.spotify.com",
    lastfm: env.LASTFM_BASE || "https://ws.audioscrobbler.com",
    youtube: env.YOUTUBE_BASE || "https://www.youtube.com",
    youtubeApi: env.YOUTUBE_API_BASE || "https://www.googleapis.com/youtube/v3",
  },
};
