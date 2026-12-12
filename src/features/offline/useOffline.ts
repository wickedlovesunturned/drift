import { useEffect, useSyncExternalStore } from "react";
import { checkConnectivity, loadOffline, offlineStore } from "../../lib/offline";
import { useSettings } from "../settings/SettingsContext";

export function useOffline() {
  return useSyncExternalStore(offlineStore.subscribe, offlineStore.get);
}

/**
 * Loads the download index and keeps the online flag current: checks on start, when the
 * OS reports a network change, and every 20s while the server is unreachable.
 */
export function useConnectivity() {
  const { auth } = useSettings();
  const { online } = useOffline();

  useEffect(() => {
    void loadOffline();
  }, []);

  useEffect(() => {
    if (!auth) return;
    void checkConnectivity(auth);
    const recheck = () => void checkConnectivity(auth);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    return () => {
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", recheck);
    };
  }, [auth]);

  useEffect(() => {
    if (!auth || online) return;
    const id = window.setInterval(() => void checkConnectivity(auth), 20_000);
    return () => window.clearInterval(id);
  }, [auth, online]);
}
