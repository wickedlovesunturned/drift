import { Link } from "react-router-dom";
import { useOffline } from "./useOffline";

export function OfflineBanner() {
  const { online, entries } = useOffline();
  if (online) return null;
  return (
    <div className="offline-banner" role="status">
      <span>
        Can't reach your server. {entries.size ? "Only downloaded music will play." : "Download music to listen offline."}
      </span>
      {entries.size > 0 && <Link to="/downloads">Open Downloads</Link>}
    </div>
  );
}
