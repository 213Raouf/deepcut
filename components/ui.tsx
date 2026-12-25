"use client";
import type { ReactNode } from "react";
import type { PlayerView, ProfileSection, Provider } from "@/shared/types";

const PROVIDERS: Record<Provider, { label: string; color: string }> = {
  spotify: { label: "Spotify", color: "#1ED760" },
  youtube: { label: "YouTube", color: "#FF5B5B" },
  deezer: { label: "Deezer", color: "#B77BFF" },
  lastfm: { label: "Last.fm", color: "#FF9F43" },
};
export const SECTIONS: Record<ProfileSection, { label: string; origin: string }> = {
  favorites: { label: "Favoris", origin: "dans ses favoris" },
  top: { label: "Les plus écoutés", origin: "parmi ses plus écoutés" },
  artists: { label: "Artistes suivis", origin: "via ses artistes suivis" },
  albums: { label: "Albums", origin: "dans ses albums" },
  playlists: { label: "Playlists", origin: "dans ses playlists" },
};

export const providerLabel = (p: Provider) => PROVIDERS[p].label;

export function ProviderBadge({ provider }: { provider: Provider }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted">
      <span className="size-2 rounded-full" style={{ background: PROVIDERS[provider].color }} />
      {PROVIDERS[provider].label}
    </span>
  );
}

export function Avatar({ player, size = 40, dim = false }: { player: PlayerView; size?: number; dim?: boolean }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-extrabold text-ground transition-opacity"
      style={{ width: size, height: size, fontSize: size * 0.4, background: player.color, opacity: dim || !player.connected ? 0.4 : 1 }}
    >
      {[...player.name][0]?.toUpperCase()}
    </span>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: {
  label: string; value: T; disabled?: boolean;
  options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-sm font-medium text-muted">{label}</legend>
      <div className="flex gap-1 rounded-xl bg-raised p-1">
        {options.map((o) => (
          <button
            key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
            className={`min-h-10 min-w-0 flex-1 rounded-lg px-2 text-sm font-semibold transition disabled:cursor-default
              ${o.value === value ? "bg-line text-ink" : "text-muted enabled:hover:text-ink"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className={`flex items-start justify-between gap-4 ${disabled ? "" : "cursor-pointer"}`}>
      <span className="text-sm">
        <span className="font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full bg-line transition-colors
        after:absolute after:left-1 after:top-1 after:size-4 after:rounded-full after:bg-ink after:transition-transform
        peer-checked:bg-accent peer-checked:after:translate-x-4 peer-checked:after:bg-ground
        peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
    </label>
  );
}

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="text-sm font-medium text-bad">{children}</p> : null;

export const names = (ids: string[], players: PlayerView[]) =>
  new Intl.ListFormat("fr").format(ids.map((id) => players.find((p) => p.id === id)?.name ?? "un joueur parti"));

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

const STYLES: Record<string, string> = {
  rnb: "R&B", rai: "Raï", chaabi: "Chaâbi", kpop: "K-pop", citypop: "City pop", bossa: "Bossa nova", rumba: "Rumba congolaise",
  afro: "Afro", electro: "Électro", funk: "Funk brésilien", folk: "Folk et traditions", gnawa: "Gnaoua",
};
export const styleLabel = (s: string) => STYLES[s] ?? s[0]!.toUpperCase() + s.slice(1);

export function nicheLabel(popularity: number | null): string {
  if (popularity === null) return "Introuvable au catalogue";
  if (popularity < 20) return "Très obscur";
  if (popularity < 40) return "Confidentiel";
  if (popularity < 60) return "Connu des initiés";
  if (popularity < 80) return "Populaire";
  return "Tube";
}
