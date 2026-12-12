import { useEffect, useState, type FormEvent } from "react";
import { useSettings, type AppSettings } from "./SettingsContext";
import { invoke } from "@tauri-apps/api/core";
import { APP_NAME, SERVER_URL_EXAMPLE } from "../../lib/constants";
import { getLastFmSession } from "../../lib/lastfm";
import { UpdateCard } from "../updates/UpdateCard";
import { Row, Section, SettingsSearchProvider, Switch } from "./SettingsList";
import { usePlayer, type AutoDjMode, type ReplayGainMode } from "../player/PlayerContext";
import { validateToken } from "../../lib/listenbrainz";
import { useNavigate } from "react-router-dom";
import { useOffline } from "../offline/useOffline";
import { formatBytesShort } from "../offline/DownloadsPage";
import { useTheme } from "../theme/ThemeContext";
import { Select } from "../ui/Select";

interface DiscordStatus {
  connected: boolean;
  enabled: boolean;
  lastError?: string | null;
}

export function SettingsPage() {
  const { theme, openEditor } = useTheme();
  const { settings, save } = useSettings();
  const { autoDjEnabled, autoDjMode, setAutoDjEnabled, setAutoDjMode, playbackPrefs, setPlaybackPrefs } = usePlayer();
  const navigate = useNavigate();
  const { entries: downloads } = useOffline();
  const downloadBytes = [...downloads.values()].reduce((n, e) => n + e.size, 0);
  const [connectingLb, setConnectingLb] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [form, setForm] = useState<AppSettings>({ ...settings, lastFmPassword: "" });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connectingLastFm, setConnectingLastFm] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discord, setDiscord] = useState<DiscordStatus | null>(null);

  useEffect(() => {
    setForm((prev) => ({ ...prev, ...settings, lastFmPassword: prev.lastFmPassword }));
  }, [settings]);

  useEffect(() => {
    void invoke<DiscordStatus>("discord_status")
      .then(setDiscord)
      .catch(() => undefined);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await save({
        ...form,
        serverUrl: form.serverUrl.trim(),
      });
      setMessage("Settings saved.");
      try {
        const status = await invoke<DiscordStatus>("discord_status");
        setDiscord(status);
      } catch {
        /* ignore */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function onTestDiscord() {
    setTesting(true);
    setError(null);
    setMessage(null);
    try {
      await save({
        ...form,
        serverUrl: form.serverUrl.trim(),
        discordShowListening: true,
      });
      const status = await invoke<DiscordStatus>("discord_test");
      setDiscord(status);
      setMessage(
        status.connected
          ? `Discord connected. Check your Discord profile for a ${APP_NAME} test presence.`
          : "Discord test ran but is not connected.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  }

  async function onConnectLastFm() {
    setConnectingLastFm(true);
    setError(null);
    setMessage(null);
    try {
      const sessionKey = await getLastFmSession(
        form.lastFmApiKey,
        form.lastFmApiSecret,
        form.lastFmUsername,
        form.lastFmPassword,
      );
      const saved = await save({
        ...form,
        serverUrl: form.serverUrl.trim(),
        lastFmSessionKey: sessionKey,
        lastFmScrobbleEnabled: true,
      });
      setForm({ ...saved, lastFmPassword: "" });
      setMessage("Last.fm connected. Scrobbling is enabled.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingLastFm(false);
    }
  }

  async function onConnectListenBrainz() {
    setConnectingLb(true);
    setError(null);
    setMessage(null);
    try {
      const user = await validateToken(form.listenBrainzToken);
      const saved = await save({
        ...form,
        serverUrl: form.serverUrl.trim(),
        listenBrainzToken: form.listenBrainzToken.trim(),
        listenBrainzEnabled: true,
      });
      setForm({ ...saved, lastFmPassword: "" });
      setMessage(user ? `ListenBrainz connected as ${user}.` : "ListenBrainz connected.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingLb(false);
    }
  }

  const lastFmConnected = Boolean(form.lastFmSessionKey.trim());

  // The password field is write-only, so it never counts as an unsaved change on its own.
  const dirty = (Object.keys(settings) as (keyof AppSettings)[]).some(
    (key) => key !== "lastFmPassword" && form[key] !== settings[key],
  );

  const field = (key: keyof AppSettings, type = "text", placeholder?: string) => (
    <input
      className="s-input"
      type={type}
      placeholder={placeholder}
      value={String(form[key] ?? "")}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      spellCheck={false}
    />
  );

  const themeSwatch = theme.colors.length
    ? `linear-gradient(${theme.angle}deg, ${theme.colors.join(", ")}${theme.colors.length === 1 ? `, ${theme.colors[0]}` : ""})`
    : "var(--base)";

  return (
    <div className="settings-page">
      <header className="s-header">
        <h1>Settings</h1>
        <div className={`s-search${searchOpen ? " open" : ""}`}>
          {searchOpen && (
            <input
              autoFocus
              placeholder="Search settings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  setSearchOpen(false);
                }
              }}
              onBlur={() => {
                if (!query) setSearchOpen(false);
              }}
            />
          )}
          <button
            type="button"
            className="icon-btn"
            title="Search settings"
            onClick={() => setSearchOpen((open) => !open || Boolean(query))}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>
        </div>
      </header>

      <SettingsSearchProvider value={query.trim()}>
        <form className="s-list" onSubmit={onSubmit}>
          <Section title="Server">
            <Row label="Server URL" description="Your Navidrome or Subsonic server." keywords="navidrome subsonic address">
              {field("serverUrl", "url", SERVER_URL_EXAMPLE)}
            </Row>
            <Row label="Username" keywords="login account">
              {field("username")}
            </Row>
            <Row label="Password" keywords="login account">
              {field("password", "password")}
            </Row>
          </Section>

          <Section title="Playback">
            <Row
              label="Autoplay"
              description="When your queue ends, keep playing music related to what you were listening to."
              keywords="auto dj queue similar"
            >
              <Switch checked={autoDjEnabled} onChange={setAutoDjEnabled} label="Autoplay" />
            </Row>
            <Row label="Autoplay picks from" description="Where related songs come from." keywords="auto dj similar genre random">
              <Select<AutoDjMode>
                className="s-select"
                value={autoDjMode}
                disabled={!autoDjEnabled}
                onChange={setAutoDjMode}
                ariaLabel="Autoplay picks from"
                options={[
                  { value: "similar", label: "Similar songs" },
                  { value: "genre", label: "Same genre" },
                  { value: "random", label: "Anything" },
                ]}
              />
            </Row>
            <Row
              label="Gapless playback"
              description="Start the next song the instant the current one ends, with no silence in between."
              keywords="gap seamless album transition"
            >
              <Switch
                checked={playbackPrefs.gapless}
                onChange={(gapless) => setPlaybackPrefs({ gapless })}
                label="Gapless playback"
              />
            </Row>
            <Row
              label="Crossfade"
              description="Fade the next song in while the current one fades out."
              keywords="fade transition mix blend overlap"
            >
              <Select<number>
                className="s-select"
                value={playbackPrefs.crossfadeSec}
                onChange={(crossfadeSec) => setPlaybackPrefs({ crossfadeSec })}
                ariaLabel="Crossfade"
                options={[
                  { value: 0, label: "Off" },
                  ...[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => ({
                    value: n,
                    label: `${n} second${n === 1 ? "" : "s"}`,
                  })),
                ]}
              />
            </Row>
            {playbackPrefs.crossfadeSec > 0 && (
              <Row
                label="Keep albums gapless"
                description="Don't crossfade between songs from the same album, so live albums and mixes flow as recorded."
                keywords="crossfade album gapless"
              >
                <Switch
                  checked={playbackPrefs.crossfadeSkipAlbum}
                  onChange={(crossfadeSkipAlbum) => setPlaybackPrefs({ crossfadeSkipAlbum })}
                  label="Keep albums gapless"
                />
              </Row>
            )}
            <Row
              label="Volume levelling"
              searchText="Volume levelling ReplayGain"
              description="Uses ReplayGain tags so every song plays at a similar loudness. Auto uses album gain when you play an album in order."
              keywords="replaygain normalize normalise loudness gain"
            >
              <Select<ReplayGainMode>
                className="s-select"
                value={playbackPrefs.replayGain}
                onChange={(replayGain) => setPlaybackPrefs({ replayGain })}
                ariaLabel="Volume levelling"
                options={[
                  { value: "auto", label: "Auto" },
                  { value: "track", label: "Track" },
                  { value: "album", label: "Album" },
                  { value: "off", label: "Off" },
                ]}
              />
            </Row>
            {playbackPrefs.replayGain !== "off" && (
              <>
                <Row
                  label="Pre-amp"
                  description="Extra gain added on top of ReplayGain. Raise it if levelled songs feel too quiet."
                  keywords="replaygain preamp gain boost"
                >
                  <Select<number>
                    className="s-select"
                    value={playbackPrefs.replayGainPreamp}
                    onChange={(replayGainPreamp) => setPlaybackPrefs({ replayGainPreamp })}
                    ariaLabel="Pre-amp"
                    options={[-6, -4, -2, 0, 2, 4, 6, 8, 10, 12].map((n) => ({
                      value: n,
                      label: `${n > 0 ? `+${n}` : n} dB`,
                    }))}
                  />
                </Row>
                <Row
                  label="Prevent clipping"
                  description="Lower the gain of songs whose peaks would distort."
                  keywords="replaygain peak clip distortion"
                >
                  <Switch
                    checked={playbackPrefs.replayGainClipGuard}
                    onChange={(replayGainClipGuard) => setPlaybackPrefs({ replayGainClipGuard })}
                    label="Prevent clipping"
                  />
                </Row>
              </>
            )}
          </Section>

          <Section title="Downloads">
            <Row
              label="Downloaded music"
              description={
                downloads.size
                  ? `${downloads.size} song${downloads.size === 1 ? "" : "s"} using ${formatBytesShort(downloadBytes)}. Downloaded songs play from this device, even offline.`
                  : "Use the download button on an album or playlist to keep it on this device."
              }
              keywords="offline download storage space disk"
            >
              <button type="button" className="pill-btn" onClick={() => navigate("/downloads")}>
                Manage
              </button>
            </Row>
          </Section>

          <Section title="Listening history">
            <Row
              label="Report plays to server"
              description="Updates play counts and Recently played on your Navidrome server. Plays made offline are sent when you reconnect."
              keywords="scrobble navidrome play count recently played"
            >
              <Switch
                checked={form.serverScrobbleEnabled}
                onChange={(serverScrobbleEnabled) => setForm({ ...form, serverScrobbleEnabled })}
                label="Report plays to server"
              />
            </Row>
          </Section>

          <Section title="Artist info">
            <Row
              label="Artist photos and bios"
              description="Fills in missing artist photos, banners and bios from TheAudioDB and Wikipedia. Only the artist's name is sent."
              keywords="artist photo picture image bio biography wikipedia audiodb"
            >
              <Switch
                checked={form.artistInfoEnabled}
                onChange={(artistInfoEnabled) => setForm({ ...form, artistInfoEnabled })}
                label="Artist photos and bios"
              />
            </Row>
          </Section>

          <Section title="ListenBrainz">
            <Row
              label="Submit listens"
              description={
                form.listenBrainzEnabled && form.listenBrainzToken.trim() ? (
                  <span className="s-ok">Connected. Listens are submitted once you've listened long enough.</span>
                ) : (
                  "Add your user token below to send listens to ListenBrainz."
                )
              }
              keywords="listenbrainz scrobble musicbrainz"
            >
              <Switch
                checked={form.listenBrainzEnabled}
                onChange={(listenBrainzEnabled) => setForm({ ...form, listenBrainzEnabled })}
                label="Submit listens"
                disabled={!form.listenBrainzToken.trim()}
              />
            </Row>
            <Row
              label="User token"
              description={
                <>
                  Copy it from{" "}
                  <a href="https://listenbrainz.org/settings/" target="_blank" rel="noreferrer">
                    listenbrainz.org/settings
                  </a>
                  .
                </>
              }
              keywords="listenbrainz token"
            >
              {field("listenBrainzToken", "password", "User token")}
            </Row>
            <Row label="Check and connect" keywords="listenbrainz login validate">
              <button
                className="pill-btn"
                type="button"
                disabled={connectingLb || !form.listenBrainzToken.trim()}
                onClick={() => void onConnectListenBrainz()}
              >
                {connectingLb ? "Checking…" : "Connect"}
              </button>
            </Row>
          </Section>

          <Section title="Appearance">
            <Row
              label="Theme"
              description="Background colors, gradient, accent, and light or dark mode."
              keywords="color colour gradient dark light accent customize"
            >
              <span className="s-theme-swatch" style={{ background: themeSwatch }}>
                <span style={{ background: theme.accent }} />
              </span>
              <button type="button" className="pill-btn" onClick={openEditor}>
                Customize
              </button>
            </Row>
          </Section>

          <Section title="Discord">
            <Row
              label="Show what I'm listening to"
              description={
                discord ? (
                  <span className={discord.connected ? "s-ok" : undefined}>
                    {discord.connected ? "Connected to Discord." : "Not connected. Discord desktop must be running."}
                  </span>
                ) : (
                  "Rich Presence on your Discord profile."
                )
              }
              keywords="rich presence status"
            >
              <Switch
                checked={form.discordShowListening}
                onChange={(discordShowListening) => setForm({ ...form, discordShowListening })}
                label="Show what I'm listening to"
              />
            </Row>
            {form.discordShowListening && (
              <>
                <Row label="Application ID" description="From your app in the Discord Developer Portal." keywords="client id discord">
                  {field("discordClientId", "text", "Application ID")}
                </Row>
                <Row
                  label="Fallback image"
                  searchText="Fallback image asset key"
                  description={
                    <>
                      Name of an image under Rich Presence → Art Assets, shown when no cover art is found.
                    </>
                  }
                  keywords="asset key logo app_logo"
                >
                  {field("discordFallbackImageKey")}
                </Row>
                {discord?.lastError && (
                  <Row label="Last error" description={<span className="s-error">{discord.lastError}</span>} />
                )}
                <Row label="Test connection" description="Sends a test presence to your Discord profile." keywords="discord">
                  <button
                    className="pill-btn"
                    type="button"
                    disabled={testing || !form.discordClientId.trim()}
                    onClick={() => void onTestDiscord()}
                  >
                    {testing ? "Testing…" : "Test"}
                  </button>
                </Row>
              </>
            )}
          </Section>

          <Section title="Last.fm">
            <Row
              label="Scrobbling"
              description={
                lastFmConnected ? (
                  <span className="s-ok">Connected. Plays are scrobbled once you've listened long enough.</span>
                ) : (
                  "Connect your account below to scrobble plays."
                )
              }
              keywords="lastfm scrobble"
            >
              <Switch
                checked={form.lastFmScrobbleEnabled}
                onChange={(lastFmScrobbleEnabled) => setForm({ ...form, lastFmScrobbleEnabled })}
                label="Scrobbling"
                disabled={!lastFmConnected}
              />
            </Row>
            <Row
              label="API key"
              description={
                <>
                  Get one at{" "}
                  <a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer">
                    last.fm/api
                  </a>
                  .
                </>
              }
              keywords="lastfm"
            >
              {field("lastFmApiKey")}
            </Row>
            <Row label="Shared secret" keywords="lastfm">
              {field("lastFmApiSecret", "password")}
            </Row>
            <Row label="Last.fm username" keywords="lastfm">
              {field("lastFmUsername")}
            </Row>
            <Row label="Last.fm password" keywords="lastfm">
              {field("lastFmPassword", "password", lastFmConnected ? "Leave blank to keep session" : "Password")}
            </Row>
            <Row label={lastFmConnected ? "Reconnect account" : "Connect account"} keywords="lastfm login">
              <button
                className="pill-btn"
                type="button"
                disabled={
                  connectingLastFm ||
                  !form.lastFmApiKey.trim() ||
                  !form.lastFmApiSecret.trim() ||
                  !form.lastFmUsername.trim() ||
                  !form.lastFmPassword
                }
                onClick={() => void onConnectLastFm()}
              >
                {connectingLastFm ? "Connecting…" : lastFmConnected ? "Reconnect" : "Connect"}
              </button>
            </Row>
          </Section>

          <UpdateCard />

          <Section title="Keyboard shortcuts">
            {SHORTCUTS.map(([keys, label]) => (
              <Row key={label} label={label} keywords={`shortcut hotkey ${keys.join(" ")}`}>
                <span className="s-keys">
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </span>
              </Row>
            ))}
          </Section>

          {(error || message) && (
            <p className={error ? "s-toast error" : "s-toast"} role="status">
              {error ?? message}
            </p>
          )}

          <div className={`s-savebar${dirty ? " visible" : ""}`} aria-hidden={!dirty}>
            <span>You have unsaved changes</span>
            <button
              type="button"
              className="pill-btn"
              tabIndex={dirty ? 0 : -1}
              onClick={() => setForm({ ...settings, lastFmPassword: "" })}
            >
              Discard
            </button>
            <button type="submit" className="pill-btn primary" disabled={saving} tabIndex={dirty ? 0 : -1}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </SettingsSearchProvider>
    </div>
  );
}

const SHORTCUTS: [string[], string][] = [
  [["Space", "K"], "Play / pause"],
  [["←", "→"], "Seek 5 seconds"],
  [["J", "L"], "Seek 10 seconds"],
  [["Ctrl", "←/→"], "Previous / next track"],
  [["N", "P"], "Next / previous track"],
  [["↑", "↓"], "Volume by 5"],
  [["M"], "Mute"],
  [["S"], "Shuffle"],
  [["R"], "Repeat mode"],
  [["F"], "Favorite current song"],
  [["Q"], "Playing Next panel"],
  [["Y"], "Lyrics (side → full → off)"],
  [["Delete", "Backspace"], "Remove current from queue"],
];
