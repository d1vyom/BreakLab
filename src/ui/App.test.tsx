// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("shows deployed revision from version.txt in the footer", async () => {
  const sha = "deadbeef1234567890abcdef1234567890abcdef";
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(sha + "\n", {
      status: 200,
      headers: { "content-type": "text/plain" },
    }),
  );

  render(<App />);
  expect(await screen.findByText(`Revision: ${sha}`)).toBeTruthy();
});

test("falls back to local revision when version.txt is missing or HTML", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
    .mockResolvedValueOnce(
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

  render(<App />);
  expect(screen.getByText("Revision: local")).toBeTruthy();

  cleanup();
  render(<App />);
  expect(screen.getByText("Revision: local")).toBeTruthy();
});
