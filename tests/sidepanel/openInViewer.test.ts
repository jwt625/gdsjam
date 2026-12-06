import { gzipSync } from "node:zlib";
import { get, writable } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";

const collab = writable({ isInSession: false, isHost: false });
const uploadFile = vi.fn().mockResolvedValue(undefined);
const storePendingFile = vi.fn();
const loadGDSIIFromBuffer = vi.fn().mockResolvedValue(undefined);
const resetComments = vi.fn();
const setError = vi.fn();

vi.mock("../../src/stores/collaborationStore", () => ({
	collaborationStore: { subscribe: collab.subscribe, uploadFile, storePendingFile },
}));
vi.mock("../../src/stores/commentStore", () => ({ commentStore: { reset: resetComments } }));
vi.mock("../../src/stores/gdsStore", () => ({
	gdsStore: { setLoading: vi.fn(), updateProgress: vi.fn(), setError },
}));
vi.mock("../../src/lib/utils/gdsLoader", () => ({ loadGDSIIFromBuffer }));

const { canOpenFiles, isLayoutFileName, openLayoutBuffer } = await import(
	"../../src/lib/examples/openInViewer"
);

describe("openLayoutBuffer", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		collab.set({ isInSession: false, isHost: false });
	});

	it("gunzips .gds.gz, loads under the plain name and keeps it as the pending session file", async () => {
		const plain = Uint8Array.from({ length: 300 }, (_, i) => i % 256);
		const compressed = gzipSync(plain);
		const ok = await openLayoutBuffer(
			compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength),
			"chip.gds.gz",
		);
		expect(ok).toBe(true);
		const [buffer, name] = loadGDSIIFromBuffer.mock.calls[0] as [ArrayBuffer, string];
		expect(name).toBe("chip.gds");
		expect(Array.from(new Uint8Array(buffer))).toEqual(Array.from(plain));
		expect(resetComments).toHaveBeenCalledOnce();
		expect(storePendingFile).toHaveBeenCalledWith(buffer, "chip.gds");
		expect(uploadFile).not.toHaveBeenCalled();
	});

	it("uploads to the session when hosting, and does nothing for a session viewer", async () => {
		collab.set({ isInSession: true, isHost: true });
		await openLayoutBuffer(new ArrayBuffer(4), "a.gds");
		expect(uploadFile).toHaveBeenCalledOnce();
		expect(storePendingFile).not.toHaveBeenCalled();

		vi.clearAllMocks();
		collab.set({ isInSession: true, isHost: false });
		expect(get(canOpenFiles)).toBe(false);
		await openLayoutBuffer(new ArrayBuffer(4), "a.gds");
		expect(uploadFile).not.toHaveBeenCalled();
		expect(storePendingFile).not.toHaveBeenCalled();
	});

	it("reports a corrupt gzip file and does not load it", async () => {
		const ok = await openLayoutBuffer(new Uint8Array([0x1f, 0x8b, 1, 2, 3]).buffer, "bad.gds.gz");
		expect(ok).toBe(false);
		expect(loadGDSIIFromBuffer).not.toHaveBeenCalled();
		expect(setError).toHaveBeenCalledWith(expect.stringContaining("bad.gds.gz"));
	});

	it("recognizes layout file names", () => {
		for (const name of ["a.gds", "a.GDSII", "a.dxf", "a.gds.gz"])
			expect(isLayoutFileName(name)).toBe(true);
		for (const name of ["a.lvs.json", "a.gz", "a.txt"]) expect(isLayoutFileName(name)).toBe(false);
	});
});
