export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { runMigrations } = await import("./instrumentation-node");
    await runMigrations();
    const { rescoreAll } = await import("./lib/lead-score");
    await rescoreAll().catch((e) => console.error("Lead scoring failed", e));
    const { startGoogleSyncTimer } = await import("./lib/google-sync");
    startGoogleSyncTimer();
    const { startAutomationTimer } = await import("./lib/automations");
    startAutomationTimer();
    const { startSiteMonitorTimer } = await import("./lib/site-monitor");
    startSiteMonitorTimer();
    const { startSequenceTimer } = await import("./lib/sequences");
    startSequenceTimer();
    const { startAgentFeedTimer } = await import("./lib/agent-feed");
    startAgentFeedTimer();
    const { resumeBuilds } = await import("./lib/builds");
    await resumeBuilds().catch((e) => console.error("Could not resume builds", e));
    const { resumeRecordings } = await import("./lib/recording-jobs");
    await resumeRecordings().catch((e) => console.error("Could not resume recordings", e));
  }
}
