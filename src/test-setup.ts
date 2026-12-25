import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach } from "vitest";

// jsdom does not implement modal dialogs.
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

afterEach(async () => {
  cleanup();
  // Listeners are removed in a promise that still needs the mocks.
  await new Promise((resolve) => setTimeout(resolve));
  clearMocks();
  localStorage.clear();
});
