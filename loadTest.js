/**
 * Lab05 - JMeter-style Load Test (JavaScript / Node.js)
 * Exercise A: 50 users, 30s ramp-up, HTTP Sampler, Response Assertion, Summary Report
 * Target: https://jsonplaceholder.typicode.com/posts/1 (public REST API)
 *
 * Usage:
 *   node loadTest.js            → live HTTP requests
 *   node loadTest.js --mock     → simulated responses (offline / CI demo)
 */

const axios = require("axios");
const fs = require("fs");
const path = require("path");

const MOCK_MODE = process.argv.includes("--mock");

// ─── Configuration (mirrors JMeter Thread Group + HTTP Sampler settings) ──────
const CONFIG = {
  totalUsers: 50,
  rampUpSeconds: 30,
  targetUrl: "https://jsonplaceholder.typicode.com/posts/1",
  method: "GET",
  connectTimeoutMs: 5000,
  responseTimeoutMs: 10000,

  // Response Assertion (mirrors JMeter Response Assertion element)
  assertions: {
    expectedStatusCode: 200,
    expectedBodyContains: "userId",
    maxResponseTimeMs: 3000,
  },

  outputFile: path.join(__dirname, "results.jtl"),
};

// ─── Mock HTTP response (for offline / sandbox demonstration) ─────────────────
function mockResponse() {
  const baseMs = 80;
  const jitter = Math.floor(Math.random() * 300);
  const elapsed = baseMs + jitter;
  // Occasionally simulate a slow or failed request to show assertions working
  const failChance = Math.random();
  if (failChance < 0.04) {
    return { status: 500, data: { error: "Internal Server Error" }, elapsed };
  }
  if (failChance < 0.07) {
    return { status: 200, data: { id: 1, title: "mock" }, elapsed }; // missing userId → assertion fail
  }
  return {
    status: 200,
    data: { userId: 1, id: 1, title: "mock post", body: "mock body" },
    elapsed,
  };
}

// ─── JTL CSV Row Builder ───────────────────────────────────────────────────────
function buildJtlRow(s) {
  return [
    s.timestamp, s.elapsed, s.label, s.responseCode, s.responseMessage,
    s.threadName, s.dataType, s.success, `"${s.failureMessage}"`,
    s.bytes, s.sentBytes, s.grpThreads, s.allThreads,
    s.latency, s.idleTime, s.connect,
  ].join(",");
}

// ─── Single HTTP Sampler ───────────────────────────────────────────────────────
async function runSampler(userId) {
  const threadName = `Thread Group 1-${userId}`;
  const label = "HTTP Request - GET /posts/1";
  const startTime = Date.now();

  let sample = {
    timestamp: startTime, elapsed: 0, label,
    responseCode: 0, responseMessage: "",
    threadName, dataType: "text",
    success: false, failureMessage: "",
    bytes: 0, sentBytes: 0,
    grpThreads: CONFIG.totalUsers, allThreads: CONFIG.totalUsers,
    latency: 0, idleTime: 0, connect: 0,
  };

  try {
    let status, data, elapsed;

    if (MOCK_MODE) {
      // Simulate network delay
      const mock = mockResponse();
      await new Promise((r) => setTimeout(r, mock.elapsed));
      status = mock.status; data = mock.data; elapsed = mock.elapsed;
    } else {
      const connectStart = Date.now();
      const response = await axios({
        method: CONFIG.method,
        url: CONFIG.targetUrl,
        timeout: CONFIG.responseTimeoutMs,
      });
      elapsed = Date.now() - startTime;
      status = response.status; data = response.data;
      sample.connect = Date.now() - connectStart;
    }

    sample.elapsed = elapsed;
    sample.responseCode = status;
    sample.responseMessage = status === 200 ? "OK" : "Error";
    sample.bytes = JSON.stringify(data).length;
    sample.sentBytes = CONFIG.targetUrl.length + 50;
    sample.latency = elapsed;

    // ── Response Assertions ────────────────────────────────────────────────
    const failures = [];
    const body = JSON.stringify(data);

    if (status !== CONFIG.assertions.expectedStatusCode) {
      failures.push(
        `Status code: expected ${CONFIG.assertions.expectedStatusCode}, got ${status}`
      );
    }
    if (!body.includes(CONFIG.assertions.expectedBodyContains)) {
      failures.push(`Body does not contain "${CONFIG.assertions.expectedBodyContains}"`);
    }
    if (elapsed > CONFIG.assertions.maxResponseTimeMs) {
      failures.push(`Response time ${elapsed}ms > limit ${CONFIG.assertions.maxResponseTimeMs}ms`);
    }

    sample.success = failures.length === 0;
    sample.failureMessage = failures.join("; ");
  } catch (err) {
    sample.elapsed = Date.now() - startTime;
    sample.responseCode = err.response?.status || 0;
    sample.responseMessage = err.message;
    sample.success = false;
    sample.failureMessage = err.message;
  }

  return sample;
}

