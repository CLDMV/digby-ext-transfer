/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/lib/codec.mjs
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
 * @fileoverview The one seam between this extension and the DNS wire codec (`@cldmv/digby-ext-wire`). The root leaf's
 * `activate()` reads `self.wire` and hands it to {@link setWire}; every use reads the captured surface at call time.
 * Only the leaves used here are listed, and {@link nameOf} is the one place that reads a name.
 */

/** Every leaf used, as a dotted path. A surface without one of them is refused by name. */
const REQUIRED = ["domain.canonical", "domain.key", "errors.is"];

/** The captured `self.wire`. */
let surface = null;

/**
 * Capture the wire surface. A surface that lacks a leaf is refused before it replaces the captured one.
 * @param {object} wire - `self.wire`
 * @throws {TypeError} naming every missing leaf
 */
export function setWire(wire) {
	const missing = REQUIRED.filter((path) => typeof path.split(".").reduce((node, part) => node?.[part], wire) !== "function");
	if (missing.length > 0) throw new TypeError(`digby-ext-transfer: the wire surface lacks ${missing.join(", ")}`);
	surface = wire;
}

function wire() {
	if (surface === null) throw new Error("digby-ext-transfer: the wire surface has not been captured; activate() has not run");
	return surface;
}

/**
 * A domain name as it is kept and as it is looked up. A name without the final dot is taken as absolute. The root is
 * not a name for anything here.
 * @param {unknown} text
 * @returns {{ name: string, key: string }|null} the canonical name and its folded key, or null when `text` is no name
 */
export function nameOf(text) {
	if (typeof text !== "string" || text === "") return null;
	let name;
	try {
		name = wire().domain.canonical(text, ".");
	} catch (err) {
		// only the codec's own "no" means "not a name"; anything else is a fault and goes on up
		if (!wire().errors.is(err)) throw err;
		return null;
	}
	return name === "." ? null : { name, key: wire().domain.key(name) };
}
