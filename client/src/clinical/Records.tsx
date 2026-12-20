import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Modal } from "../patient/ui";
import { message, when, type Visit } from "../patient/data";

const labels = {
  chiefComplaint: "Chief complaint",
  symptoms: "Symptoms",
  observations: "Clinical observations",
  diagnosis: "Diagnosis",
  treatmentNotes: "Treatment notes",
  followUp: "Follow-up instructions",
};
const limits = {
  chiefComplaint: 500,
  symptoms: 1500,
  observations: 2000,
  diagnosis: 1000,
  treatmentNotes: 2000,
  followUp: 1000,
};
const drugFields = {
  name: "Medicine name",
  dosage: "Dosage",
  frequency: "Frequency",
  duration: "Duration",
  instructions: "Instructions",
};
type Medicine = Record<keyof typeof drugFields, string>;
type Kind = "note" | "prescription";
type Action = "save" | "finalize" | "revise";
type Snapshot = Partial<Record<keyof typeof labels, string>> & {
  version: number;
  at: string;
  status: "DRAFT" | "FINALIZED";
  medicines?: Medicine[];
};
type RecordData = Snapshot & { history?: Snapshot[] };
type Records = Record<Kind, RecordData | null>;
const keys = <T extends object>(value: T) => Object.keys(value) as (keyof T)[];
function failure(error: unknown) {
  return error instanceof ApiError ? error.message : message(error);
}

function Summary({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="grid gap-3 text-sm">
      <p>
        Version {snapshot.version} ·{" "}
        {snapshot.status === "FINALIZED" ? "Finalized" : "Draft"} ·{" "}
        {new Date(snapshot.at).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        })}{" "}
        IST
      </p>
      {keys(labels).map(
        (k) =>
          snapshot[k] && (
            <div key={k}>
              <strong>{labels[k]}</strong>
              <p className="whitespace-pre-wrap">{snapshot[k]}</p>
            </div>
          ),
      )}
      {snapshot.medicines?.map((m, i) => (
        <dl className="grid gap-2 rounded-2xl bg-slate-50 p-4" key={i}>
          {keys(drugFields).map(
            (k) =>
              m[k] && (
                <div key={k}>
                  <dt>{drugFields[k]}</dt>
                  <dd>{m[k]}</dd>
                </div>
              ),
          )}
        </dl>
      ))}
    </div>
  );
}

