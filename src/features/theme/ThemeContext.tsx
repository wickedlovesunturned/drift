import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { applyTheme, loadTheme, saveTheme, type Theme } from "./theme";
import { ThemeEditor } from "./ThemeEditor";

interface ThemeContextValue {
  theme: Theme;
  editorOpen: boolean;
  openEditor: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [editorOpen, setEditorOpen] = useState(false);

  const openEditor = useCallback(() => setEditorOpen(true), []);

  const commit = useCallback((next: Theme) => {
    setTheme(next);
    saveTheme(next);
    applyTheme(next);
    setEditorOpen(false);
  }, []);

  const cancel = useCallback(() => {
    applyTheme(theme); // drop the live preview
    setEditorOpen(false);
  }, [theme]);

  const value = useMemo(() => ({ theme, editorOpen, openEditor }), [theme, editorOpen, openEditor]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
      {editorOpen && <ThemeEditor initial={theme} onApply={commit} onCancel={cancel} />}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
