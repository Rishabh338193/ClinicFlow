// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { useQueue } from "./useQueue";
import { me, sessionEvents } from "../api";

vi.mock("socket.io-client", () => ({ io: vi.fn() }));
vi.mock("../api", () => ({
  sessionEvents: new EventTarget(),
  cookie: () => undefined,
  me: vi.fn(async () => ({})),
  api: vi.fn(async () => ({
    queues: [],
    updatedAt: "2030-01-01T23:59:59Z",
    rollover: "2030-01-02T00:00:00Z",
  })),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
function setup() {
  vi.useFakeTimers();
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const events = new Map<string, (v?: unknown) => void>();
  const socket = {
    connected: true,
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn().mockReturnThis(),
    removeAllListeners: () => events.clear(),
    timeout: () => socket,
    emit: vi.fn(
      (
        _event: string,
        _body: object,
        ack: (e: null, r: { ok: boolean }) => void,
      ) => ack(null, { ok: true }),
    ),
    on: (name: string, f: (v?: unknown) => void) => events.set(name, f),
  };
  vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
  const hook = renderHook(useQueue, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  const send = (name: string, value?: unknown) =>
    act(() => {
      events.get(name)?.(value);
    });
  const tick = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };
  return { ...hook, invalidate, socket, send, tick, events };
}
it("acknowledges, coalesces newer updates, ignores stale events and cancels on unmount", async () => {
  const { send, tick, invalidate, result, events, unmount, socket } = setup();
  send("connect");
  expect(result.current.live).toBe(true);
  send("queue:updated", { sequence: 3 });
  send("queue:updated", { sequence: 4 });
  await tick(90);
  expect(invalidate).toHaveBeenCalledTimes(1);
  send("queue:updated", { sequence: 2 });
  await tick(100);
  expect(invalidate).toHaveBeenCalledTimes(1);
  send("queue:updated", { sequence: 5 });
  unmount();
  await tick(2000);
  expect(events.size).toBe(0);
  expect(invalidate).toHaveBeenCalledTimes(1);
  sessionEvents.dispatchEvent(new CustomEvent("change", { detail: {} }));
  expect(socket.connect).toHaveBeenCalledTimes(1);
});
it("bounds reauthentication until a subscription succeeds and disconnects on logout", async () => {
  const { send, socket, tick } = setup();
  send("connect_error", new Error("SESSION_INVALID"));
  send("disconnect", "io server disconnect");
  await tick(5);
  expect(me).toHaveBeenCalledTimes(1);
  expect(socket.connect).toHaveBeenCalledTimes(2);
  send("connect");
  send("disconnect", "io server disconnect");
  await tick(5);
  expect(me).toHaveBeenCalledTimes(2);
  sessionEvents.dispatchEvent(new CustomEvent("change", { detail: null }));
  expect(socket.disconnect).toHaveBeenCalledOnce();
});
it("invalidates a loaded snapshot at the server's clinic midnight", async () => {
  const { tick, invalidate } = setup();
  await tick(20);
  expect(invalidate).not.toHaveBeenCalled();
  await tick(1260);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["daily-queue"] });
});
