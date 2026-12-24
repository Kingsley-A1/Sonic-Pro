import { useEffect, useRef } from "react";

/** The opening of the tune, drawn as falling tiles. Every song's picture is its own music. */
export function Art({ shape }: { shape: string }) {
  const n = 9;
  return (
    <svg className="art" viewBox="0 0 54 54" aria-hidden="true">
      {[...shape.slice(0, n)].map((d, i) => (
        <rect key={i} x={4 + Math.round((Number(d) / 9) * 3) * 12} y={47 - i * 5.6} width="10" height="4.200" rx="1.300" opacity={1 - i * 0.075} />
      ))}
    </svg>
  );
}

export function Stars({ n, big = false }: { n: number; big?: boolean }) {
  return (
    <span className={big ? "stars big" : "stars"} role="img" aria-label={n || big ? `${n} of 3 stars` : "No stars yet"}>
      {[0, 1, 2].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={i < n ? "got" : ""} style={{ animationDelay: `${0.25 + i * 0.28}s` }} aria-hidden="true">
          <path d="m12 2.500 2.950 6.180 6.800.9-4.970 4.700 1.240 6.750L12 17.750 5.980 21.030l1.240-6.750-4.970-4.700 6.800-.9z" />
        </svg>
      ))}
    </span>
  );
}

export function Heart({ on, title, onClick }: { on: boolean; title: string; onClick: () => void }) {
  return (
    <button className="heart" aria-pressed={on} aria-label={`Love ${title}`} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <path d="M12 20.200C6 15.900 3.200 12.700 3.200 9.200a4.700 4.700 0 0 1 8.800-2.300 4.700 4.700 0 0 1 8.800 2.300c0 3.500-2.800 6.700-8.800 11Z" />
      </svg>
    </button>
  );
}

/** A panel over the page. The browser's own dialog keeps focus inside and closes on Escape. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={label} onCancel={(e) => (e.preventDefault(), onClose())} onClick={(e) => e.target === ref.current && onClose()}>
      <div>{children}</div>
    </dialog>
  );
}

export function Pick<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="pick" role="group" aria-label={label}>
      {options.map(([v, name]) => (
        <button key={v} aria-pressed={v === value} onClick={() => onPick(v)}>{name}</button>
      ))}
    </div>
  );
}
