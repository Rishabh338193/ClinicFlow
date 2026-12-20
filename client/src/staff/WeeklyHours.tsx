import { useState } from "react";
import type { Doctor } from "../patient/data";
type Window = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMinutes?: number | null;
};
export type Provider = Omit<Doctor, "availabilities"> & {
  isActive: boolean;
  availabilities: Window[];
};
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export function Hours({ doctor: d }: { doctor: Provider }) {
  return (
    <div className="mt-4">
      <h4 className="text-sm font-bold">Weekly hours · {d.clinic.timezone}</h4>
      {!d.availabilities.length && <p>No hours configured.</p>}
      <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {d.availabilities.map((w) => (
          <li
            key={w.dayOfWeek + w.startTime}
            className="rounded-xl bg-slate-50 p-3 text-sm"
          >
            {days[w.dayOfWeek]} · {w.startTime}–{w.endTime}
            {w.slotDurationMinutes && " · " + w.slotDurationMinutes + " min"}
          </li>
        ))}
      </ul>
    </div>
  );
}
export function DoctorFields({
  doctor: d,
  self = false,
}: {
  doctor?: Provider;
  self?: boolean;
}) {
  return (
    <>
      <label>
        Specialization
        <input
          name="specialization"
          required
          minLength={2}
          maxLength={100}
          defaultValue={d?.specialization}
        />
      </label>
      {!self && (
        <label>
          Consultation fee (₹)
          <input
            type="number"
            min={0}
            max={100000}
            step="0.01"
            required
            name="consultationFee"
            defaultValue={d?.consultationFee ?? 0}
          />
        </label>
      )}
      <label>
        Consultation minutes
        <input
          type="number"
          min={5}
          max={120}
          required
          name="consultationDurationMinutes"
          defaultValue={d?.consultationDurationMinutes ?? 15}
        />
      </label>
      <label>
        Biography
        <input name="bio" maxLength={500} defaultValue={d?.bio ?? ""} />
      </label>
      {d && (
        <label className="flex items-center gap-2">
          <input
            className="m-0 size-5"
            name="isAvailable"
            type="checkbox"
            defaultChecked={d.isAvailable}
          />
          Accept bookings
        </label>
      )}
    </>
  );
}
export function WeeklyHours({ doctor }: { doctor: Provider }) {
  const [rows, set] = useState(() =>
    doctor.availabilities.map((w, i) => ({ ...w, key: String(i) })),
  );
  return (
    <>
      <p className="text-sm">
        Confirm to replace all weekly hours in {doctor.clinic.timezone}. Leave
        minutes blank to use the profile duration. Removing every window closes
        all slots.
      </p>
      {rows.map((w, i) => (
        <fieldset
          className="grid min-w-0 grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3"
          key={w.key}
        >
          <legend className="text-sm font-bold">Window {i + 1}</legend>
          <label>
            Day
            <select name="day" defaultValue={w.dayOfWeek}>
              {days.map((day, index) => (
                <option key={day} value={index}>
                  {day}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minutes
            <input
              name="duration"
              type="number"
              min={5}
              max={120}
              placeholder={String(doctor.consultationDurationMinutes)}
              defaultValue={w.slotDurationMinutes ?? ""}
            />
          </label>
          <label>
            Start
            <input
              type="time"
              name="start"
              required
              defaultValue={w.startTime}
            />
          </label>
          <label>
            End
            <input type="time" name="end" required defaultValue={w.endTime} />
          </label>
          <button
            className="text-left text-sm text-rose-700"
            type="button"
            onClick={() => set(rows.filter((row) => row.key !== w.key))}
          >
            Remove
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={rows.length >= 35}
        className="btn secondary compact"
        onClick={() =>
          set([
            ...rows,
            {
              key: crypto.randomUUID(),
              dayOfWeek: 1,
              startTime: "09:00",
              endTime: "12:00",
            },
          ])
        }
      >
        Add window
      </button>
    </>
  );
}
