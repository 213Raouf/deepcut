const BARS = [["#FF7A59", 9], ["#5CC8FF", 17], ["#FFD255", 12], ["#B7E35F", 20], ["#C99BFF", 8]] as const;

export function Logo({ large = false }: { large?: boolean }) {
  return (
    <span className={`flex items-center gap-2.5 font-extrabold tracking-tight ${large ? "text-2xl" : "text-lg"}`}>
      <svg viewBox="0 0 27 22" aria-hidden className={large ? "h-6" : "h-5"}>
        {BARS.map(([c, h], i) => <rect key={c} x={i * 5.75} y={(22 - h) / 2} width="3.5" height={h} rx="1.75" fill={c} />)}
      </svg>
      Deepcut
    </span>
  );
}
