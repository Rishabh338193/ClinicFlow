import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { message, profileQuery, type Patient } from "./data";

const fields = [
  ["name", "Full name", 100],
  ["phone", "Phone", 21],
  ["dateOfBirth", "Date of birth", 10],
  ["gender", "Gender", 0, ["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"]],
  [
    "bloodGroup",
    "Blood group",
    0,
    ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
  ],
  ["allergies", "Allergies", 500],
  ["emergencyContactName", "Emergency contact", 100],
  ["emergencyContactPhone", "Emergency phone", 21],
  ["address", "Address", 300],
] as const;
export default function Profile({
  patient,
  notify,
}: {
  patient: Patient;
  notify: (s: string) => void;
}) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (changes: Record<string, string | null>) =>
      api<{ patient: Patient }>("/patients/me", changes, "PATCH"),
    onSuccess: ({ patient }) => {
      client.setQueryData(profileQuery.queryKey, patient);
      notify("Profile updated");
    },
  });
  return (
    <>
      <h1>My profile</h1>
      <p className="mb-5 mt-2">{patient.email} · Use fictional details only.</p>
      <form
        className="panel p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const changes: Record<string, string | null> = {};
          for (const [name] of fields)
            changes[name] = String(values.get(name) ?? "").trim() || null;
          mutation.mutate(changes);
        }}
      >
        <fieldset
          className="grid min-w-0 gap-5 sm:grid-cols-2"
          disabled={mutation.isPending}
        >
          {fields.map(([name, label, max, options]) => {
            const dob = name === "dateOfBirth";
            const phone = name === "phone" || name === "emergencyContactPhone";
            const value =
              (name === "name" || name === "phone"
                ? patient[name]
                : patient.patientProfile?.[name]) ?? "";
            return (
              <label key={name} className="min-w-0">
                {label}
                {options ? (
                  <select name={name} defaultValue={value}>
                    <option value="">Unspecified</option>
                    {options.map((o) => (
                      <option key={o} value={o}>
                        {name === "gender"
                          ? o.replaceAll("_", " ").toLowerCase()
                          : o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={dob ? "date" : phone ? "tel" : "text"}
                    name={name}
                    required={name === "name"}
                    pattern={
                      phone
                        ? String.raw`\+?[0-9\s\-]{7,20}`
                        : name === "name"
                          ? String.raw`.*\S.*\S.*`
                          : undefined
                    }
                    title={
                      phone
                        ? "7 to 20 digits, spaces or hyphens with an optional leading +"
                        : undefined
                    }
                    maxLength={max}
                    defaultValue={dob ? value.slice(0, 10) : value}
                  />
                )}
              </label>
            );
          })}
        </fieldset>
        {mutation.isError && (
          <p className="mt-4" role="alert">
            {message(mutation.error)}
          </p>
        )}
        <button className="btn mt-6" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving…" : "Save changes"}
        </button>
      </form>
    </>
  );
}
