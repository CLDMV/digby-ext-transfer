/**
 *
 *	@Project: @cldmv/digby-ext-transfer
 *	@Filename: src/api/transfer/transfer.mjs
 *	@Date: 2026-10-31T21:59:02-07:00 (1793509142)
 *	@Author: Nate Corcoran <CLDMV>
 *	@Email: <Shinrai@users.noreply.github.com>
 *	-----
 *	@Last modified by: Nate Corcoran <CLDMV> (Shinrai@users.noreply.github.com)
 *	@Last modified time: 2026-12-20T15:09:23-08:00 (1797808163)
 *	-----
 *	@Copyright: Copyright (c) 2013-2026 Catalyzed Motivation Inc. All rights reserved.
 *
 */

/*
 * @cldmv/digby-ext-transfer — the NODE half's root leaf. The ext-host mounts this package's
 * src/api tree at ext.<app>.transfer (filename-matches-folder flatten:
 * this file's exports land on the mount root). Sibling leaves reach each other
 * through slothlet's `self` — never by raw import (a raw import is a SECOND
 * module instance outside composition).
 *
 * Storage: this scaffold wires the storage tiers. If you don't need
 * persistence, delete sql/ and the setupSettings call below — the
 * extension still works without them.
 */

import { setupSettings } from "@cldmv/rummage/storage";
import { self } from "@cldmv/rummage/runtime";
import { setWire } from "../../lib/codec.mjs";
import { createKeys } from "../../lib/keys.mjs";
import { settings as _settingsSchema } from "../../../sql/settings.mjs";
// Uncomment when you have tables to query:
// import { eq } from "@cldmv/rummage/storage";
// import { someTable } from "../../../sql/schema.mjs";

export const name = "transfer";

export function activate(context) {
	// The wire codec, captured into the one seam (src/lib/codec.mjs). Refused here when a leaf is missing.
	setWire(self.wire);

	// Wire this extension's settings declaration to its storage scope so the
	// sibling leaves at src/api/transfer/settings/*.mjs can resolve what they
	// validate against + which scope to read/write. Must run before any
	// cross-extension call into our settings leaves.
	setupSettings({ settings: _settingsSchema, scope: context.storage, extId: context.extId });

	// Reading own settings (fast — the storage tier directly, no access check for self):
	// const theme = await context.storage.settings.get("theme");
	// Reading own custom tables:
	// const rows = await context.storage.db.select().from(someTable).all();

	// The key commands (src/lib/keys.mjs). No leaf is published: no other extension may ask for keys.
	const keys = createKeys({
		records: {
			find: (type, where) => self.host.records.find(type, where),
			query: (type, filter) => self.host.records.query(type, filter),
			apply: (mutation) => self.host.records.apply(mutation)
		},
		secrets: context.secrets
	});
	// `credential: true`: the host admits only an administrator who may write, keeps the call out of the action journal
	// and lets the answer carry a secret. The other three ask for an administrator themselves.
	const asAdmin = (id, run) =>
		context.commands.register(id, async (input) => {
			await self.host.admin.require(id);
			return run(input);
		});
	asAdmin("transfer.key.make", keys.make);
	asAdmin("transfer.key.list", keys.list);
	asAdmin("transfer.key.remove", keys.remove);
	context.commands.register("transfer.key.enter", keys.enter, { credential: true });
	context.commands.register("transfer.key.reveal", keys.reveal, { credential: true });
}

export function deactivate() {
	// Tear down anything not auto-disposed.
}
