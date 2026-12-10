import { createContext, useContext, type ReactNode } from "react";

/**
 * Flat settings list: titled sections of rows, label on the left, control on the right.
 * A search query filters rows by their text; sections with no matching rows hide via CSS.
 */

const QueryContext = createContext("");
const SectionTitleContext = createContext("");

export const SettingsSearchProvider = QueryContext.Provider;

function matches(query: string, ...texts: (string | undefined)[]) {
  if (!query) return true;
  const q = query.toLowerCase();
  return texts.some((t) => t?.toLowerCase().includes(q));
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SectionTitleContext.Provider value={title}>
      <section className="s-section">
        <h2>{title}</h2>
        {children}
      </section>
    </SectionTitleContext.Provider>
  );
}

interface RowProps {
  label: ReactNode;
  /** Plain-text version of the label, used for search when `label` isn't a string. */
  searchText?: string;
  description?: ReactNode;
  keywords?: string;
  /** Control column (toggle, input, button…). */
  children?: ReactNode;
  /** Stack the control under the label instead of beside it. */
  stacked?: boolean;
}

export function Row({ label, searchText, description, keywords, children, stacked }: RowProps) {
  const query = useContext(QueryContext);
  const section = useContext(SectionTitleContext);
  const text = searchText ?? (typeof label === "string" ? label : "");
  const desc = typeof description === "string" ? description : "";
  const visible = matches(query, section, text, desc, keywords);

  return (
    <div className={`s-row${stacked ? " stacked" : ""}`} hidden={!visible}>
      <div className="s-row-copy">
        <div className="s-row-label">{label}</div>
        {description && <div className="s-row-desc">{description}</div>}
      </div>
      {children && <div className="s-row-control">{children}</div>}
    </div>
  );
}

/** Bare on/off switch for use inside a Row. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className={`switch${checked ? " on" : ""}`}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}
