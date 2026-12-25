import { createServer } from "node:http";
import next from "next";
import { Server } from "socket.io";
import type { ClientEvents, ServerEvents } from "../shared/types";
import { handleApi, sessionFrom } from "./api";
import { config } from "./config";
import { initDb } from "./db";
import { RoomManager } from "./manager";

await initDb();

const http = createServer();
const app = next({ dev: !config.production, httpServer: http, port: config.port, hostname: "0.0.0.0" });
const page = app.getRequestHandler();
await app.prepare();

http.on("request", (req, res) => {
  if (req.url?.startsWith("/socket.io/")) return;
  handleApi(req, res)
    .then((handled) => (handled ? undefined : page(req, res)))
    .catch((e) => {
      console.error("[http]", e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
});

const io = new Server<ClientEvents, ServerEvents>(http, {
  serveClient: false,
  maxHttpBufferSize: 20_000,
  pingInterval: 10_000,
  pingTimeout: 8000,
  destroyUpgrade: false,
  // Une page tierce ne doit pas pouvoir jouer avec la session du visiteur.
  allowRequest: (req, ok) => {
    const { origin, host } = req.headers;
    ok(null, !origin || origin === config.publicUrl || URL.parse(origin)?.host === host);
  },
});
const rooms = new RoomManager(io);

io.use((socket, go) => {
  const sid = sessionFrom(socket.handshake.headers.cookie);
  if (!sid) return go(new Error("session"));
  socket.data.sid = sid;
  go();
});
io.on("connection", (socket) => rooms.attach(socket));

http.listen(config.port, () => console.log(`Deepcut écoute sur ${config.publicUrl}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    io.close();
    http.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
