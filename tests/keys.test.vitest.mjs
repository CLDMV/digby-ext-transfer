/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: tests/keys.test.vitest.mjs
 *	@Date: 2026-12-24T01:39:06-08:00 (1798105146)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-24T01:39:06-08:00 (1798105146)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/**
 * @fileoverview The keys for signed zone copies (CLDMV/digby#27): the record type's gate, `keyFor`, and the commands
 * on a composed host with sqlite, atomic actions, the action journal and rummage's own file secret store (which can
 * undo a write; the harness's in-memory one cannot).
 *
 * The package's own modules are imported inside the rows, so that a tree without them fails row by row.
 */

import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { format, inspect } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { install } from "@cldmv/rummage/secrets";
import { composeTestHost, scratchDir } from "@cldmv/rummage/testing";
import { UUID } from "@cldmv/rummage/uuid";
import { wire } from "./helpers/real-wire.mjs";

const req = createRequire(import.meta.url);
const rummageDir = path.dirname(req.resolve("@cldmv/rummage/package.json"));
const storeDir = path.join(rummageDir, "packages", "rummage-ext-store");
const sqliteDir = path.join(rummageDir, "packages", "rummage-ext-store-driver-sqlite");

const ADMIN = { sub: "p_ada", email: "ada@example.com", deviceId: "d_ada", isAdmin: true, roles: [] };
const MEMBER = { sub: "p_bo", email: "bo@example.com", deviceId: "d_bo", isAdmin: false, roles: [] };
const READONLY = { ...ADMIN, deviceId: "d_render", readOnly: true };
const SELF = "@cldmv/digby-ext-transfer";

/** The package's modules, with the real codec captured into the seam. */
async function lib() {
	const [codec, keys] = await Promise.all([import("../src/lib/codec.mjs"), import("../src/lib/keys.mjs")]);
	codec.setWire(wire);
	return { codec, keys };
}

const secretText = (octets) => randomBytes(octets).toString("base64");

/* ---- what the composed rows share ---- */

let t;
let backend;
let announced;
/** Every write the secret store took: `{ extId, key, value }`. */
const written = [];
/** `throw`: the store takes the write and then fails. `refuse`: it says no and writes nothing. */
const fault = { mode: null };
/** Every answer and refusal of every command, but for the answer of a reveal that succeeded. */
const answers = [];
/** Secrets that were typed into a command that refused them. */
const typed = [];
const logged = [];

beforeAll(async () => {
	for (const method of ["log", "info", "warn", "error", "debug"]) {
		const real = console[method].bind(console);
		vi.spyOn(console, method).mockImplementation((...args) => {
			logged.push(format(...args));
			real(...args);
		});
	}
	backend = await install({ cipher: "portable", passphrase: "a passphrase for this test", fallbackDir: scratchDir("keys-secrets-") });
	const secrets = {
		...backend,
		set: async (extId, key, value, opts) => {
			if (fault.mode === "refuse") return false;
			const done = await backend.set(extId, key, value, opts);
			written.push({ extId, key, value });
			if (fault.mode === "throw") throw new Error("the secret store failed after the write");
			return done;
		}
	};
	t = await composeTestHost({
		ext: new URL("..", import.meta.url),
		packages: [storeDir, sqliteDir],
		store: "sqlite",
		app: "digby",
		actions: { transactions: true, effects: true, queue: true },
		services: { secrets }
	});
	announced = t.events.record("data:changed");
}, 300_000);

afterAll(async () => {
	await t?.close();
	vi.restoreAllMocks();
});

/** One key command as `who`, settled. */
async function run(who, command, input) {
	try {
		const value = await t.as(who).invoke(`transfer.key.${command}`, input);
		if (command !== "reveal") answers.push(inspect(value, { depth: 8 }));
		return { ok: true, value, code: null };
	} catch (err) {
		answers.push(inspect(err, { depth: 8 }));
		return { ok: false, err, code: err?.code ?? "no code", field: err?.field ?? null };
	}
}

