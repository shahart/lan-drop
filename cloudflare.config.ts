import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	worker: {
		name: "lan-drop",
		compatibilityDate: "2026-12-26",
		entrypoint: "cloudflare/worker.js",
		observability: {
			logs: {
				enabled: false,
				invocationLogs: false,
				persist: false,
			},
		},
		assets: {
			runWorkerFirst: true,
		},
		env: {
			GA_MEASUREMENT_ID: bindings.text("G-7Z00GKTTQT"),
			ROOMS: bindings.durableObject({
				/**
				 * cf migrate: `ROOMS` binds to `InviteRoom`, which this Worker exports. Use `exports.InviteRoom` from `cloudflare:workers` (or `ctx.exports.InviteRoom`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `ROOMS` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "lan-drop",
				exportName: "InviteRoom",
			}),
			LIMITS: bindings.durableObject({
				/**
				 * cf migrate: `LIMITS` binds to `InviteRateLimiter`, which this Worker exports. Use `exports.InviteRateLimiter` from `cloudflare:workers` (or `ctx.exports.InviteRateLimiter`) instead: it's typed, and in a Preview it stays inside the Preview. Then remove `LIMITS` from `worker.env`.
				 * @see https://developers.cloudflare.com/workers/runtime-apis/context/#exports
				 */
				worker: "lan-drop",
				exportName: "InviteRateLimiter",
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			InviteRoom: exports.durableObject({
				storage: "sqlite",
			}),
			InviteRateLimiter: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
