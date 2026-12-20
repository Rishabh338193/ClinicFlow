import { mergeSnapshot } from "./version";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { api, cookie, me, sessionEvents } from "../api";
import type { Visit } from "../patient/data";
export type Entry = Pick<
  Visit,
  "id" | "status" | "tokenNumber" | "scheduledAt"
> & {
  name?: string;
  calledAt: string | null;
  startedAt: string | null;
  position?: number;
  ahead?: number;
  etaMinutes?: number;
};
export type Queue = {
  doctorId: string;
  doctor: string;
  clinic: string;
  timezone: string;
  date: string;
  rollover: string;
  version: number;
  cache: string;
  currentToken: number | null;
  currentStatus?: string;
  averageMinutes: number;
  sampleSize: number;
  delayed: boolean;
  waiting?: number;
  averageWait?: number | null;
  visitsStarted?: number;
  entries: Entry[];
};
export type Snapshot = { queues: Queue[]; updatedAt: string; rollover: string };
const key = ["daily-queue"];
export function useQueue() {
  const client = useQueryClient();
  const [live, setLive] = useState(false);
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<Snapshot>("/queues"),
    gcTime: 0,
    retry: false,
    refetchInterval: live ? false : 30000,
    structuralSharing: mergeSnapshot,
  });
  useEffect(() => {
    const rollover = query.data?.rollover;
    if (!rollover) return;
    const delay = Math.max(
      1000,
      Date.parse(rollover) - Date.parse(query.data!.updatedAt) + 250,
    );
    const timer = setTimeout(
      () => client.invalidateQueries({ queryKey: key }),
      delay,
    );
    return () => clearTimeout(timer);
  }, [client, query.data]);
  useEffect(() => {
    let disposed = false,
      sequence = 0,
      authAttempt = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const socket = io({
      autoConnect: false,
      transports: ["websocket"],
      auth: (done) => done({ csrf: cookie() }),
      reconnectionDelayMax: 6000,
    });
    const sync = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!disposed)
          void client.cancelQueries({ queryKey: key }).then(() => {
            if (!disposed) return client.invalidateQueries({ queryKey: key });
          });
      }, 80);
    };
    const reauth = () => {
      if (disposed || authAttempt) return;
      authAttempt = true;
      void me()
        .then(() => {
          if (!disposed) socket.connect();
        })
        .catch(() => setLive(false));
    };
    const changed = (event: Event) => {
      if (!(event as CustomEvent).detail) {
        socket.disconnect();
        return;
      }
      authAttempt = false;
      socket.disconnect().connect();
    };
    sessionEvents.addEventListener("change", changed);
    socket.on("connect", () => {
      sequence = 0;
      socket
        .timeout(5000)
        .emit(
          "queue:subscribe",
          {},
          (err: unknown, reply?: { ok: boolean }) => {
            if (disposed || !socket.connected) return;
            setLive(!err && !!reply?.ok);
            if (!err && reply?.ok) {
              authAttempt = false;
              sync();
            }
          },
        );
    });
    socket.on("queue:updated", (data: { sequence: number }) => {
      if (Number.isSafeInteger(data?.sequence) && data.sequence > sequence) {
        sequence = data.sequence;
        sync();
      }
    });
    socket.on("connect_error", (error) => {
      setLive(false);
      if (error.message === "SESSION_INVALID") reauth();
    });
    socket.on("disconnect", (reason) => {
      setLive(false);
      if (reason === "io server disconnect") reauth();
    });
    socket.connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      sessionEvents.removeEventListener("change", changed);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [client]);
  return { query, live };
}
