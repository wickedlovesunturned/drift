import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

/**
 * Custom dropdown. A native <select> opens the WebView's own popup list,
 * which doesn't match the app.
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
  className = "",
  ariaLabel,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpenState] = useState(false);
  // The list stays mounted for a short exit animation after it closes.
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<number | null>(null);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];

  const openRef = useRef(false);
  const setOpen = useCallback((next: boolean | ((v: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(openRef.current) : next;
    if (value === openRef.current) return;
    openRef.current = value;
    if (leaveTimer.current != null) {
      window.clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    if (value) {
      setLeaving(false);
    } else {
      setLeaving(true);
      leaveTimer.current = window.setTimeout(() => {
        leaveTimer.current = null;
        setLeaving(false);
      }, 110);
    }
    setOpenState(value);
  }, []);

  useEffect(
    () => () => {
      if (leaveTimer.current != null) window.clearTimeout(leaveTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!open) return;
    setActive(selectedIndex);
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const listH = Math.min(options.length * 34 + 10, 300);
    const up = r.bottom + listH + 8 > window.innerHeight && r.top - listH - 8 > 0;
    setPos({ left: r.left, top: up ? r.top - listH - 4 : r.bottom + 4, width: r.width, up });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t) || listRef.current?.contains(t)) return;
      setOpen(false);
    }
    const close = () => setOpen(false);
    // Scrolling the page closes the list, but scrolling the list itself doesn't.
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open, setOpen]);

  // The list lives in a portal; keep clicks on it from reaching "click outside"
  // handlers of whatever panel the select sits in (e.g. the Auto DJ popover).
  useEffect(() => {
    const el = listRef.current;
    if (!open || !el) return;
    const stop = (e: MouseEvent) => e.stopPropagation();
    el.addEventListener("mousedown", stop);
    return () => el.removeEventListener("mousedown", stop);
  }, [open, pos]);

  useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function pick(i: number) {
    const o = options[i];
    setOpen(false);
    buttonRef.current?.focus();
    // Low priority, so a page that re-renders a big list on change (genres)
    // never blocks the dropdown from closing smoothly.
    if (o && o.value !== value) startTransition(() => onChange(o.value));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
      }
      return;
    }
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(active);
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`ui-select${open ? " open" : ""} ${className}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKeyDown}
      >
        <span className="ui-select-value">{selected?.label}</span>
        <svg className="ui-select-chevron" width="12" height="12" viewBox="0 0 24 24" aria-hidden>
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {(open || leaving) &&
        createPortal(
          <div
            ref={listRef}
            className={`ui-select-list${pos?.up ? " up" : ""}${open ? "" : " leaving"}`}
            role="listbox"
            style={pos ? { left: pos.left, top: pos.top, minWidth: pos.width } : { visibility: "hidden" }}
          >
            {options.map((o, i) => (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                data-i={i}
                aria-selected={o.value === value}
                className={`ui-select-option${i === active ? " active" : ""}${o.value === value ? " selected" : ""}`}
                onMouseMove={() => active !== i && setActive(i)}
                onClick={() => open && pick(i)}
              >
                <span>{o.label}</span>
                {o.value === value && (
                  <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden>
                    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
