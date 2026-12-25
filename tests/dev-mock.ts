/** Lance l'app en développement avec le catalogue simulé : aucun accès réseau ni clé requis. */
import { spawn } from "node:child_process";
import { MOCK_LINKS, startMock } from "./mock-upstream";

const { env, server } = await startMock();
console.log("Catalogue simulé. Playlists à coller dans un salon :");
Object.values(MOCK_LINKS).forEach((l) => console.log("  ", l));
const app = spawn("npm", ["run", "dev"], { stdio: "inherit", env: { ...process.env, ...env } });
process.on("SIGINT", () => app.kill("SIGINT"));
app.on("exit", (code) => {
  server.close();
  process.exit(code ?? 0);
});
