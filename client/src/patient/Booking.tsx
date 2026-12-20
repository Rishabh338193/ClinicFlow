import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { api, ApiError } from "../api";
import {
  dateInZone,
  message,
  when,
  type Doctor,
  type Slot,
  type Visit,
} from "./data";
import { Modal, Result } from "./ui";

export type Action =
  | { kind: "book"; doctorId: string }
  | { kind: "cancel" | "reschedule"; doctorId: string; visit: Visit };
export default function Booking({
  action,
  close,
  notify,
}: {
  action: Action;
  close: () => void;
  notify: (s: string) => void;
}) {
  const { kind, doctorId } = action;
  const client = useQueryClient();
  const [date, setDate] = useState("");
  const [time, select] = useState("");
  const [reason, setReason] = useState("");
  const doctor = useQuery({
    queryKey: ["doctor", doctorId],
    queryFn: async () =>
      (await api<{ doctor: Doctor }>("/doctors/" + doctorId)).doctor,
    enabled: kind !== "cancel",
  });
  const today = doctor.data ? dateInZone(doctor.data.clinic.timezone) : "";
  const day = date || today;
  const slots = useQuery({
    queryKey: ["slots", doctorId, day],
    enabled:
      !!doctor.data?.isAvailable && !!day && kind !== "cancel" && day >= today,
    staleTime: 0,
    queryFn: async () =>
      (
        await api<{ slots: Slot[] }>(`/doctors/${doctorId}/slots?date=${day}`)
      ).slots.filter((s) => s.available),
  });
  const selected = slots.data?.find((s) => s.start.utc === time);
  const mutation = useMutation({
    mutationFn: async () => {
      const note: Record<string, string> = reason.trim()
        ? { reason: reason.trim() }
        : {};
      if (action.kind === "book")
        return api<{ appointment: Visit }>("/appointments", {
          doctorId,
          scheduledAt: time,
          ...note,
        });
      const path = "/appointments/" + action.visit.id;
      if (action.kind === "cancel")
        return api<{ appointment: Visit }>(
          path + "/cancel",
          reason.trim() ? { cancellationReason: reason.trim() } : {},
        );
      return api<{ appointment: Visit }>(
        path + "/reschedule",
        { scheduledAt: time },
        "PATCH",
      );
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["visits"] });
      void client.invalidateQueries({ queryKey: ["slots", doctorId] });
    },
    onError: () => select(""),
    onSuccess: () =>
      notify(
        kind === "cancel"
          ? "Appointment cancelled"
          : kind === "book"
            ? "Appointment booked"
            : "Appointment rescheduled",
      ),
  });
  const done = mutation.data?.appointment;
  const title =
    kind === "cancel"
      ? "Cancel appointment"
      : kind === "reschedule"
        ? "Reschedule appointment"
        : "Doctor profile";
  const ready =
    kind === "cancel" ||
    (!!selected && !slots.isFetching && !slots.isError && day >= today);
  return (
    <Modal
      title={
        done
          ? kind === "cancel"
            ? "Cancellation confirmed"
            : kind === "book"
              ? "Booking confirmed"
              : "Appointment rescheduled"
          : title
      }
      close={close}
      busy={mutation.isPending}
    >
      {done ? (
        <div className="grid gap-4">
          <CheckCircle2 className="text-brand" size={40} />
          <strong>{done.doctor.user.name}</strong>
          <p>
            {when(done)} · {done.clinic.timezone}
          </p>
          <p>
            {done.clinic.name} · {done.clinic.address}
          </p>
          <button className="btn" onClick={close}>
            Done
          </button>
        </div>
      ) : (
        <fieldset disabled={mutation.isPending} className="grid min-w-0 gap-5">
          {action.kind !== "book" && (
            <div className="rounded-xl bg-slate-50 p-4">
              <strong>{action.visit.doctor.user.name}</strong>
              <p>
                {when(action.visit)} · {action.visit.clinic.timezone}
              </p>
              {kind === "cancel" && (
                <p className="mt-3">Cancel this visit and release the slot?</p>
              )}
            </div>
          )}
          {kind !== "cancel" && (
            <Result query={doctor}>
              {(d) => (
                <>
                  <div>
                    <h3 className="text-xl">{d.user.name}</h3>
                    <p>
                      {d.specialization} · ₹{d.consultationFee} ·{" "}
                      {d.consultationDurationMinutes} min
                    </p>
                    {d.bio && <p className="mt-2 text-sm">{d.bio}</p>}
                    <p className="mt-3 text-sm">
                      {d.clinic.name} · {d.clinic.address}
                    </p>
                    {!!d.availabilities.length && (
                      <details className="mt-3 text-sm">
                        <summary className="cursor-pointer font-semibold text-brand">
                          Weekly hours
                        </summary>
                        {d.availabilities.map((a) => (
                          <p key={a.dayOfWeek + a.startTime}>
                            {
                              ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
                                a.dayOfWeek
                              ]
                            }{" "}
                            · {a.startTime}–{a.endTime}
                          </p>
                        ))}
                      </details>
                    )}
                  </div>
                  {!d.isAvailable ? (
                    <p>Currently unavailable for bookings.</p>
                  ) : (
                    <>
                      <label>
                        Visit date · {d.clinic.timezone}
                        <input
                          type="date"
                          min={today}
                          value={day}
                          onChange={(e) => {
                            select("");
                            setDate(e.target.value);
                            mutation.reset();
                          }}
                        />
                      </label>
                      {day < today ? (
                        <p role="alert">Select today or a future date.</p>
                      ) : (
                        <Result query={slots}>
                          {(items) =>
                            items.length ? (
                              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                                {items.map((s) => (
                                  <button
                                    className="choice"
                                    key={s.start.utc}
                                    aria-pressed={s.start.utc === time}
                                    onClick={() => {
                                      select(s.start.utc);
                                      mutation.reset();
                                    }}
                                  >
                                    {s.start.localTime}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <p>No available slots. Try another date.</p>
                            )
                          }
                        </Result>
                      )}
                      {selected && (
                        <strong className="text-sm">
                          {day} · {selected.start.localTime}–
                          {selected.end.localTime} · {d.clinic.timezone}
                        </strong>
                      )}
                    </>
                  )}
                </>
              )}
            </Result>
          )}
          {kind !== "reschedule" && (
            <label>
              {kind === "book" ? "Visit reason" : "Cancellation reason"}{" "}
              (optional)
              <input
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          {mutation.isError && <p role="alert">{message(mutation.error)}</p>}
          {mutation.error instanceof ApiError &&
            mutation.error.status === 409 && (
              <button onClick={() => slots.refetch()}>Refresh slots</button>
            )}
          <button
            disabled={!ready || mutation.isPending}
            className={
              "btn " +
              (kind === "cancel" ? "bg-rose-700 hover:bg-rose-900" : "")
            }
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending
              ? "Saving…"
              : kind === "book"
                ? "Confirm booking"
                : kind === "cancel"
                  ? "Confirm cancellation"
                  : "Confirm reschedule"}
          </button>
        </fieldset>
      )}
    </Modal>
  );
}
