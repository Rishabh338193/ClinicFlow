// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthForm } from "./AuthForm";
import { ApiError, signIn } from "./api";
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  signIn: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function form(register: boolean) {
  const { container } = render(
    <MemoryRouter>
      <AuthForm register={register} />
    </MemoryRouter>,
  );
  const fill = (name: string, value: string) =>
    fireEvent.change(container.querySelector("[name=" + name + "]")!, {
      target: { value },
    });
  fill("email", "qa@clinicflow.example");
  fill("password", "Example22");
  return {
    fill,
    submit: () => fireEvent.submit(container.querySelector("form")!),
  };
}
it("validates trimmed patient names and UTF-8 byte length before submitting", () => {
  const { fill, submit } = form(true);
  fill("name", "  ");
  submit();
  expect(screen.getByRole("alert").textContent).toContain("name");
  fill("name", "Synthetic");
  fill("password", "Az1" + "é".repeat(35));
  submit();
  expect(screen.getByRole("alert").textContent).toContain("72 UTF-8 bytes");
  expect(signIn).not.toHaveBeenCalled();
});
it("blocks duplicate submissions while pending and restores the form after rejection", async () => {
  const { fill, submit } = form(true);
  fill("name", " Synthetic ");
  fill("phone", "12345678");
  vi.mocked(signIn).mockRejectedValueOnce(
    new ApiError(409, "REGISTRATION_UNAVAILABLE", "Check details"),
  );
  submit();
  submit();
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(signIn).toHaveBeenCalledWith(
    "register",
    expect.objectContaining({ phone: "12345678", name: "Synthetic" }),
  );
  expect((await screen.findByRole("alert")).textContent).toBe("Check details");
  expect(
    screen
      .getByRole("button", { name: "Create account" })
      .hasAttribute("disabled"),
  ).toBe(false);
});
it("toggles password visibility and hides network diagnostics", async () => {
  const { submit } = form(false);
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(screen.getByLabelText("Password").getAttribute("type")).toBe("text");
  vi.mocked(signIn).mockRejectedValueOnce(new Error("private"));
  submit();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not connect",
  );
});
