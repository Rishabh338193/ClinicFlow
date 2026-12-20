import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { api, ApiError, roles, type Role } from "../api";
import { message, type Clinic, type Meta } from "../patient/data";
import { Modal, Pages, Result } from "../patient/ui";
import type { StaffRole } from "./schedule";
import { WeeklyHours, DoctorFields, type Provider, Hours } from "./WeeklyHours";

type Site = Clinic & { email?: string; isActive: boolean };
type Member = {
  id: string;
  user: { name: string; email: string };
  role: Role;
  isActive: boolean;
};
type Edit = {
  title: string;
  path: string;
  method: "POST" | "PATCH" | "PUT";
  fields: ReactNode;
  body?: (data: FormData) => Record<string, unknown>;
};
type Open = (edit: Edit) => void;
type Notify = (s: string) => void;
function entries(data: FormData) {
  return Object.fromEntries(
    [...data.entries()].filter(([, value]) => value !== ""),
  );
}

function Editor({
  edit,
  close,
  notify,
}: {
  edit: Edit;
  close: () => void;
  notify: Notify;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (data: FormData) =>
      api(edit.path, edit.body ? edit.body(data) : entries(data), edit.method),
    onSuccess: async () => {
      await client.invalidateQueries();
      notify(edit.title + " · Saved");
      close();
    },
    gcTime: 0,
  });
  return (
    <Modal title={edit.title} busy={save.isPending} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <fieldset className="grid min-w-0 gap-4" disabled={save.isPending}>
          {edit.fields}
          {save.isError && (
            <p role="alert">
              {save.error instanceof ApiError
                ? save.error.message
                : message(save.error)}
            </p>
          )}
          <button className="btn">
            {save.isPending ? "Saving…" : "Confirm"}
          </button>
        </fieldset>
      </form>
    </Modal>
  );
}

function ClinicFields({ site }: { site?: Site }) {
  return (
    <>
      <label>
        Clinic name
        <input
          name="name"
          required
          minLength={2}
          maxLength={150}
          defaultValue={site?.name}
        />
      </label>
      <label>
        Address
        <input
          name="address"
          required
          minLength={5}
          maxLength={300}
          defaultValue={site?.address}
        />
      </label>
      <label>
        Phone
        <input name="phone" type="tel" defaultValue={site?.phone ?? ""} />
      </label>
      <label>
        Email
        <input name="email" type="email" defaultValue={site?.email ?? ""} />
      </label>
      <label>
        Time zone
        <input
          name="timezone"
          required
          defaultValue={site?.timezone ?? "Asia/Kolkata"}
        />
      </label>
    </>
  );
}
function Credentials() {
  return (
    <>
      <label>
        Full name
        <input
          autoComplete="off"
          name="name"
          minLength={2}
          maxLength={100}
          required
        />
      </label>
      <label>
        Account email
        <input type="email" name="email" autoComplete="off" required />
      </label>
      <label>
        Initial password
        <input
          type="password"
          autoComplete="new-password"
          name="password"
          minLength={8}
          maxLength={72}
          required
          pattern="(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9]).*"
        />
      </label>
      <p className="text-sm">
        8–72 characters including uppercase, lowercase and a number.
      </p>
    </>
  );
}
function StaffFields({ platform }: { platform: boolean }) {
  const [existing, toggle] = useState(false);
  return (
    <>
      <label>
        Staff role
        <select name="role">
          <option value="RECEPTIONIST">Receptionist</option>
          {platform && (
            <option value="CLINIC_ADMIN">Clinic administrator</option>
          )}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          className="m-0 size-5"
          type="checkbox"
          checked={existing}
          onChange={(e) => toggle(e.target.checked)}
        />
        Assign an existing account
      </label>
      {existing ? (
        <label>
          Existing user ID (matching role)
          <input name="userId" required />
        </label>
      ) : (
        <Credentials />
      )}
    </>
  );
}

