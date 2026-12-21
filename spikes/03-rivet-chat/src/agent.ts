import { LiveDoc, createRegistry } from "@earendil-works/pi-durable";
import { pi } from "@rivet-dev/pi";
import { setup } from "rivetkit";
import { MODEL, type ScriptedModel } from "./scripted-model.js";

/** The one actor: Pi owns its SQLite schema; the app supplies only the model. */
export function makeAgent(model: ScriptedModel) {
	return pi({
		model: MODEL,
		providers: { mock: model.provider },
		apiKeys: { mock: "mock" },
		registry: createRegistry(),
		// The live document is how the app reads the in-flight partial, including
		// after a restart. Exposing it makes `harness.snapshot("pi.live")` work.
		documents: [LiveDoc],
		options: { sleepTimeout: 5_000 },
		actions: {
			discard: (c) => {
				c.destroy();
			},
		},
	});
}

export function makeRegistry(model: ScriptedModel) {
	return setup({ use: { agent: makeAgent(model) } });
}