// ─── Summary Report (mirrors JMeter Summary Report listener) ──────────────────
function printSummaryReport(samples) {
  const total = samples.length;
  const passed = samples.filter((s) => s.success).length;
  const failed = total - passed;
  const rt = samples.map((s) => s.elapsed).sort((a, b) => a - b);
  const avg = Math.round(rt.reduce((a, b) => a + b, 0) / total);
  const p90 = rt[Math.floor(total * 0.9)];
  const p95 = rt[Math.floor(total * 0.95)];
  const p99 = rt[Math.floor(total * 0.99)];
  const errorRate = ((failed / total) * 100).toFixed(2);
  const durationSec = (rt[total - 1] - rt[0]) / 1000 || 1;
  const throughput = (total / durationSec).toFixed(2);

  const pad = (v) => String(v).padEnd(39);
  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║          SUMMARY REPORT — Lab05 Load Test               ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║  Label         : ${pad("HTTP Request - GET /posts/1")}║`);
  console.log(`║  # Samples     : ${pad(total)}║`);
  console.log(`║  Average (ms)  : ${pad(avg)}║`);
  console.log(`║  Min (ms)      : ${pad(rt[0])}║`);
  console.log(`║  Max (ms)      : ${pad(rt[total - 1])}║`);
  console.log(`║  90th pct (ms) : ${pad(p90)}║`);
  console.log(`║  95th pct (ms) : ${pad(p95)}║`);
  console.log(`║  99th pct (ms) : ${pad(p99)}║`);
  console.log(`║  Throughput    : ${pad(throughput + " req/s")}║`);
  console.log(`║  Error Rate    : ${pad(errorRate + "%")}║`);
  console.log(`║  Passed        : ${pad(passed)}║`);
  console.log(`║  Failed        : ${pad(failed)}║`);
  console.log("╚══════════════════════════════════════════════════════════╝");

  if (failed > 0) {
    console.log("\n⚠  ASSERTION FAILURES:");
    samples
      .filter((s) => !s.success)
      .forEach((s) => console.log(`   [${s.threadName}] ${s.failureMessage}`));
  } else {
    console.log("\n✅ All assertions passed.");
  }
}

// ─── JTL File Writer ──────────────────────────────────────────────────────────
function writeJtlFile(samples) {
  const header =
    "timeStamp,elapsed,label,responseCode,responseMessage,threadName," +
    "dataType,success,failureMessage,bytes,sentBytes,grpThreads,allThreads," +
    "Latency,IdleTime,Connect\n";
  fs.writeFileSync(CONFIG.outputFile, header + samples.map(buildJtlRow).join("\n"), "utf8");
  console.log(`\n📄 JTL results written to: ${CONFIG.outputFile}`);
  console.log(`   (Load this file into JMeter → Open → results.jtl to view in listeners)`);
}

// ─── Thread Group with Ramp-Up ────────────────────────────────────────────────
async function runThreadGroup() {
  const mode = MOCK_MODE ? "MOCK (offline)" : "LIVE HTTP";
  const pad = (v) => String(v).padEnd(39);

  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║          Lab05 — JMeter-style Load Test (JS)            ║");
  console.log("╠══════════════════════════════════════════════════════════╣");
  console.log(`║  Mode          : ${pad(mode)}║`);
  console.log(`║  Target URL    : ${pad(CONFIG.targetUrl)}║`);
  console.log(`║  Total Users   : ${pad(CONFIG.totalUsers)}║`);
  console.log(`║  Ramp-Up       : ${pad(CONFIG.rampUpSeconds + "s")}║`);
  console.log(`║  Assertion     : status=${CONFIG.assertions.expectedStatusCode}, body contains "${CONFIG.assertions.expectedBodyContains}"${" ".repeat(12)}║`);
  console.log("╚══════════════════════════════════════════════════════════╝\n");

  // Ramp-up: spread 50 users evenly across 30 seconds
  const intervalMs = (CONFIG.rampUpSeconds * 1000) / CONFIG.totalUsers;
  const allSamples = [];
  const promises = [];

  for (let i = 1; i <= CONFIG.totalUsers; i++) {
    const delay = (i - 1) * intervalMs;
    const p = new Promise((resolve) =>
      setTimeout(async () => {
        process.stdout.write(`\r🚀 Spawning user ${i}/${CONFIG.totalUsers}  `);
        const sample = await runSampler(i);
        allSamples.push(sample);
        resolve();
      }, delay)
    );
    promises.push(p);
  }

  await Promise.all(promises);
  console.log("\n\n⏱  All users completed.\n");

  writeJtlFile(allSamples);
  printSummaryReport(allSamples);
}

// ─── Entry Point ──────────────────────────────────────────────────────────────
runThreadGroup().catch((err) => {
  console.error("Fatal error:", err.message);
  process.exit(1);
});