function Team({
  site,
  platform,
  open,
}: {
  site: Site;
  platform: boolean;
  open: Open;
}) {
  const [search, find] = useState("");
  const [state, filter] = useState("");
  const path = "/clinics/" + site.id + "/staff";
  const query = useQuery({
    queryKey: ["team", site.id],
    queryFn: () => api<{ staff: Member[] }>(path),
  });
  return (
    <section className="mt-5 border-t border-slate-200 pt-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3>Staff memberships</h3>
        <button
          className="btn compact"
          onClick={() =>
            open({
              title: "Assign staff",
              path,
              method: "POST",
              fields: <StaffFields platform={platform} />,
            })
          }
        >
          Assign staff
        </button>
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="grow min-w-0">
          Find staff
          <input
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            placeholder="Name, email or role"
          />
        </label>
        <label>
          Membership
          <select value={state} onChange={(e) => filter(e.target.value)}>
            <option value="">All staff</option>
            <option value="true">Active</option>
            <option value="false">Suspended</option>
          </select>
        </label>
      </div>
      <Result query={query}>
        {({ staff: all }) => {
          const staff = all.filter(
            (m) =>
              (!state || String(m.isActive) === state) &&
              [m.user.name, m.user.email, roles[m.role]]
                .join(" ")
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
          );
          return !staff.length ? (
            <p>
              {all.length ? "No matching memberships." : "No staff assigned."}
            </p>
          ) : (
            staff.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 text-sm"
              >
                <div>
                  <strong>{m.user.name}</strong>
                  <p>{m.user.email}</p>
                  <p>
                    {roles[m.role]} · {m.isActive ? "Active" : "Suspended"}
                  </p>
                </div>
                {(m.role === "RECEPTIONIST" ||
                  (platform && m.role === "CLINIC_ADMIN")) && (
                  <button
                    className="text-brand"
                    onClick={() =>
                      open({
                        title: m.isActive
                          ? "Suspend membership"
                          : "Restore membership",
                        path: path + "/" + m.id + "/status",
                        method: "PATCH",
                        fields: (
                          <p>
                            {m.user.name} · {site.name}. This changes access to
                            this clinic only.
                          </p>
                        ),
                        body: () => ({ isActive: !m.isActive }),
                      })
                    }
                  >
                    {m.isActive ? "Suspend" : "Restore"}
                  </button>
                )}
              </div>
            ))
          );
        }}
      </Result>
    </section>
  );
}

