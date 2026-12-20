import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Result, Pages } from "../patient/ui";
import type { Meta } from "../patient/data";
import type { Scope } from "./Analytics";

type AuditEvent = {
  _id: string;
  clinicId: string;
  actorId: string;
  resourceId: string;
  resourceType: string;
  action: string;
  timestamp: string;
};
export default function Audit({ clinics }: Scope) {
  const [params, set] = useState("");
  const [page, go] = useState(1);
  const query = useQuery({
    queryKey: ["audit", params, page],
    queryFn: () =>
      api<{ events: AuditEvent[]; meta: Meta }>(
        `/analytics/audit?page=${page}&${params}`,
      ),
  });
  return (
    <div className="grid gap-5">
      <h2 className="text-left text-2xl">Administrative audit log</h2>
      <form
        className="panel flex flex-wrap items-end gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const filters = new URLSearchParams();
          for (const [key, value] of new FormData(e.currentTarget))
            if (value) filters.set(key, String(value));
          go(1);
          set(filters.toString());
        }}
      >
        <label className="min-w-0 grow">
          Clinic
          <select name="clinicId">
            <option value="">All clinics</option>
            {clinics.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Resource
          <select name="resourceType">
            <option value="">All resources</option>
            {["Clinic", "Doctor", "Membership", "Report", "Appointment"].map(
              (v) => (
                <option key={v}>{v}</option>
              ),
            )}
          </select>
        </label>
        <label>
          Action
          <select name="action">
            <option value="">All actions</option>
            {[
              "create",
              "update",
              "activate",
              "deactivate",
              "assign",
              "suspend",
              "restore",
              "hours",
              "export",
              "book",
              "reschedule",
              "cancel",
              "check-in",
              "start",
              "complete",
              "no-show",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button className="btn">Apply filters</button>
      </form>
      <Result query={query}>
        {({ events, meta }) => (
          <section className="panel p-5">
            {!events.length ? (
              <p>No matching events.</p>
            ) : (
              events.map((event) => {
                const clinic = clinics.find((c) => c.id === event.clinicId);
                const zone = clinic?.timezone ?? "UTC";
                return (
                  <article
                    className="border-b border-slate-100 py-4"
                    key={event._id}
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong>
                        {clinic?.name ?? event.clinicId} · {event.resourceType}{" "}
                        · {event.action}
                      </strong>
                      <time className="text-sm" dateTime={event.timestamp}>
                        {new Date(event.timestamp).toLocaleString("en-IN", {
                          timeZone: zone,
                        })}{" "}
                        {zone}
                      </time>
                    </div>
                    <p className="mt-2 text-xs break-all">
                      Actor {event.actorId} · Resource {event.resourceId}
                    </p>
                  </article>
                );
              })
            )}
            <Pages meta={meta} go={go} />
          </section>
        )}
      </Result>
    </div>
  );
}
