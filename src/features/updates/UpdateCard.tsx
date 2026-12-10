import { useUpdater } from "./UpdaterContext";
import { APP_NAME } from "../../lib/constants";
import { Row, Section } from "../settings/SettingsList";

/** "Updates" section of the Settings page. */
export function UpdateCard() {
  const {
    stage,
    currentVersion,
    newVersion,
    notes,
    progress,
    error,
    errorBenign,
    checkForUpdate,
    downloadAndInstall,
    restart,
  } = useUpdater();

  const busy = stage === "checking" || stage === "downloading" || stage === "installing";
  const updating = stage === "available" || stage === "downloading" || stage === "installing";

  let status = `${APP_NAME} checks on launch and updates in place. Your settings, server and queue are kept.`;
  if (stage === "current") status = "You're on the latest version.";
  else if (stage === "ready") status = `Update installed. Restart ${APP_NAME} to finish.`;
  else if (updating) status = notes ? `Version ${newVersion} is available. ${notes}` : `Version ${newVersion} is available.`;

  return (
    <Section title="Updates">
      <Row
        label={`Version ${currentVersion ?? "—"}`}
        searchText="version update"
        description={
          <>
            <span className={stage === "current" || stage === "ready" ? "s-ok" : undefined}>{status}</span>
            {stage === "error" && error && (
              <span className={errorBenign ? "" : "s-error"}>
                <br />
                {error}
              </span>
            )}
            {(stage === "downloading" || stage === "installing") && (
              <span className="update-progress">
                <span
                  className={`update-progress-fill${progress === null ? " indeterminate" : ""}`}
                  style={progress === null ? undefined : { width: `${progress}%` }}
                />
              </span>
            )}
          </>
        }
      >
        {stage === "ready" ? (
          <button className="pill-btn primary" type="button" onClick={() => void restart()}>
            Restart now
          </button>
        ) : updating ? (
          <button className="pill-btn primary" type="button" disabled={busy} onClick={() => void downloadAndInstall()}>
            {stage === "downloading"
              ? progress === null
                ? "Downloading…"
                : `Downloading… ${progress}%`
              : stage === "installing"
                ? "Installing…"
                : `Update to ${newVersion}`}
          </button>
        ) : (
          <button className="pill-btn" type="button" disabled={busy} onClick={() => void checkForUpdate()}>
            {stage === "checking" ? "Checking…" : "Check for updates"}
          </button>
        )}
      </Row>
    </Section>
  );
}
