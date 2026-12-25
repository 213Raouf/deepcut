import { spawn, type ChildProcess } from "node:child_process";

/** Lance le build de production sur un port donné. */
export class TestApp {
  readonly url: string;
  private child: ChildProcess | null = null;
  constructor(private port: number, private env: Record<string, string>) {
    this.url = `http://127.0.0.1:${port}`;
  }
  async boot() {
    this.child = spawn("node", ["dist/server.mjs"], {
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, ...this.env, NODE_ENV: "production", PORT: String(this.port), PUBLIC_URL: this.url, APP_SECRET: "x".repeat(40) },
    });
    for (let i = 0; i < 80; i++) {
      if (await fetch(`${this.url}/api/health`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("Le serveur ne démarre pas");
  }
  async crash() {
    const gone = new Promise((r) => this.child!.once("exit", r));
    this.child!.kill("SIGKILL");
    await gone;
  }
  stop() {
    this.child?.kill();
  }
}
