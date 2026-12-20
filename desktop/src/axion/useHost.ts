import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bootstrap, hostStatus as fetchHostStatus, normalizeBridgeError, onHostStatus, restartHost } from "./bridge";
import type { HostStatus } from "./types";

const unavailable = (message: string): HostStatus => ({
  running: false,
  phase: "unavailable",
  hostPath: null,
  runtime: "not connected",
  error: message,
  probe: null,
  stderrTail: [],
  protocolVersion: "1",
});

export interface HostController {
  status: HostStatus | null;
  loading: boolean;
  refresh: () => Promise<void>;
  restart: () => Promise<void>;
}

export function useHost(): HostController {
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let unlisten: (() => void) | null = null;
    void (async () => {
      try {
        unlisten = await onHostStatus((next) => {
          if (mounted.current) setStatus(next);
        });
      } catch {
        // Event subscription is best-effort; direct commands still work.
      }
      try {
        const booted = await bootstrap();
        if (mounted.current) setStatus(booted);
      } catch (caught) {
        if (mounted.current) setStatus(unavailable(normalizeBridgeError(caught).message));
      } finally {
        if (mounted.current) setLoading(false);
      }
    })();
    return () => {
      mounted.current = false;
      unlisten?.();
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchHostStatus());
    } catch (caught) {
      setStatus(unavailable(normalizeBridgeError(caught).message));
    }
  }, []);

  const restart = useCallback(async () => {
    setLoading(true);
    try {
      setStatus(await restartHost());
    } catch (caught) {
      setStatus(unavailable(normalizeBridgeError(caught).message));
    } finally {
      setLoading(false);
    }
  }, []);

  return useMemo(() => ({ status, loading, refresh, restart }), [status, loading, refresh, restart]);
}
