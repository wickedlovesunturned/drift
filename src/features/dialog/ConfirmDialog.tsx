import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * In-app replacement for window.confirm. The WebView's native dialog shows a
 * "tauri.localhost says" box that doesn't match the app.
 */
export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

/** Mount once near the root. */
export function ConfirmDialogHost() {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
  const [shown, setShown] = useState<Pending | null>(null);
  useEffect(() => setShown(current), [current]);

  useEffect(() => {
    if (!shown) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        settle(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        settle(true);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [shown]);

  if (!shown) return null;
  return (
    <div className="modal-backdrop confirm-host" onClick={() => settle(false)}>
      <div
        className="modal-card confirm-modal"
        role="alertdialog"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-dialog-title" className="panel-title">
          {shown.title}
        </h2>
        <p id="confirm-dialog-desc" className="confirm-modal-copy">
          {shown.message}
        </p>
        <div className="confirm-modal-actions">
          <button className="btn secondary" type="button" onClick={() => settle(false)}>
            {shown.cancelLabel ?? "Cancel"}
          </button>
          <button
            className={`btn${shown.danger ? " danger" : ""}`}
            type="button"
            onClick={() => settle(true)}
          >
            {shown.confirmLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