function ProviderCard({
  doctor,
  open,
  self = false,
}: {
  doctor: Provider;
  open: Open;
  self?: boolean;
}) {
  const path = "/doctors/" + doctor.id;
  return (
    <article className="mt-4 rounded-2xl border border-slate-200 p-5">
      <h3 className="text-lg">{doctor.user.name}</h3>
      <p>
        {doctor.specialization} · ₹{doctor.consultationFee} ·{" "}
        {doctor.consultationDurationMinutes} min
      </p>
      <p className="text-sm">
        {doctor.clinic.name} ·{" "}
        {doctor.isActive
          ? doctor.isAvailable
            ? "Available"
            : "Bookings paused"
          : "Inactive"}
      </p>
      {doctor.bio && <p className="mt-3">{doctor.bio}</p>}
      <Hours doctor={doctor} />
      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-brand">
        <button
          onClick={() =>
            open({
              title: "Edit doctor profile",
              path,
              method: "PATCH",
              fields: <DoctorFields doctor={doctor} self={self} />,
              body: (data) => ({
                ...entries(data),
                bio: data.get("bio") || null,
                isAvailable: data.has("isAvailable"),
              }),
            })
          }
        >
          Edit profile
        </button>
        <button
          onClick={() =>
            open({
              title: "Weekly availability",
              path: path + "/availability",
              method: "PUT",
              fields: <WeeklyHours doctor={doctor} />,
              body: (data) => ({
                availabilities: data.getAll("day").map((day, i) => ({
                  dayOfWeek: Number(day),
                  startTime: data.getAll("start")[i],
                  endTime: data.getAll("end")[i],
                  slotDurationMinutes: data.getAll("duration")[i] || undefined,
                })),
              }),
            })
          }
        >
          Edit hours
        </button>
        {!self && (
          <button
            onClick={() =>
              open({
                title: doctor.isActive
                  ? "Deactivate doctor"
                  : "Activate doctor",
                path,
                method: "PATCH",
                fields: (
                  <p>
                    {doctor.user.name} · {doctor.clinic.name}. Existing
                    appointments remain on the schedule.
                  </p>
                ),
                body: () => ({ isActive: !doctor.isActive }),
              })
            }
          >
            {doctor.isActive ? "Deactivate doctor" : "Activate doctor"}
          </button>
        )}
      </div>
    </article>
  );
}
function Doctors({ site, open }: { site: Site; open: Open }) {
  const [page, go] = useState(1);
  const [active, set] = useState(true);
  const query = useQuery({
    queryKey: ["doctors", site.id, active, page],
    queryFn: () =>
      api<{ doctors: Provider[]; meta: Meta }>(
        `/doctors?clinicId=${site.id}&isActive=${active}&page=${page}`,
      ),
  });
  return (
    <section className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>Doctors</h3>
        <button
          className="text-sm text-brand"
          onClick={() => {
            set(!active);
            go(1);
          }}
        >
          {active ? "Show inactive" : "Show active"}
        </button>
        <button
          className="btn compact"
          onClick={() =>
            open({
              title: "Create doctor",
              path: "/doctors",
              method: "POST",
              fields: (
                <>
                  <Credentials />
                  <DoctorFields />
                </>
              ),
              body: (data) => ({ ...entries(data), clinicId: site.id }),
            })
          }
        >
          Create doctor
        </button>
      </div>
      <Result query={query}>
        {({ doctors, meta }) => (
          <>
            {!doctors.length && (
              <p className="mt-3">
                No {active ? "active" : "inactive"} doctors.
              </p>
            )}
            {doctors.map((d) => (
              <ProviderCard key={d.id} doctor={d} open={open} />
            ))}
            <Pages meta={meta} go={go} />
          </>
        )}
      </Result>
    </section>
  );
}
function Clinics({ platform, open }: { platform: boolean; open: Open }) {
  const [page, go] = useState(1);
  const [filter, set] = useState("");
  const [selected, select] = useState("");
  const query = useQuery({
    queryKey: ["clinics", page, filter],
    queryFn: () =>
      api<{ clinics: Site[]; meta: Meta }>(
        `/clinics?page=${page}&limit=8&${filter}`,
      ),
  });
  function edit(site?: Site) {
    open({
      title: site ? "Edit clinic" : "Create clinic",
      method: site ? "PATCH" : "POST",
      path: site ? "/clinics/" + site.id : "/clinics",
      fields: <ClinicFields site={site} />,
      body: (data) =>
        site
          ? {
              ...entries(data),
              phone: data.get("phone") || null,
              email: data.get("email") || null,
            }
          : entries(data),
    });
  }
  return (
    <>
      <form
        className="panel mb-5 flex flex-wrap items-end gap-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          go(1);
          set(
            new URLSearchParams(
              entries(new FormData(e.currentTarget)) as Record<string, string>,
            ).toString(),
          );
        }}
      >
        <label className="min-w-0 grow">
          Clinic or address
          <input type="search" maxLength={100} name="search" />
        </label>
        {platform && (
          <label>
            Clinic status
            <select name="isActive">
              <option value="">All clinics</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
        )}
        <button className="btn secondary">Search</button>
        {platform && (
          <button type="button" className="btn" onClick={() => edit()}>
            Create clinic
          </button>
        )}
      </form>
      <Result query={query}>
        {({ clinics, meta }) => (
          <>
            {!clinics.length && <p>No matching clinics.</p>}
            {clinics.map((site) => (
              <article className="panel mb-4 p-6" key={site.id}>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xl">{site.name}</h3>
                    <p>{site.address}</p>
                    <p className="text-sm">
                      {[site.phone, site.email].filter(Boolean).join(" · ")}
                    </p>
                    <p className="text-sm">
                      {site.timezone} · {site.isActive ? "Active" : "Inactive"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-sm text-brand">
                    <button onClick={() => edit(site)}>Edit clinic</button>
                    {platform && (
                      <button
                        onClick={() =>
                          open({
                            title: site.isActive
                              ? "Deactivate clinic"
                              : "Activate clinic",
                            method: "PATCH",
                            path: "/clinics/" + site.id + "/status",
                            fields: (
                              <p>
                                {site.name} · {site.address}. This changes
                                clinic visibility and booking access.
                              </p>
                            ),
                            body: () => ({ isActive: !site.isActive }),
                          })
                        }
                      >
                        {site.isActive ? "Deactivate" : "Activate"}
                      </button>
                    )}
                    <button
                      className="btn compact"
                      aria-expanded={selected === site.id}
                      onClick={() =>
                        select(selected === site.id ? "" : site.id)
                      }
                    >
                      {selected === site.id ? "Close team" : "Manage team"}
                    </button>
                  </div>
                </div>
                {selected === site.id && (
                  <>
                    <Team site={site} platform={platform} open={open} />
                    {!platform && <Doctors site={site} open={open} />}
                  </>
                )}
              </article>
            ))}
            <Pages meta={meta} go={go} />
          </>
        )}
      </Result>
    </>
  );
}
export default function Management({
  role,
  notify,
}: {
  role: StaffRole;
  notify: Notify;
}) {
  const [edit, open] = useState<Edit>();
  const mine = useQuery({
    queryKey: ["doctor", "me"],
    enabled: role === "DOCTOR",
    queryFn: () => api<{ doctor: Provider }>("/doctors/me"),
  });
  return (
    <>
      {role === "DOCTOR" ? (
        <Result query={mine}>
          {({ doctor }) => (
            <div className="panel p-5">
              <ProviderCard doctor={doctor} open={open} self />
            </div>
          )}
        </Result>
      ) : (
        <Clinics platform={role === "SUPER_ADMIN"} open={open} />
      )}
      {edit && (
        <Editor edit={edit} close={() => open(undefined)} notify={notify} />
      )}
    </>
  );
}
