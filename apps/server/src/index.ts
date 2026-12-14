// Cloudflare Worker のエントリーポイント
import type { ScheduledController } from "@cloudflare/workers-types/index.ts";
import { runScheduledAnnouncement } from "./announcement.ts";
import app from "./app.ts";
import type { Env, ExecutionContext } from "./env.ts";
import { logError } from "./lib/log.ts";

export default {
  fetch: app.fetch,

  /** Cron Trigger（毎分）: 施錠アナウンス */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runScheduledAnnouncement(env, new Date(controller.scheduledTime)).catch((error) =>
        logError("施錠アナウンスの処理に失敗しました", error),
      ),
    );
  },
};