const listed = async () => (await run(ADMIN, "list")).value;
const listedKey = async (name) => (await listed()).find((key) => key.name === name);
const lastWrite = () => written.at(-1);
const stored = (write) => backend.get(write.extId, write.key);

/** Make a key and answer the write that holds its secret. */
async function made(name, algorithm) {
	const reply = await run(ADMIN, "make", { name, algorithm });
	expect(reply.code).toBeNull();
	return lastWrite();
}

/* ---- the record type's gate, without a host ---- */

describe("the gate of the record type", () => {
	const whole = () => ({ name: "Gate.example.com.", key: wire.domain.key("Gate.example.com."), algorithm: "hmac-sha256.", made: 1, origin: "made", revealed: false });
	const mine = { module: SELF };
	const codeOf = (fn) => {
		try {
			fn();
			return null;
		} catch (err) {
			return err.code;
		}
	};

	it("refuses every write that does not come from this extension", async () => {
		const { checkKeyWrite } = (await lib()).keys;
		for (const module of [null, "@cldmv/digby-ext-zones"]) {
			expect(codeOf(() => checkKeyWrite({ op: "create", fields: whole() }, null, { module }))).toBe("NOT_OURS");
			expect(codeOf(() => checkKeyWrite({ op: "update", fields: { revealed: true } }, whole(), { module }))).toBe("NOT_OURS");
			expect(codeOf(() => checkKeyWrite({ op: "delete" }, whole(), { module }))).toBe("NOT_OURS");
		}
	});

	it("admits this extension's whole create, its one mark and its delete", async () => {
		const { checkKeyWrite } = (await lib()).keys;
		expect(codeOf(() => checkKeyWrite({ op: "create", fields: whole() }, null, mine))).toBeNull();
		expect(codeOf(() => checkKeyWrite({ op: "create", fields: { ...whole(), origin: "entered", revealed: true } }, null, mine))).toBeNull();
		expect(codeOf(() => checkKeyWrite({ op: "update", fields: { revealed: true } }, whole(), mine))).toBeNull();
		expect(codeOf(() => checkKeyWrite({ op: "delete" }, whole(), mine))).toBeNull();
	});

	it("refuses a create that is not a whole key and nothing else", async () => {
		const { checkKeyWrite } = (await lib()).keys;
		const { made: _made, ...short } = whole();
		const wrong = [
			short,
			{ ...whole(), secret: "x" },
			{ ...whole(), name: "gate.example.com" },
			{ ...whole(), key: "Gate.example.com." },
			{ ...whole(), algorithm: "hmac-sha1." },
			{ ...whole(), origin: "copied" },
			{ ...whole(), revealed: true },
			{ ...whole(), origin: "entered" },
			{ ...whole(), made: "today" }
		];
		expect(wrong.map((fields) => codeOf(() => checkKeyWrite({ op: "create", fields }, null, mine)))).toEqual(wrong.map(() => "BAD_WRITE"));
	});

	it("refuses every other change, a second mark and a move", async () => {
		const { checkKeyWrite } = (await lib()).keys;
		const shown = { ...whole(), revealed: true };
		expect(codeOf(() => checkKeyWrite({ op: "update", fields: { revealed: true } }, shown, mine))).toBe("ALREADY_REVEALED");
		expect(codeOf(() => checkKeyWrite({ op: "update", fields: { revealed: false } }, shown, mine))).toBe("BAD_WRITE");
		expect(codeOf(() => checkKeyWrite({ op: "update", fields: { algorithm: "hmac-sha512." } }, whole(), mine))).toBe("BAD_WRITE");
		expect(codeOf(() => checkKeyWrite({ op: "update", fields: { revealed: true, name: "other." } }, whole(), mine))).toBe("BAD_WRITE");
		expect(codeOf(() => checkKeyWrite({ op: "move", fields: {} }, whole(), mine))).toBe("BAD_WRITE");
	});
});

/* ---- the seam ---- */

