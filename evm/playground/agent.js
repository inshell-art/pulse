import { mountReading } from "./assets/agent-art-sdk/0.1.5-alpha.2/reading-ui.mjs";

const publicIndex = "https://pulse.inshell.art/docs/agent-index.json";
const previewIndex = new URL("/docs/agent-index.json", window.location.origin).href;

async function readPulsePrompt() {
  const response = await fetch("/docs/agent-prompt.txt");
  if (!response.ok) throw new Error("Pulse prompt unavailable");
  const source = await response.text();
  if (!source.includes(publicIndex)) throw new Error("Pulse prompt is missing its index");
  return source.trimEnd().replaceAll(publicIndex, previewIndex);
}

function mountAsk(host, prompt) {
  const question = host.querySelector("[data-ask-question]")?.textContent.trim();
  const control = document.createElement("div");
  mountReading(control, {
    label: question ? "Ask your Agent for pricing options" : "Ask your Agent about Pulse",
    work: {
      id: question ? "pulse:auction-calibration" : "pulse:knowledge-index",
      version: "2",
      title: question ? "Calibrate a Pulse Core V2 auction" : "Ask about Pulse",
      purpose: question ? "Compare auction settings with the auction owner." : "Answer questions using Pulse’s public documents.",
      capabilities: ["handoff"],
      conditions: {},
      context: [
        // The SDK identifies the published source via HTTPS. The visitor's draft
        // points to the current site, including its local index when previewing.
        { id: "published-index", kind: "reference", url: publicIndex, mode: "live" },
        { id: "prompt", kind: "text", text: question ? `${question}\n\n${prompt}` : prompt, mode: "snapshot" }
      ]
    }
  });
  host.replaceChildren(control);
}

const pulsePrompt = readPulsePrompt();
for (const host of document.querySelectorAll("[data-pulse-ask]")) {
  pulsePrompt.then(prompt => mountAsk(host, prompt)).catch(() => {
    // Keep the links and manual prompt already rendered by the page.
    const feedback = document.createElement("small");
    feedback.textContent = "Agent controls are unavailable. Use the prompt link or text here.";
    host.append(feedback);
  });
}
