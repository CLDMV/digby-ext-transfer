/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: tests/helpers/real-wire.mjs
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
 * @fileoverview The REAL wire codec for rows that run without a host: the wire extension's api tree, composed eagerly
 * through slothlet as the ext-host composes it. It only composes; a suite hands `wire` to the seam itself.
 */

import { createRequire } from "node:module";
import path from "node:path";

const req = createRequire(import.meta.url);
const wireRoot = path.dirname(req.resolve("@cldmv/digby-ext-wire/package.json"));
const slothlet = (await import(createRequire(req.resolve("@cldmv/rummage/package.json")).resolve("@cldmv/slothlet"))).default;
const api = await slothlet({ base: path.join(wireRoot, "src", "api"), mode: "eager" });

// Realness guard: the real codec answers wire octets for an address, a stand-in does not.
const probe = api.wire.rdata.encode(api.wire.constants.type().A, { address: "10.0.10.1" });
if (!(probe instanceof Uint8Array) || probe.length !== 4 || probe[0] !== 10 || probe[3] !== 1) {
	throw new Error("real-wire: this is not the wire codec");
}

export const wire = api.wire;