describe("the seam to the codec", () => {
	it("refuses a codec that lacks a leaf, naming it, and keeps the one it had", async () => {
		const { codec } = await lib();
		const lacking = { domain: { canonical: wire.domain.canonical }, errors: { is: wire.errors.is } };
		expect(() => codec.setWire(lacking)).toThrow(/domain\.key/);
		expect(codec.nameOf("still.example.com")?.name).toBe("still.example.com.");
	});

	it("reads a name as absolute, keeps its case, folds its key and takes neither the root nor a non-name", async () => {
		const { codec } = await lib();
		expect(codec.nameOf("Axfr.Example.COM")).toEqual({ name: "Axfr.Example.COM.", key: wire.domain.key("axfr.example.com.") });
		expect([".", "", "a..example.com", `${"a".repeat(64)}.example.com`, 5, undefined].map((text) => codec.nameOf(text))).toEqual([null, null, null, null, null, null]);
	});

	it("lets a fault of the codec go on up instead of calling it a bad name", async () => {
		const { codec } = await lib();
		try {
			codec.setWire({
				domain: {
					canonical: () => {
						throw new TypeError("broken leaf");
					},
					key: wire.domain.key
				},
				errors: { is: wire.errors.is }
			});
			expect(() => codec.nameOf("a.example.com")).toThrow("broken leaf");
		} finally {
			codec.setWire(wire);
		}
	});
});

/* ---- keyFor, over stand-in stores ---- */

/** Keys over two maps, with switches that make either store fail. */
async function standIn() {
	const { createKeys } = (await lib()).keys;
	const rows = [];
	const values = new Map();
	const broken = { records: false, secrets: false, sealed: false };
	const records = {
		find: async (_type, where) => {
			if (broken.records) throw new Error("the database cannot be read");
			return rows.filter((row) => row.key === where.key).map((row) => ({ ...row }));
		},
		query: async () => rows,
		apply: async ({ op, id, fields }) => {
			const at = rows.findIndex((row) => row.id === id);
			if (op === "create") rows.push({ id, rowVersion: 1, ...fields });
			else if (op === "delete") rows.splice(at, 1);
			// as the real store answers a write that changes nothing
			else if (Object.entries(fields).every(([field, value]) => rows[at][field] === value)) return { status: "noop", record: rows[at] };
			else Object.assign(rows[at], fields);
			return { status: "applied", record: op === "delete" ? null : rows.at(op === "create" ? -1 : at) };
		}
	};
	const secrets = {
		get: async (key, opts) => {
			if (broken.secrets) throw new Error("the secrets file cannot be read");
			if (broken.sealed) {
				if (opts?.strict === true) throw Object.assign(new Error("the secret cannot be decrypted"), { code: "secret-unreadable" });
				return null;
			}
			return values.get(key) ?? null;
		},
		set: async (key, value) => {
			if (value === null) values.delete(key);
			else values.set(key, value);
			return true;
		}
	};
	return { keys: createKeys({ records, secrets }), values, broken };
}

