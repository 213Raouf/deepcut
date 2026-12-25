"use client";
import { ArrowRight } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { fold } from "@/shared/text";
import type { GuessFeedback, Vocabulary } from "@/shared/types";
import { request } from "@/lib/socket";

interface Suggestion { key: string; main: string; sub?: string; value: string }

export function GuessBar({ index, vocab, suggestions, placeholder, onResult }: {
  index: number; vocab: Vocabulary | null; suggestions: boolean; placeholder: string;
  onResult: (f: GuessFeedback) => void;
}) {
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(-1);
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const entries = useMemo(() => [
    ...(vocab?.artists ?? []).map((a) => ({ hay: fold(a), s: { key: `a${a}`, main: a, sub: "Artiste", value: a } })),
    ...(vocab?.tracks ?? []).map(([t, a]) => ({
      hay: `${fold(t)} ${fold(a)}`, s: { key: `t${t}${a}`, main: t, sub: a, value: `${t} ${a}` },
    })),
  ], [vocab]);

  const list = useMemo<Suggestion[]>(() => {
    const q = fold(text);
    if (!suggestions || text.trim().length < 2) return [];
    return entries
      .map((e) => ({ s: e.s, at: e.hay.startsWith(q) ? 0 : e.hay.includes(` ${q}`) ? 1 : e.hay.includes(q) ? 2 : -1 }))
      .filter((e) => e.at >= 0).sort((a, b) => a.at - b.at).slice(0, 5).map((e) => e.s);
  }, [entries, text, suggestions]);

  async function send(value: string) {
    const guess = value.trim().slice(0, 80);
    if (!guess) return;
    setText("");
    setCursor(-1);
    input.current?.focus();
    try {
      const f = await request<GuessFeedback>("guess:text", { index, text: guess });
      onResult(f);
      if (f.artist || f.title) {
        setMessage("");
        navigator.vibrate?.(30);
      } else {
        setMessage(f.close ? `Tu brûles : « ${guess} » est presque bon.` : `« ${guess} », ce n'est pas ça.`);
        setShake((n) => n + 1);
        navigator.vibrate?.([20, 40, 20]);
      }
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  function onKey(e: KeyboardEvent) {
    if (!list.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = list.length + 1;
      setCursor((c) => ((c + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
    } else if (e.key === "Escape") setCursor(-1);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void send(list[cursor]?.value ?? text);
  }

  return (
    <form onSubmit={submit} className="relative">
      {list.length > 0 && (
        <ul id="suggestions" role="listbox" className="absolute inset-x-0 bottom-full z-20 mb-2 overflow-hidden rounded-xl border border-line bg-card shadow-2xl shadow-black/60">
          {list.map((s, i) => (
            <li key={s.key} id={`s${i}`} role="option" aria-selected={i === cursor}>
              <button type="button" tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={() => void send(s.value)}
                className={`flex min-h-11 w-full items-baseline gap-2 px-4 py-2.5 text-left hover:bg-line ${i === cursor ? "bg-line" : ""}`}>
                <span className="truncate font-semibold">{s.main}</span>
                <span className="truncate text-sm text-muted">{s.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div key={shake} className="relative" style={shake ? { animation: "shake 160ms 2" } : undefined}>
        <input ref={input} autoFocus value={text} maxLength={80} aria-label="Ta réponse" placeholder={placeholder}
          onChange={(e) => { setText(e.target.value); setCursor(-1); }} onKeyDown={onKey}
          role="combobox" aria-expanded={list.length > 0} aria-controls="suggestions"
          aria-activedescendant={cursor >= 0 ? `s${cursor}` : undefined}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send"
          className="field min-h-14 pr-14 text-lg" />
        <button aria-label="Valider" disabled={!text.trim()}
          className="absolute right-2 top-2 grid size-10 place-items-center rounded-lg bg-accent text-ground transition disabled:bg-line disabled:text-muted">
          <ArrowRight size={20} />
        </button>
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 truncate text-sm text-muted">{message}</p>
    </form>
  );
}
