#!/usr/bin/env node

import { runPipeline } from "../lib/pipeline.mjs";

const [, , domain, ...flags] = process.argv;
const send = flags.includes("--send");
const approveSend = flags.includes("--approve-send");
const mode = flags.includes("--real") ? "real" : "mock";
const useApollo = flags.includes("--apollo");
const recipientOverrideFlag = flags.find((flag) => flag.startsWith("--recipient="));
const recipientOverride =
  recipientOverrideFlag?.replace("--recipient=", "") || process.env.TEST_RECIPIENT_EMAIL || "";

if (!domain) {
  console.error("Usage: npm run pipeline -- <company.domain> [--real] [--apollo] [--send --approve-send] [--recipient=test@example.com]");
  process.exit(1);
}

try {
  const result = await runPipeline({
    domain,
    mode,
    send,
    approveSend,
    recipientOverride,
    useApollo,
    delay: 0,
  });

  console.log(`\nAutomated Outreach Pipeline`);
  console.log(`Run: ${result.runId}`);
  console.log(`Seed: ${result.seedDomain}`);
  console.log(`Mode: ${result.mode}`);
  if (result.senderEmail) {
    console.log(`Sender: ${result.senderEmail}`);
  }
  console.log("");

  for (const event of result.timeline) {
    console.log(`[${event.status.toUpperCase()}] ${event.stage}: ${event.detail}`);
  }

  console.log("");
  console.log("Summary");
  console.table(result.summary);

  console.log("Ready drafts");
  for (const draft of result.drafts.slice(0, 5)) {
    console.log(`- ${draft.to} | ${draft.subject}`);
  }

  if (result.safetyCheckpoint) {
    console.log("\nSafety checkpoint: emails were drafted but not sent.");
    console.log("To send in real mode, use both --send and --approve-send.");
  } else if (result.sendResults?.length) {
    console.log("\nBrevo send results");
    for (const sendResult of result.sendResults) {
      console.log(`- ${sendResult.to} | ${sendResult.messageId}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Pipeline failed");
  process.exit(1);
}