describe("keyFor", () => {
	it("gives the secret's octets for the name and the algorithm, however they are written", async () => {
		const { keys } = await standIn();
		const secret = secretText(32);
		await keys.enter({ name: "Peer.example.com", algorithm: "hmac-sha256", secret });
		const found = await keys.keyFor("PEER.example.COM.", "HMAC-SHA256.");
		expect(found).toEqual({ name: "Peer.example.com.", algorithm: "hmac-sha256.", secret: Buffer.from(secret, "base64") });
	});

	it("gives nothing for another name, another algorithm of the same name, SHA-1, MD5 or a non-name", async () => {
		const { keys } = await standIn();
		await keys.make({ name: "one.example.com" });
		const asked = [
			["two.example.com.", "hmac-sha256."],
			["one.example.com.", "hmac-sha512."],
			["one.example.com.", "hmac-sha1."],
			["one.example.com.", "hmac-md5.sig-alg.reg.int."],
			["a..b.", "hmac-sha256."]
		];
		const found = [];
		for (const [name, algorithm] of asked) found.push(await keys.keyFor(name, algorithm));
		expect(found).toEqual([null, null, null, null, null]);
	});

	it("gives nothing for a removed key at once", async () => {
		const { keys } = await standIn();
		await keys.make({ name: "gone.example.com" });
		expect(await keys.keyFor("gone.example.com.", "hmac-sha256.")).not.toBeNull();
		await keys.remove({ name: "gone.example.com" });
		expect(await keys.keyFor("gone.example.com.", "hmac-sha256.")).toBeNull();
	});

	it("gives nothing for a record whose secret is gone", async () => {
		const { keys, values } = await standIn();
		await keys.make({ name: "bare.example.com" });
		values.clear();
		expect(await keys.keyFor("bare.example.com.", "hmac-sha256.")).toBeNull();
	});

	it("throws when a store cannot be read, a secret that cannot be decrypted included", async () => {
		const { keys, broken } = await standIn();
		await keys.make({ name: "fault.example.com" });
		const ask = () => keys.keyFor("fault.example.com.", "hmac-sha256.");
		broken.records = true;
		await expect(ask()).rejects.toThrow("the database cannot be read");
		broken.records = false;
		broken.secrets = true;
		await expect(ask()).rejects.toThrow("the secrets file cannot be read");
		broken.secrets = false;
		broken.sealed = true;
		await expect(ask()).rejects.toThrow("cannot be decrypted");
	});
});

describe("reveal and list, over stand-in stores", () => {
	it("shows it to one of two who both read the key before either marked it", async () => {
		const { keys } = await standIn();
		await keys.make({ name: "twice.example.com" });
		const replies = await Promise.allSettled([keys.reveal({ name: "twice.example.com" }), keys.reveal({ name: "twice.example.com" })]);
		expect(replies.map((reply) => (reply.status === "fulfilled" ? "shown" : reply.reason.code))).toEqual(["shown", "ALREADY_REVEALED"]);
	});

	it("lists the keys by name, whatever the length of the first label or the letter case", async () => {
		const { keys } = await standIn();
		for (const name of ["zz.example.com", "Bbb.example.com", "aaa.example.com"]) await keys.make({ name });
		expect((await keys.list()).map((key) => key.name)).toEqual(["aaa.example.com.", "Bbb.example.com.", "zz.example.com."]);
	});

	it("lists a key whose secret cannot be decrypted as not usable, and no other fault that way", async () => {
		const { keys, broken } = await standIn();
		await keys.make({ name: "sealed.example.com" });
		broken.sealed = true;
		await expect(keys.list()).resolves.toMatchObject([{ name: "sealed.example.com.", usable: false }]);
		broken.sealed = false;
		broken.secrets = true;
		await expect(keys.list()).rejects.toThrow("the secrets file cannot be read");
	});
});

/* ---- the commands ---- */

