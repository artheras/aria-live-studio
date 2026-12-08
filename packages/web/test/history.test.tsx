import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { RoundSummary } from "@aria-live/shared";
import { HistoryPage } from "../src/history/History";

const first: RoundSummary = {
  id: "r1", index: 1, openedAt: 100, closedAt: 200, prompt: "Build the tutorial",
  ideaCount: 0, voters: 0, winner: null, task: null, execution: null,
};
const second: RoundSummary = { ...first, id: "r2", index: 2, openedAt: 300, prompt: "Fix the timer" };

function mockHistory() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ rounds: [first, second] }))));
  render(<HistoryPage />);
}

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("downloads Markdown for just the visible history rounds", async () => {
  const createObjectURL = vi.fn((_blob: Blob) => "blob:recap");
  const revokeObjectURL = vi.fn();
  const NativeURL = URL;
  vi.stubGlobal("URL", Object.assign(class extends NativeURL {}, { createObjectURL, revokeObjectURL }));
  const links: { href: string; name: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    links.push({ href: this.href, name: this.download });
  });
  mockHistory();
  await screen.findByRole("button", { name: "Download recap (.md)" });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "timer" } });
  fireEvent.click(screen.getByRole("button", { name: "Download filtered (1)" }));

  expect(createObjectURL).toHaveBeenCalledOnce();
  const blob = createObjectURL.mock.calls[0]?.[0];
  if (!blob) throw new Error("Missing recap file");
  expect(blob.type).toBe("text/markdown;charset=utf-8");
  const markdown = await readBlob(blob);
  expect(markdown).toContain("## Round 2: Fix the timer");
  expect(markdown).not.toContain("Build the tutorial");
  expect(links).toEqual([{ href: "blob:recap", name: "aria-live-stream-recap.md" }]);
  expect(screen.getByRole("status").textContent).toBe("Download started for 1 round.");
  await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:recap"), { timeout: 2000 });
});

it("offers a usable alternative when copying is denied", async () => {
  mockHistory();
  fireEvent.click(await screen.findByRole("button", { name: "Copy recap" }));
  expect(await screen.findByText(/Couldn't copy the recap/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download recap (.md)" })).toBeTruthy();
});
