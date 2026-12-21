import type { PiEvents } from "@rivet-dev/pi";
import type { InferSchemaMap } from "rivetkit";
import type { AgentHandle } from "../src/adapter.js";

/**
 * Canary for the remaining SDK gap. At rivetkit 3.1.4 both the exported
 * `InferSchema` output and the `pi.view` callback parameter are `unknown`, not
 * `PiViewFrame`, so the adapter must decode frames. If this file stops
 * compiling, the SDK fixed the inference and the gate can be revisited.
 */

type IsAny<T> = 0 extends 1 & T ? true : false;
type IsUnknown<T> = IsAny<T> extends true ? false : unknown extends T ? (T extends unknown ? true : false) : false;

const helper: IsUnknown<InferSchemaMap<PiEvents>["pi.view"]> = true;
declare const conn: ReturnType<AgentHandle["connect"]>;
conn.on("pi.view", (frame) => {
	const callback: IsUnknown<typeof frame> = true;
	void callback;
});
void helper;
