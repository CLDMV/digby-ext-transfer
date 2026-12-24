/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: tests/activate.test.vitest.mjs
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
 * @fileoverview `activate` refuses a codec that lacks a leaf this extension uses, naming it. In a file of its own,
 * because it replaces the framework's `self` with one that holds such a codec.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("@cldmv/rummage/runtime", () => {
	const leaf = () => null;
	return { self: { wire: { domain: { canonical: leaf }, errors: { is: leaf } } } };
});

describe("activate", () => {
	it("refuses a codec that lacks a leaf, naming it", async () => {
		const { activate } = await import("../src/api/transfer/transfer.mjs");
		const context = { extId: "@cldmv/digby-ext-transfer", storage: {}, secrets: {}, commands: { register: () => {} } };
		expect(() => activate(context)).toThrow(/domain\.key/);
	});
});
