import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Radio, RefreshCw } from "lucide-react";
import { api, ApiError, type Role } from "../api";
import { Modal, Result } from "../patient/ui";
import { labels, allowed, actions, type Step } from "../staff/schedule";
import { useQueue, type Entry, type Queue } from "./useQueue";

type Command = {
  action: Step | "cancel" | "call-next";
  title: string;
  queue: Queue;
  row: Entry;
};
const token = (n: number | null) => (n == null ? "—" : "#" + n);
function Metrics({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(([key, value]) => (
        <div className="rounded-2xl bg-slate-50 p-4" key={key}>
          <dt className="text-xs text-slate-600">{key}</dt>
          <dd className="mt-2 text-2xl font-bold text-brand">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function PatientCard({ q, row, last }: { q: Queue; row: Entry; last: string }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (row.etaMinutes === undefined || !q.currentToken) return;
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [row.etaMinutes, q.currentToken]);
  const active = row.status === "CHECKED_IN" || row.status === "IN_PROGRESS";
  const called = !!row.calledAt && row.status === "CHECKED_IN";
  const elapsed =
    q.currentStatus === "IN_PROGRESS"
      ? Math.max(0, Math.floor((now - Date.parse(last)) / 60000))
      : 0;
  const floor = Math.max(0, (row.position ?? 1) - 1) * q.averageMinutes;
  const estimate = row.etaMinutes
    ? Math.max(floor + (q.currentToken ? 1 : 0), row.etaMinutes - elapsed)
    : 0;
  return (
    <section className="mt-4 grid gap-4">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>
          {new Date(row.scheduledAt).toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: q.timezone,
          })}
        </strong>
        <span className="font-semibold">
          {called ? "Called" : labels[row.status]}
        </span>
      </div>
      <Metrics
        items={[
          ["Your token", token(row.tokenNumber)],
          ["Current token", token(q.currentToken)],
          ["Waiting position", row.position || "—"],
          ["Patients ahead", row.ahead ?? "—"],
        ]}
      />
      {active ? (
        <div className="rounded-2xl bg-teal-50 p-5">
          <strong role="status" className="block text-lg text-brand">
            {called
              ? "Your token has been called. Please go to the doctor."
              : row.status === "IN_PROGRESS"
                ? "Your consultation is underway."
                : row.ahead === 0
                  ? "You’re next. Please stay nearby."
                  : row.ahead === 1
                    ? "One patient ahead. Please stay nearby."
                    : "You’re checked in."}
          </strong>
          {row.position !== 0 && (
            <>
              <p className="mt-2 font-semibold">
                Estimated wait ·{" "}
                {estimate === 0 ? "Ready for the next call" : estimate + " min"}
              </p>
              <p className="mt-1 text-sm">
                {q.delayed ||
                (!!row.etaMinutes && elapsed >= row.etaMinutes - floor)
                  ? "The current consultation is taking longer than usual. "
                  : ""}
                Based on {q.averageMinutes} min per visit{" "}
                {q.sampleSize
                  ? "from " + q.sampleSize + " recent visits"
                  : "from the doctor’s schedule"}
                . Times may change.
              </p>
            </>
          )}
        </div>
      ) : (
        !row.tokenNumber && <p>Reception assigns a token at check-in.</p>
      )}
    </section>
  );
}
export default function LiveQueue({ role }: { role: Role }) {
  const { query, live } = useQueue();
  const client = useQueryClient();
  const [filter, set] = useState("");
  const [command, choose] = useState<Command>();
  const [notice, notify] = useState("");
  const mutation = useMutation({
    mutationFn: ({ action, queue, row }: Command) =>
      action === "call-next"
        ? api("/queues/" + queue.doctorId + "/call-next", {
            version: queue.version,
            requestId: crypto.randomUUID(),
          })
        : api("/appointments/" + row.id + "/" + action, {}),
    onSuccess: (_, c) => {
      notify(c.title + " · Saved");
      choose(undefined);
    },
    onSettled: async () => {
      await Promise.all(
        ["daily-queue", "visits", "slots"].map((k) =>
          client.invalidateQueries({ queryKey: [k] }),
        ),
      );
    },
  });
  const patient = role === "PATIENT";
  const staff = role === "DOCTOR" || role === "RECEPTIONIST";
  return (
    <section className="grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-left text-2xl">Today’s live queue</h2>
        <button
          className="flex items-center gap-2 text-sm text-brand"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <strong
          className={
            "flex items-center gap-2 " +
            (live ? "text-brand" : "text-amber-800")
          }
        >
          <Radio size={16} />
          {live ? "Live updates" : "Disconnected · retrying"}
        </strong>
        {query.data && (
          <p>
            Last updated {new Date(query.data.updatedAt).toLocaleTimeString()}
          </p>
        )}
        {!live && (
          <p>
            Showing the last snapshot. Refreshing every 30 seconds while
            visible.
          </p>
        )}
        {query.data?.queues.some((q) => q.cache === "unavailable") && (
          <p role="status">Cache offline · using PostgreSQL</p>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <Result query={query}>
        {({ queues, updatedAt }) => (
          <>
            {!queues.length && (
              <div className="panel p-8 text-center">
                {patient
                  ? "No visits scheduled for today."
                  : "No active doctors in your scope."}
              </div>
            )}
            {!patient && queues.length > 1 && (
              <label>
                Doctor and clinic
                <select value={filter} onChange={(e) => set(e.target.value)}>
                  <option value="">All doctors</option>
                  {queues.map((q) => (
                    <option value={q.doctorId} key={q.doctorId}>
                      {q.doctor} · {q.clinic}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {queues
              .filter((q) => !filter || q.doctorId === filter)
              .map((q) => {
                const next = q.entries.find((v) => v.status === "CHECKED_IN");
                const ask = (
                  row: Entry,
                  action: Command["action"],
                  title: string,
                ) => {
                  mutation.reset();
                  notify("");
                  choose({ row, action, title, queue: q });
                };
                return (
                  <article
                    key={q.doctorId}
                    className="panel min-w-0 p-5 sm:p-6"
                  >
                    <h3 className="text-xl">{q.doctor}</h3>
                    <p className="mb-4 text-sm">
                      {q.clinic} · {q.date} · {q.timezone}
                    </p>
                    {patient ? (
                      q.entries.map((row) => (
                        <PatientCard
                          key={row.id}
                          q={q}
                          row={row}
                          last={updatedAt}
                        />
                      ))
                    ) : (
                      <>
                        <Metrics
                          items={[
                            ["Current token", token(q.currentToken)],
                            ["Waiting", q.waiting ?? 0],
                            ["Visits started", q.visitsStarted ?? 0],
                            [
                              "Mean wait",
                              q.averageWait == null
                                ? "—"
                                : q.averageWait + " min",
                            ],
                          ]}
                        />
                        <div className="my-4 flex flex-wrap items-center justify-between gap-3">
                          <strong>
                            {q.currentStatus === "IN_PROGRESS"
                              ? "In consultation"
                              : q.currentToken
                                ? "Patient called"
                                : q.waiting
                                  ? "Ready to call"
                                  : "No one waiting"}
                          </strong>
                          {role === "DOCTOR" && next && !q.currentToken && (
                            <button
                              className="btn compact"
                              onClick={() =>
                                ask(next, "call-next", "Call next")
                              }
                            >
                              Call next
                            </button>
                          )}
                        </div>
                        {staff &&
                          q.entries
                            .filter(
                              (v) =>
                                !["CANCELLED", "COMPLETED", "NO_SHOW"].includes(
                                  v.status,
                                ),
                            )
                            .map((v) => (
                              <div
                                key={v.id}
                                className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 py-4"
                              >
                                <div>
                                  <strong>
                                    {v.tokenNumber
                                      ? "Token " + token(v.tokenNumber) + " · "
                                      : ""}
                                    {v.name}
                                  </strong>
                                  <p className="text-sm">
                                    {v.calledAt && v.status === "CHECKED_IN"
                                      ? "Called"
                                      : labels[v.status]}{" "}
                                    ·{" "}
                                    {new Date(v.scheduledAt).toLocaleTimeString(
                                      "en-IN",
                                      {
                                        timeZone: q.timezone,
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      },
                                    )}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-4 text-sm">
                                  {allowed(role, v.status)
                                    .filter((a) => a !== "start" || v.calledAt)
                                    .map((a) => (
                                      <button
                                        className={
                                          a === "no-show"
                                            ? "text-slate-600"
                                            : "btn compact"
                                        }
                                        key={a}
                                        onClick={() => ask(v, a, actions[a])}
                                      >
                                        {actions[a]}
                                      </button>
                                    ))}
                                  {role !== "DOCTOR" &&
                                    v.status !== "IN_PROGRESS" && (
                                      <button
                                        className="text-rose-700"
                                        onClick={() =>
                                          ask(v, "cancel", "Cancel appointment")
                                        }
                                      >
                                        Cancel
                                      </button>
                                    )}
                                </div>
                              </div>
                            ))}
                      </>
                    )}
                  </article>
                );
              })}
          </>
        )}
      </Result>
      {command && (
        <Modal
          title={command.title}
          busy={mutation.isPending}
          close={() => choose(undefined)}
        >
          <strong>
            {command.row.name} · {command.queue.doctor}
          </strong>
          <p>
            {command.queue.clinic} · {command.queue.date}
          </p>
          {mutation.isError ? (
            <p role="alert">
              {mutation.error instanceof ApiError
                ? mutation.error.message
                : "Connection lost. Refresh before retrying."}
            </p>
          ) : (
            <button
              className="btn mt-5"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(command)}
            >
              Confirm {command.title.toLowerCase()}
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}
