import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { message, type Meta } from "./data";

export function Result<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.isError)
    return (
      <div role="alert" className="panel p-5">
        {message(query.error)}{" "}
        <button className="underline" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    );
  if (!query.isSuccess)
    return (
      <div role="status" aria-label="Loading" className="grid gap-3">
        {[1, 2].map((i) => (
          <div
            key={i}
            className="h-24 rounded-2xl bg-slate-200 motion-safe:animate-pulse"
          />
        ))}
      </div>
    );
  return children(query.data);
}
export function Pages({
  meta,
  go,
}: {
  meta: Meta;
  go: (page: number) => void;
}) {
  if (meta.totalPages < 2) return null;
  return (
    <div className="mt-5 flex items-center justify-center gap-4 text-sm">
      <button disabled={!meta.hasPrevPage} onClick={() => go(meta.page - 1)}>
        Previous
      </button>
      {meta.page} / {meta.totalPages}
      <button disabled={!meta.hasNextPage} onClick={() => go(meta.page + 1)}>
        Next
      </button>
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
  busy,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="patient m-auto max-h-[90dvh] w-[min(94vw,580px)] rounded-3xl p-5 text-ink shadow-xl backdrop:bg-slate-950/40 sm:p-8"
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-left text-2xl" id="title">
          {title}
        </h2>
        <button aria-label="Close" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
