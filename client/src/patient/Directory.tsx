import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Hospital, Search, Stethoscope } from "lucide-react";
import { api } from "../api";
import { type Clinic, type Doctor, type Meta } from "./data";
import { Pages, Result } from "./ui";
import type { Action } from "./Booking";

type DirectoryPage =
  { clinics: Clinic[]; meta: Meta } | { doctors: Doctor[]; meta: Meta };
export default function Directory({
  clinics,
  open,
}: {
  clinics: boolean;
  open: (action: Action) => void;
}) {
  const [params, setParams] = useSearchParams();
  const [page, go] = useState(1);
  const [filters, filter] = useState({ search: "", specialization: "" });
  const clinicId = clinics ? null : params.get("clinicId");
  const path = clinics ? "clinics" : "doctors";
  const query = new URLSearchParams({ limit: "8", page: String(page) });
  if (clinicId) query.set("clinicId", clinicId);
  if (filters.search) query.set("search", filters.search);
  if (!clinics && filters.specialization)
    query.set("specialization", filters.specialization);
  const result = useQuery({
    queryKey: [path, query.toString()],
    queryFn: () => api<DirectoryPage>("/" + path + "?" + query),
  });
  return (
    <>
      <h1>{clinics ? "Explore clinics" : "Find a doctor"}</h1>
      <form
        className="panel my-5 flex flex-wrap items-end gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          filter({
            search: String(fields.get("search")).trim(),
            specialization: String(fields.get("specialization") ?? "").trim(),
          });
          go(1);
        }}
        onReset={() => {
          filter({ search: "", specialization: "" });
          go(1);
          setParams({});
        }}
      >
        <label className="min-w-0 basis-48 grow">
          {clinics ? "Clinic or address" : "Doctor or clinic"}
          <input
            name="search"
            type="search"
            maxLength={100}
            placeholder={clinics ? "Search clinics" : "Search by name"}
          />
        </label>
        {!clinics && (
          <label className="min-w-0 basis-44 grow">
            Specialization
            <input
              name="specialization"
              maxLength={100}
              placeholder="e.g. Cardiology"
            />
          </label>
        )}
        <button className="btn">
          <Search size={17} />
          Search
        </button>
        <button className="px-2 py-3 text-sm text-brand" type="reset">
          Clear
        </button>
      </form>
      {clinicId && (
        <p className="mb-4 text-sm">
          Filtered by selected clinic ·{" "}
          <button
            className="text-brand"
            onClick={() => {
              setParams({});
              go(1);
            }}
          >
            Show all clinics
          </button>
        </p>
      )}
      <Result query={result}>
        {(data) => (
          <>
            {!data.meta.totalPages ||
            !("clinics" in data ? data.clinics : data.doctors).length ? (
              <p className="panel p-8 text-center">
                No {path} found. Try clearing the filters.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {"clinics" in data
                  ? data.clinics.map((c) => (
                      <article
                        key={c.id}
                        className="panel grid content-start gap-3 p-6"
                      >
                        <div className="tile">
                          <Hospital />
                        </div>
                        <h3 className="text-xl">{c.name}</h3>
                        <p>{c.address}</p>
                        {c.phone && <p>{c.phone}</p>}
                        <Link
                          to={"/account/doctors?clinicId=" + c.id}
                          className="text-brand"
                        >
                          View doctors →
                        </Link>
                      </article>
                    ))
                  : data.doctors.map((d) => (
                      <article
                        key={d.id}
                        className="panel flex flex-col gap-4 p-6"
                      >
                        <div className="flex items-start gap-3">
                          <div className="tile shrink-0">
                            <Stethoscope />
                          </div>
                          <div>
                            <h3 className="text-lg">{d.user.name}</h3>
                            <p className="text-sm text-brand">
                              {d.specialization}
                            </p>
                          </div>
                        </div>
                        <div>
                          <strong className="text-sm">{d.clinic.name}</strong>
                          <p className="text-sm">{d.clinic.address}</p>
                        </div>
                        <p className="mt-auto text-sm">
                          ₹{d.consultationFee} · {d.consultationDurationMinutes}{" "}
                          min{!d.isAvailable && " · Unavailable"}
                        </p>
                        <button
                          className="btn secondary compact"
                          onClick={() => open({ kind: "book", doctorId: d.id })}
                        >
                          View profile & slots
                        </button>
                      </article>
                    ))}
              </div>
            )}
            <Pages meta={data.meta} go={go} />
          </>
        )}
      </Result>
    </>
  );
}
