// Background worker: delivers SMS/email, sends reminders, processes footage, housekeeping.
// Run alongside the web server:  npm run worker
import { runDueJobs } from "../src/jobs/queue";
import { housekeeping, jobHandlers } from "../src/jobs/handlers";

let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

async function main() {
  console.log("[worker] started");
  let lastHousekeeping = 0;
  while (!stopping) {
    try {
      const results = await runDueJobs(jobHandlers, 25);
      for (const r of results) console.log(`[worker] ${r.type} ${r.id} ${r.ok ? "ok" : `failed: ${r.error}`}`);
      if (Date.now() - lastHousekeeping > 60_000) {
        const h = await housekeeping();
        if (h.holds || h.footage || h.completed) console.log("[worker] housekeeping", h);
        lastHousekeeping = Date.now();
      }
    } catch (e) {
      console.error("[worker] loop error", e);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log("[worker] stopped");
  process.exit(0);
}

main();
