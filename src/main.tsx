import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import { SettingsProvider } from "./features/settings/SettingsContext";
import { PlayerProvider } from "./features/player/PlayerContext";
import { SongMenuProvider } from "./features/songmenu/SongMenu";
import { FavoritesProvider } from "./features/library/FavoritesContext";
import { UpdaterProvider } from "./features/updates/UpdaterContext";
import { ThemeProvider } from "./features/theme/ThemeContext";
import { applyTheme, loadTheme } from "./features/theme/theme";
import "./styles.css";
import { ConfirmDialogHost } from "./features/dialog/ConfirmDialog";
import { installTooltips } from "./features/ui/tooltip";

// Paint the saved theme before React renders so there is no flash of the default colors.
applyTheme(loadTheme());

// Desktop app — drift-styled tooltips instead of the WebView's native ones.
installTooltips();

// Desktop app — block the browser/WebView default context menu.
document.addEventListener("contextmenu", (e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HashRouter>
      <UpdaterProvider>
        <SettingsProvider>
          <FavoritesProvider>
            <PlayerProvider>
              <SongMenuProvider>
                <ThemeProvider>
                  <App />
                  <ConfirmDialogHost />
                </ThemeProvider>
              </SongMenuProvider>
            </PlayerProvider>
          </FavoritesProvider>
        </SettingsProvider>
      </UpdaterProvider>
    </HashRouter>
  </React.StrictMode>,
);