function Medicines({
  initial,
  changed,
}: {
  initial?: Medicine[];
  changed: () => void;
}) {
  const [rows, set] = useState<{ id: string; value?: Medicine }[]>(
    () =>
      initial?.map((value, i) => ({ id: String(i), value })) ?? [
        { id: "0", value: undefined },
      ],
  );
  return (
    <>
      {rows.map(({ id, value }, index) => (
        <fieldset
          key={id}
          className="grid min-w-0 gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2"
        >
          <legend className="font-semibold">Medicine {index + 1}</legend>
          {keys(drugFields).map((k) => (
            <label
              key={k}
              className={k === "instructions" ? "sm:col-span-2" : ""}
            >
              {drugFields[k]}
              <input
                name={k}
                required={k !== "instructions"}
                maxLength={
                  k === "instructions" ? 300 : k === "name" ? 120 : 100
                }
                defaultValue={value?.[k]}
              />
            </label>
          ))}
          {rows.length > 1 && (
            <button
              type="button"
              className="text-left text-sm text-rose-700"
              onClick={() => {
                changed();
                set(rows.filter((row) => row.id !== id));
              }}
            >
              Remove medicine
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        className="btn secondary compact"
        disabled={rows.length >= 20}
        onClick={() => {
          changed();
          set([...rows, { id: crypto.randomUUID(), value: undefined }]);
        }}
      >
        Add medicine
      </button>
    </>
  );
}
function fields(kind: Kind, data: FormData) {
  if (kind === "note") return Object.fromEntries(data);
  return {
    medicines: data
      .getAll("name")
      .map((_, i) =>
        Object.fromEntries(keys(drugFields).map((k) => [k, data.getAll(k)[i]])),
      ),
  };
}

function Editor({
  kind,
  records,
  save,
  busy,
  changed,
}: {
  changed: () => void;
  kind: Kind;
  records: Records;
  save: (action: Action, values?: object) => void;
  busy: boolean;
}) {
  const record = records[kind];
  const final = record?.status === "FINALIZED";
  const [confirm, set] = useState<Action>();
  const [dirty, mark] = useState(false);
  const title = kind === "note" ? "consultation" : "prescription";
  if (kind === "prescription" && !records.note)
    return <p>Save a consultation draft before adding medicines.</p>;
  const blocked =
    kind === "prescription" && records.note?.status !== "FINALIZED";
  return (
    <>
      {record?.history?.length ? (
        <details className="mb-4">
          <summary className="cursor-pointer text-sm font-semibold text-brand">
            Revision history ({record.history.length})
          </summary>
          {[...record.history].reverse().map((item) => (
            <div
              key={item.version}
              className="my-3 rounded-xl border border-slate-200 p-4"
            >
              <Summary snapshot={item} />
            </div>
          ))}
        </details>
      ) : null}
      {confirm ? (
        <div className="grid gap-4">
          <p>
            {confirm === "finalize"
              ? "Confirm the saved version for patient access. Finalized versions remain in history."
              : "Create an editable revision? The last finalized version stays visible to the patient."}
          </p>
          {record && <Summary snapshot={record} />}
          <button className="btn" disabled={busy} onClick={() => save(confirm)}>
            {confirm === "finalize"
              ? "Confirm finalization"
              : "Confirm revision"}
          </button>
          <button disabled={busy} onClick={() => set(undefined)}>
            Go back
          </button>
        </div>
      ) : final ? (
        <>
          <Summary snapshot={record} />
          <button className="btn secondary mt-4" onClick={() => set("revise")}>
            Start revision
          </button>
        </>
      ) : (
        <>
          <form
            autoComplete="off"
            onChange={() => mark(true)}
            onSubmit={(e) => {
              e.preventDefault();
              save("save", fields(kind, new FormData(e.currentTarget)));
            }}
          >
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              {kind === "note" ? (
                keys(labels).map((k) => (
                  <label key={k}>
                    {labels[k]}
                    <textarea
                      className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base font-normal"
                      name={k}
                      rows={2}
                      maxLength={limits[k]}
                      required={k === "chiefComplaint"}
                      defaultValue={record?.[k]}
                    />
                  </label>
                ))
              ) : (
                <Medicines
                  initial={record?.medicines}
                  changed={() => {
                    mark(true);
                    changed();
                  }}
                />
              )}
              <button className="btn">{busy ? "Saving…" : "Save draft"}</button>
              {record && (
                <button
                  type="button"
                  className="btn secondary"
                  disabled={dirty || blocked}
                  onClick={() => set("finalize")}
                >
                  Finalize {title}
                </button>
              )}
              {blocked && (
                <p className="text-sm">
                  Finalize the consultation before finalizing this prescription.
                </p>
              )}
              {dirty && record && (
                <p className="text-sm">Save edits before finalizing.</p>
              )}
            </fieldset>
          </form>
        </>
      )}
    </>
  );
}

export default function ClinicalRecords({
  visit,
  doctor = false,
  close,
}: {
  visit: Visit;
  doctor?: boolean;
  close: () => void;
}) {
  const [kind, select] = useState<Kind>("note");
  const [notice, notify] = useState("");
  const path = "/clinical/" + visit.id;
  const queryKey = ["clinical", visit.id];
  const client = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: () => api<Records>(path),
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<Records>(path, body, "PUT"),
    gcTime: 0,
    onSuccess: (result, body) => {
      setDirty(false);
      client.setQueryData(queryKey, result);
      notify(
        body.action === "finalize"
          ? "Finalized"
          : body.action === "revise"
            ? "Revision started"
            : "Draft saved",
      );
    },
  });
  const records = query.data;
  const save = (action: Action, values?: object) => {
    notify("");
    mutation.mutate({
      action,
      version: records?.[kind]?.version ?? 0,
      document: kind,
      operationId: crypto.randomUUID(),
      ...(values ? { fields: values } : {}),
    });
  };
  const [dirty, setDirty] = useState(false);
  function leave(next?: Kind) {
    if (mutation.isPending) return;
    if (dirty && !window.confirm("Discard unsaved changes?")) return;
    setDirty(false);
    mutation.reset();
    notify("");
    if (next) select(next);
    else close();
  }
  return (
    <Modal
      title={doctor ? "Clinical records" : "Visit summary"}
      busy={mutation.isPending}
      close={() => leave()}
    >
      <p className="mb-4 text-sm">
        {visit.doctor.user.name} · {when(visit)} · {visit.clinic.timezone}
      </p>
      {query.isPending ? (
        <p role="status">Loading records…</p>
      ) : query.isError ? (
        <p role="alert">
          {failure(query.error)}{" "}
          <button onClick={() => query.refetch()}>Retry</button>
        </p>
      ) : (
        records && (
          <>
            {doctor ? (
              <>
                <div className="mb-4 flex flex-wrap gap-2">
                  {(["note", "prescription"] as const).map((k) => (
                    <button
                      className="choice"
                      key={k}
                      aria-pressed={kind === k}
                      disabled={mutation.isPending}
                      onClick={() => {
                        if (kind !== k) leave(k);
                      }}
                    >
                      {k === "note" ? "Consultation" : "Prescription"}
                    </button>
                  ))}
                </div>
                <p className="mb-4 text-sm">
                  Synthetic data only. Patients see finalized complaints,
                  diagnoses, follow-up instructions and prescriptions.
                </p>
                {notice && (
                  <div
                    role="status"
                    className="mb-4 rounded-xl bg-teal-50 p-3 text-brand"
                  >
                    {notice}
                  </div>
                )}
                <div
                  onChange={() => {
                    setDirty(true);
                    notify("");
                    if (mutation.isSuccess) mutation.reset();
                  }}
                >
                  <Editor
                    changed={() => {
                      setDirty(true);
                      notify("");
                    }}
                    key={kind + records[kind]?.version}
                    kind={kind}
                    records={records}
                    save={save}
                    busy={mutation.isPending}
                  />
                </div>
                {mutation.isError && (
                  <div role="alert" className="mt-3">
                    {failure(mutation.error)}{" "}
                    <button
                      className="underline"
                      onClick={() => {
                        if (window.confirm("Reload and discard local edits?")) {
                          setDirty(false);
                          mutation.reset();
                          void query.refetch();
                        }
                      }}
                    >
                      Reload record
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                {!records.note && !records.prescription && (
                  <p>No finalized records are available for this visit.</p>
                )}
                {records.note && <Summary snapshot={records.note} />}
                {records.prescription && (
                  <>
                    <h3 className="my-4 text-xl">Prescription</h3>
                    <Summary snapshot={records.prescription} />
                  </>
                )}
              </>
            )}
          </>
        )
      )}
    </Modal>
  );
}