describe("the key commands", () => {
	it("makes a key, answering its name and algorithm only", async () => {
		const reply = await run(ADMIN, "make", { name: "Make.example.com" });
		expect(reply.value).toEqual({ name: "Make.example.com.", algorithm: "hmac-sha256." });
		const write = lastWrite();
		expect(write.key).toMatch(/^tsig-key\./);
		expect(await stored(write)).toBe(write.value);
		expect(await listedKey("Make.example.com.")).toEqual({
			name: "Make.example.com.",
			algorithm: "hmac-sha256.",
			made: expect.any(Number),
			origin: "made",
			revealed: false,
			usable: true
		});
	});

	it("makes a secret as long as the algorithm's output, never the same twice", async () => {
		const lengths = [];
		const secrets = [];
		for (const [index, algorithm] of ["hmac-sha256", "hmac-sha384", "hmac-sha512", "hmac-sha256", "hmac-sha256"].entries()) {
			const write = await made(`len${index}.example.com`, algorithm);
			lengths.push(Buffer.from(write.value, "base64").length);
			secrets.push(write.value);
		}
		expect(lengths).toEqual([32, 48, 64, 32, 32]);
		expect(new Set(secrets).size).toBe(5);
	});

	it("refuses a name that is taken, in any letter case, and leaves the first key as it was", async () => {
		const first = await made("taken.example.com");
		const count = written.length;
		const again = await run(ADMIN, "make", { name: "TAKEN.example.com." });
		expect([again.code, again.field]).toEqual(["invalid-request", "key"]);
		const typedSecret = secretText(32);
		typed.push(typedSecret);
		expect((await run(ADMIN, "enter", { name: "Taken.example.com", secret: typedSecret })).code).toBe("invalid-request");
		expect(written.length).toBe(count);
		expect(await stored(first)).toBe(first.value);
	});

	it("refuses a name or an algorithm it cannot take, and writes nothing", async () => {
		const count = written.length;
		const before = (await listed()).length;
		const codes = [];
		for (const input of [undefined, {}, { name: "." }, { name: "a..b" }, { name: 5 }, { name: "x.example.com", algorithm: "hmac-sha1" }, { name: "x.example.com", algorithm: "hmac-md5.sig-alg.reg.int" }]) {
			codes.push((await run(ADMIN, "make", input)).code);
		}
		expect(codes).toEqual(["BAD_NAME", "BAD_NAME", "BAD_NAME", "BAD_NAME", "BAD_NAME", "BAD_ALGORITHM", "BAD_ALGORITHM"]);
		expect([written.length, (await listed()).length]).toEqual([count, before]);
	});

	it("shows a made key's secret once", async () => {
		const write = await made("once.example.com");
		const first = await run(ADMIN, "reveal", { name: "ONCE.example.com" });
		expect(first.value).toEqual({ name: "once.example.com.", algorithm: "hmac-sha256.", secret: write.value });
		const second = await run(ADMIN, "reveal", { name: "once.example.com" });
		expect([second.ok, second.code]).toEqual([false, "ALREADY_REVEALED"]);
		expect((await listedKey("once.example.com.")).revealed).toBe(true);
		expect((await run(ADMIN, "reveal", { name: "nobody.example.com" })).code).toBe("NOT_FOUND");
	});

	it("shows it to exactly one of two who ask at the same moment", async () => {
		await made("race.example.com");
		const replies = await Promise.all([run(ADMIN, "reveal", { name: "race.example.com" }), run(ADMIN, "reveal", { name: "race.example.com" })]);
		expect(replies.map((reply) => (reply.ok ? "shown" : reply.code)).sort()).toEqual(["ALREADY_REVEALED", "shown"]);
	});

	it("never shows an entered key", async () => {
		const secret = secretText(32);
		const reply = await run(ADMIN, "enter", { name: "typed.example.com", algorithm: "hmac-sha384", secret });
		expect(reply.value).toEqual({ name: "typed.example.com.", algorithm: "hmac-sha384." });
		expect(await listedKey("typed.example.com.")).toMatchObject({ origin: "entered", revealed: true, usable: true });
		expect((await run(ADMIN, "reveal", { name: "typed.example.com" })).code).toBe("ALREADY_REVEALED");
	});

	it("takes 16 to 256 octets of strict base64 and repeats nothing it refuses", async () => {
		for (const octets of [16, 256]) {
			const secret = secretText(octets);
			expect((await run(ADMIN, "enter", { name: `ok${octets}.example.com`, secret })).code).toBeNull();
			expect(lastWrite().value).toBe(secret);
		}
		const good = secretText(32);
		const bad = [secretText(15), secretText(257), `${good.slice(0, 20)} ${good.slice(20)}`, `${good}\n`, good.slice(0, -1), `${secretText(30)}*!?#`, randomBytes(32).toString("hex") + "-_"];
		const count = written.length;
		for (const [index, secret] of bad.entries()) {
			typed.push(secret);
			const reply = await run(ADMIN, "enter", { name: `bad${index}.example.com`, secret });
			expect([reply.code, reply.field]).toEqual(["BAD_SECRET", "secret"]);
			expect(inspect(reply.err, { depth: 8 })).not.toContain(secret.slice(0, 8));
		}
		expect((await run(ADMIN, "enter", { name: "none.example.com" })).code).toBe("BAD_SECRET");
		expect(written.length).toBe(count);
	});

	it("refuses reveal and enter to a member, a read-only session and nobody, writing nothing", async () => {
		const write = await made("guard.example.com");
		const count = written.length;
		const codes = [];
		for (const who of [MEMBER, READONLY, null]) {
			codes.push((await run(who, "reveal", { name: "guard.example.com" })).code);
			const secret = secretText(32);
			typed.push(secret);
			codes.push((await run(who, "enter", { name: "guarded.example.com", secret })).code);
		}
		expect(codes).toEqual(["PERMISSION_DENIED", "PERMISSION_DENIED", "read-only", "read-only", "PERMISSION_DENIED", "PERMISSION_DENIED"]);
		expect(written.length).toBe(count);
		expect((await listedKey("guard.example.com.")).revealed).toBe(false);
		expect(await listedKey("guarded.example.com.")).toBeUndefined();
		expect(await stored(write)).toBe(write.value);
	});

	it("refuses make, list and remove to all but an administrator, and writing to a read-only session", async () => {
		const write = await made("admins.example.com");
		const count = written.length;
		for (const who of [MEMBER, null]) {
			expect((await run(who, "make", { name: "not.example.com" })).code).toBe("PERMISSION_DENIED");
			expect((await run(who, "list")).code).toBe("PERMISSION_DENIED");
			expect((await run(who, "remove", { name: "admins.example.com" })).code).toBe("PERMISSION_DENIED");
		}
		expect((await run(READONLY, "make", { name: "not.example.com" })).code).toBe("read-only");
		expect((await run(READONLY, "remove", { name: "admins.example.com" })).code).toBe("read-only");
		expect(written.length).toBe(count);
		expect(await listedKey("not.example.com.")).toBeUndefined();
		expect(await stored(write)).toBe(write.value);
	});

	it("removes the record and the secret together", async () => {
		const write = await made("remove.example.com");
		expect((await run(ADMIN, "remove", { name: "REMOVE.example.com" })).value).toEqual({ name: "remove.example.com." });
		expect(await listedKey("remove.example.com.")).toBeUndefined();
		expect(await stored(write)).toBeNull();
		expect((await run(ADMIN, "remove", { name: "remove.example.com" })).code).toBe("NOT_FOUND");
		expect((await run(ADMIN, "make", { name: "remove.example.com" })).code).toBeNull();
	});

	it("says a key whose secret is gone is not usable, and does not mark it shown", async () => {
		const write = await made("lost.example.com");
		await backend.set(write.extId, write.key, null);
		expect(await listedKey("lost.example.com.")).toMatchObject({ revealed: false, usable: false });
		expect((await run(ADMIN, "reveal", { name: "lost.example.com" })).code).toBe("NO_SECRET");
		expect((await listedKey("lost.example.com.")).revealed).toBe(false);
	});

	it("refuses a client's create, change and delete through the record command, an administrator's too", async () => {
		const write = await made("client.example.com");
		const id = write.key.slice("tsig-key.".length);
		const fields = { name: "forged.example.com.", key: wire.domain.key("forged.example.com."), algorithm: "hmac-sha256.", made: 1, origin: "made", revealed: false };
		const codes = [];
		for (const who of [ADMIN, MEMBER]) {
			for (const mutation of [
				{ op: "create", id: UUID.TB().toString(), fields },
				{ op: "update", id, fields: { revealed: true } },
				{ op: "delete", id }
			]) {
				const reply = await t.as(who).invoke("records.apply", { opId: UUID.TB().toString(), recordType: "tsig-key", ...mutation }).then(
					() => "applied",
					(err) => err?.code ?? "no code"
				);
				codes.push(reply);
			}
		}
		expect(codes).toEqual(Array(6).fill("NOT_OURS"));
		expect(await listedKey("forged.example.com.")).toBeUndefined();
		expect(await listedKey("client.example.com.")).toMatchObject({ revealed: false, usable: true });
	});

	it("leaves neither record nor secret changed when the action fails after the secret was written", async () => {
		const kept = await made("kept.example.com");
		const secret = secretText(32);
		typed.push(secret);
		const writes = [];
		fault.mode = "throw";
		try {
			for (const [command, input] of [
				["make", { name: "failed.example.com" }],
				["enter", { name: "failed2.example.com", secret }],
				["remove", { name: "kept.example.com" }]
			]) {
				expect((await run(ADMIN, command, input)).ok).toBe(false);
				writes.push(lastWrite());
			}
		} finally {
			fault.mode = null;
		}
		expect(await listedKey("failed.example.com.")).toBeUndefined();
		expect(await listedKey("failed2.example.com.")).toBeUndefined();
		expect([await stored(writes[0]), await stored(writes[1])]).toEqual([null, null]);
		expect(await listedKey("kept.example.com.")).toMatchObject({ usable: true });
		expect(await stored(kept)).toBe(kept.value);
	});

	it("keeps no record when the secret store does not take the write", async () => {
		const secret = secretText(32);
		typed.push(secret);
		fault.mode = "refuse";
		try {
			expect((await run(ADMIN, "make", { name: "refused.example.com" })).ok).toBe(false);
			expect((await run(ADMIN, "enter", { name: "refused2.example.com", secret })).ok).toBe(false);
		} finally {
			fault.mode = null;
		}
		expect(await listedKey("refused.example.com.")).toBeUndefined();
		expect(await listedKey("refused2.example.com.")).toBeUndefined();
	});

	// Last, so that it looks at everything every row above did too.
	it("writes no secret into a log, an answer, a record, its history, the journal or an announcement", async () => {
		await made("quiet.example.com");
		expect((await run(ADMIN, "reveal", { name: "quiet.example.com" })).ok).toBe(true);
		await run(ADMIN, "reveal", { name: "quiet.example.com" });
		await run(MEMBER, "reveal", { name: "quiet.example.com" });
		const secret = secretText(48);
		expect((await run(ADMIN, "enter", { name: "quiet2.example.com", secret })).ok).toBe(true);
		for (const who of [ADMIN, MEMBER, READONLY]) await run(who, "enter", { name: "quiet2.example.com", secret });
		await listed();
		await run(ADMIN, "remove", { name: "quiet.example.com" });
		await run(ADMIN, "remove", { name: "quiet.example.com" });

		await t.actions.idle();
		await t.actions.journal.rejectionsWritten();
		const rows = await t.actions.journal.list({ state: ["queued", "running", "done", "parked", "discarded", "rejected"], limit: 500 });
		const journal = [];
		for (const row of rows) journal.push(await t.actions.journal.get(row.id, { reveal: true }));
		const files = readdirSync(t.dataDir, { recursive: true })
			.map((file) => path.join(t.dataDir, String(file)))
			.filter((file) => statSync(file).isFile())
			.map((file) => readFileSync(file, "latin1"));
		const places = {
			log: logged.join("\n"),
			answers: answers.join("\n"),
			database: files.join("\n"),
			journal: JSON.stringify(journal),
			announcements: JSON.stringify([announced, t.hostEvents])
		};

		// each place is really being read
		console.info("keys-log-probe");
		expect(logged.join("\n")).toContain("keys-log-probe");
		expect(places.answers).toContain("quiet.example.com.");
		expect(places.database).toContain("quiet2.example.com.");
		expect(places.journal).toContain("transfer.key.");
		expect(places.announcements).toContain("data:changed");

		const forbidden = new Set();
		for (const value of [...written.map((write) => write.value).filter(Boolean), ...typed]) {
			const hex = Buffer.from(value, "base64").toString("hex");
			for (const form of [value, hex]) {
				forbidden.add(form);
				forbidden.add(form.slice(0, 8));
			}
		}
		expect(forbidden.size).toBeGreaterThan(40);
		const found = [];
		for (const [place, text] of Object.entries(places)) {
			for (const form of forbidden) if (text.includes(form)) found.push(`${place}: one form of a secret, ${form.length} characters`);
		}
		expect([...new Set(found)]).toEqual([]);
	});
});
