import type { Taste } from "../../server/engine/taste";

/** Le profil du joueur reste dans son navigateur ; celui des robots n'est pas gardé. */
const KEY = "deepcut:demo-taste";
export async function loadTaste(userId: string): Promise<Taste | null> {
  try {
    return userId === "moi" ? JSON.parse(localStorage.getItem(KEY) ?? "null") : null;
  } catch {
    return null;
  }
}
export async function storeTaste(userId: string, t: Taste) {
  if (userId === "moi") localStorage.setItem(KEY, JSON.stringify(t));
}
export async function saveGame() {}
