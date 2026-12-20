import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { when, type Meta, type Patient } from "../patient/data";
import { Modal, Pages, Result } from "../patient/ui";
import { labels, type Appointment } from "./schedule";

export function Details({ id, close }: { id: string; close: () => void }) {
  const query = useQuery({
    queryKey: ["visits", "details", id],
    queryFn: () => api<{ appointment: Appointment }>("/appointments/" + id),
  });
  return (
    <Modal title="Appointment details" close={close} busy={false}>
      <Result query={query}>
        {({ appointment: v }) => (
          <div className="grid gap-3">
            <strong>
              {v.patient.name} · {labels[v.status]}
            </strong>
            <p>
              {when(v)} · {v.clinic.timezone}
            </p>
            <p>
              {v.doctor.user.name} · {v.clinic.name}
            </p>
            {v.tokenNumber != null && <p>Token #{v.tokenNumber}</p>}
            <p>{v.reason || "No visit reason provided"}</p>
          </div>
        )}
      </Result>
    </Modal>
  );
}

export function Patients() {
  const [search, set] = useState("");
  const [page, go] = useState(1);
  const query = useQuery({
    queryKey: ["patients", page, search],
    queryFn: () =>
      api<{
        patients: (Pick<Patient, "name" | "email" | "phone"> & {
          id: string;
        })[];
        meta: Meta;
      }>("/patients?" + new URLSearchParams({ page: String(page), search })),
  });
  return (
    <section className="panel p-5">
      <h2 className="text-left text-2xl">Clinic patients</h2>
      <form
        className="my-5 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          set(String(new FormData(e.currentTarget).get("search")).trim());
          go(1);
        }}
      >
        <label className="min-w-0 grow">
          Name, email or phone
          <input name="search" maxLength={100} type="search" />
        </label>
        <button className="btn">Search</button>
      </form>
      <Result query={query}>
        {({ patients, meta }) => (
          <>
            {!patients.length ? (
              <p>No matching patients in your clinics.</p>
            ) : (
              <table className="w-full table-fixed text-left text-sm">
                <caption className="sr-only">
                  Contact records for patients in your clinics
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Patient</th>
                    <th scope="col">Contact</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => (
                    <tr key={p.id} className="border-t border-slate-200">
                      <th scope="row" className="py-4 pr-2">
                        {p.name}
                      </th>
                      <td>
                        {p.email}
                        <br />
                        {p.phone}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Pages meta={meta} go={go} />
          </>
        )}
      </Result>
    </section>
  );
}

const stats = [
  ["", "Total"],
  ["CHECKED_IN", "Checked in"],
  ["IN_PROGRESS", "In consultation"],
  ["COMPLETED", "Completed"],
];
export function Summary({ date }: { date: string }) {
  const query = useQuery({
    queryKey: ["visits", "summary", date],
    queryFn: () =>
      Promise.all(
        stats.map(
          async ([status]) =>
            (
              await api<{ meta: { total: number } }>(
                `/appointments?date=${date}&limit=1${status ? "&status=" + status : ""}`,
              )
            ).meta.total,
        ),
      ),
  });
  return (
    <section className="mb-5">
      <p className="mb-2 text-sm">
        All assigned clinics · {date} IST · All statuses
      </p>
      <Result query={query}>
        {(totals) => (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {stats.map(([, name], i) => (
              <div key={name} className="panel p-4">
                <dt>{name}</dt>
                <dd className="mt-1 text-3xl font-bold text-brand">
                  {totals[i]}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Result>
    </section>
  );
}
