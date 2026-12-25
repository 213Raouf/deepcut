import type { IncomingMessage, ServerResponse } from "node:http";
import { config } from "./config";
import { randomId, sign, unsign } from "./crypto";
import { deleteAccount, getAccount } from "./db";
import { media } from "./media";
import { UserError } from "./providers/http";
import { lastfmEnabled } from "./providers/lastfm";
import { authorizeUrl, completeLogin, listSources, spotifyEnabled } from "./providers/spotify";

const SESSION = "deepcut_sid";
const OAUTH = "deepcut_oauth";
const secure = config.publicUrl.startsWith("https://") ? "; Secure" : "";

function cookies(header: string | undefined): Record<string, string> {
  return Object.fromEntries((header ?? "").split(";").map((c) => {
    const i = c.indexOf("=");
    return [c.slice(0, i).trim(), c.slice(i + 1).trim()];
  }));
}
export const sessionFrom = (header: string | undefined) => unsign(cookies(header)[SESSION]);

const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
}
const redirect = (res: ServerResponse, to: string) => void res.writeHead(302, { Location: to }).end();

/** Refuse toute destination hors du site. */
const safePath = (p: string | null | undefined) => (p && /^\/(?!\/)[\w\-/]*$/.test(p) ? p : "/");

/** Traite les routes /api. Renvoie false si la requête concerne une page. */
export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/")) return false;
  const [, , route = "", arg = ""] = url.pathname.split("/");
  const sid = sessionFrom(req.headers.cookie);
  const is = (method: string, r: string, a = "") => req.method === method && route === r && arg === a;

  if (req.method === "GET" && route === "audio") media.sendAudio(arg, res);
  else if (req.method === "GET" && route === "cover") await media.sendCover(arg, res);
  else if (is("GET", "health")) json(res, 200, { ok: true });
  else if (is("GET", "session")) {
    if (!sid) res.setHeader("Set-Cookie", cookie(SESSION, sign(randomId(18)), 180 * 86_400));
    const account = sid ? await getAccount(sid).catch(() => null) : null;
    json(res, 200, { lastfm: lastfmEnabled(), spotify: { enabled: spotifyEnabled(), name: account?.displayName ?? null, connected: !!account } });
  } else if (!sid) json(res, 401, { error: "Session absente." });
  else if (is("GET", "spotify", "login")) {
    if (!spotifyEnabled()) return json(res, 404, { error: "Spotify n'est pas configuré." }), true;
    const state = randomId(18);
    res.setHeader("Set-Cookie", cookie(OAUTH, sign(`${state}~${safePath(url.searchParams.get("next"))}`), 600));
    redirect(res, authorizeUrl(state));
  } else if (is("GET", "spotify", "callback")) {
    const [state, next] = (unsign(cookies(req.headers.cookie)[OAUTH]) ?? "").split("~");
    const back = safePath(next);
    res.setHeader("Set-Cookie", cookie(OAUTH, "", 0));
    const code = url.searchParams.get("code");
    if (!state || state !== url.searchParams.get("state") || !code) return redirect(res, `${back}?spotify=refus`), true;
    try {
      await completeLogin(sid, code);
      redirect(res, `${back}?spotify=ok`);
    } catch (e) {
      console.warn("[spotify] connexion :", (e as Error).message);
      redirect(res, `${back}?spotify=erreur`);
    }
  } else if (is("GET", "spotify", "sources")) {
    try {
      json(res, 200, { sources: await listSources(sid) });
    } catch (e) {
      const known = e instanceof UserError;
      json(res, known ? 401 : 502, { error: known ? e.message : "Spotify ne répond pas." });
    }
  } else if (is("POST", "spotify", "disconnect")) {
    await deleteAccount(sid);
    json(res, 200, { ok: true });
  } else json(res, 404, { error: "Route inconnue." });
  return true;
}
