import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { LocationRequest } from "./locationRequest.svelte";

const STATUSES = {
  ask: { location: "prompt", coarseLocation: "prompt" },
  coarse: { location: "prompt", coarseLocation: "granted" },
} as const;

let requests = 0;

function phone(status: (typeof STATUSES)[keyof typeof STATUSES]): void {
  requests = 0;
  mockIPC((cmd) => {
    switch (cmd) {
      case "plugin:location-settings|is_location_enabled":
        return true;
      case "plugin:geolocation|check_permissions":
        return status;
      case "plugin:geolocation|request_permissions":
        requests += 1;
        return { location: "granted", coarseLocation: "granted" };
    }
  });
}

function stateOf<T>(promise: Promise<T>): Promise<T | "pending"> {
  return Promise.race([
    promise,
    new Promise<"pending">((settle) => setTimeout(settle, 0, "pending")),
  ]);
}

afterEach(() => {
  clearMocks();
});

test.each(["ask", "coarse"] as const)(
  "a second tap while the %s dialog is coming is ignored, and the first tap still gets its answer",
  async (need) => {
    phone(STATUSES[need]);
    const request = new LocationRequest();
    const button = document.createElement("button");

    const first = request.mayLocate(button);
    const second = request.mayLocate(button);
    await vi.waitFor(() => expect(request.asking?.need).toBe(need));

    expect(await stateOf(second)).toBe(false);
    expect(await stateOf(first)).toBe("pending");
    request.answer(true);
    expect(await stateOf(first)).toBe(true);
    expect(requests).toBe(1);
  },
);
