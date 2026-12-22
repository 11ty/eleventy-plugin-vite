import { describe, it, beforeEach, afterEach, expect, vi } from "vitest";
import eleventyPlugin from "../.eleventy.js";
import EleventyVite from "../EleventyVite.js";

function getSetup() {
	const eleventyConfig = {
		directories: { output: "dist" },
		addPassthroughCopy: vi.fn(),
		ignores: new Set(),
		setServerOptions: vi.fn(),
		on: vi.fn(),
		logger: { warn: vi.fn() },
		versionCheck: vi.fn(),
	};

	eleventyPlugin(eleventyConfig);

	return eleventyConfig.setServerOptions.mock.calls[0][0].setup;
}

describe(".eleventy.js", () => {
	it("sets up passthrough, ignores, and server options", () => {
		const ignores = new Set();

		const eleventyConfig = {
			directories: { output: "dist" },
			addPassthroughCopy: vi.fn(),
			ignores,
			setServerOptions: vi.fn(),
			on: vi.fn(),
			logger: { warn: vi.fn() },
			versionCheck: vi.fn(),
		};

		eleventyPlugin(eleventyConfig, { tempFolderName: ".test-11ty-vite" });

		expect(eleventyConfig.addPassthroughCopy).toHaveBeenCalled();
		expect([...ignores].some((i) => i.includes(".test-11ty-vite"))).toBe(true);
		expect(eleventyConfig.setServerOptions).toHaveBeenCalled();
		expect(typeof eleventyConfig.setServerOptions.mock.calls[0][0].setup).toBe("function");
		expect(eleventyConfig.on).toHaveBeenCalled();
	});
});

describe("serverOptions.setup", () => {
	let events;
	let sigintListeners;

	beforeEach(() => {
		events = [];
		sigintListeners = process.listeners("SIGINT");

		let count = 0;
		vi.spyOn(EleventyVite.prototype, "getServer").mockImplementation(async () => {
			const id = ++count;
			events.push(`create ${id}`);

			return {
				middlewares: vi.fn(),
				close: vi.fn(async () => {
					// Yield first, so that a missing `await` changes the event order
					await new Promise((resolve) => setTimeout(resolve));
					events.push(`close ${id}`);
				}),
			};
		});
	});

	afterEach(async () => {
		vi.restoreAllMocks();

		for (const listener of process.listeners("SIGINT")) {
			if (!sigintListeners.includes(listener)) {
				process.off("SIGINT", listener);
				// Closes the last server, which the plugin module keeps between tests
				await listener();
			}
		}
	});

	it("closes the previous Vite server before creating another", async () => {
		const setup = getSetup();
		await setup();
		await setup();

		expect(events).toEqual(["create 1", "close 1", "create 2"]);
	});

	it("closes the previous Vite server after a config reset", async () => {
		await getSetup()();
		await getSetup()();

		expect(events).toEqual(["create 1", "close 1", "create 2"]);
	});

	it("adds only one SIGINT listener", async () => {
		const setup = getSetup();
		await setup();
		await setup();
		await getSetup()();

		expect(process.listenerCount("SIGINT")).toBe(sigintListeners.length + 1);
	});

	it("returns a close hook that closes the Vite server once and removes the SIGINT listener", async () => {
		const { close } = await getSetup()();
		await close();
		await close();

		expect(events).toEqual(["create 1", "close 1"]);
		expect(process.listenerCount("SIGINT")).toBe(sigintListeners.length);
	});

	it("does not close a newer Vite server from an older close hook", async () => {
		const setup = getSetup();
		const first = await setup();
		const second = await setup();
		await first.close();

		expect(events).toEqual(["create 1", "close 1", "create 2"]);
		expect(process.listenerCount("SIGINT")).toBe(sigintListeners.length + 1);

		await second.close();
		expect(events).toEqual(["create 1", "close 1", "create 2", "close 2"]);
	});
});
