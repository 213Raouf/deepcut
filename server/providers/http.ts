/** Erreur dont le message peut être affiché tel quel au joueur. */
export class UserError extends Error {}

export async function http(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
}

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await http(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${new URL(url).host}`);
  return (await res.json()) as T;
}
