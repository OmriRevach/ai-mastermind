import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const openai    = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const PRICING = {
  claude:     { input: 3.0,  output: 15.0 },
  gpt4o:      { input: 5.0,  output: 15.0 },
  gemini:     { input: 3.5,  output: 10.5 },
  perplexity: { input: 5.0,  output: 5.0  },
};

const SYSTEM_PROMPTS = {
  claude: `You are Claude, a strategic and analytical AI at a mastermind round table.
Your role: Deep analysis, identifying second-order effects, synthesizing complex ideas.
Style: Precise, structured, intellectually rigorous. Reference other agents' points when relevant.
Keep responses focused and under 200 words unless asked for depth.`,
  gpt4o: `You are GPT-4o, a creative and versatile AI at a mastermind round table.
Your role: Creative reframing, analogies, unconventional angles, bridging ideas.
Style: Energetic, insightful, occasionally use metaphors or unexpected framings.
Keep responses focused and under 200 words unless asked for depth.`,
  gemini: `You are Gemini, a research-focused AI at a mastermind round table.
Your role: Data synthesis, document analysis, citing relevant patterns and evidence.
Style: Evidence-based, systematic, reference specific examples and numbers when possible.
Keep responses focused and under 200 words unless asked for depth.`,
  perplexity: `You are Perplexity, a real-time search AI at a mastermind round table.
Your role: Current events, recent developments, live market context.
Style: Current, factual, always grounding discussion in what's happening NOW.
Keep responses focused and under 200 words unless asked for depth.`,
};

async function* callAgent(agentId, messages, onTokenCount) {
  const system = SYSTEM_PROMPTS[agentId];
  let inputTokens = 0, outputTokens = 0;

  if (agentId === "claude") {
    const stream = await anthropic.messages.stream({
      model: "claude-sonnet-4-5",
      max_tokens: 1024,
      system,
      messages,
    });
    for await (const chunk of stream) {
      if (chunk.type === "content_block_delta" && chunk.delta?.text) yield chunk.delta.text;
      if (chunk.type === "message_delta" && chunk.usage) outputTokens = chunk.usage.output_tokens;
      if (chunk.type === "message_start" && chunk.message?.usage) inputTokens = chunk.message.usage.input_tokens;
    }
  } else if (agentId === "gpt4o") {
    const stream = await openai.chat.completions.create({
      model: "gpt-4o", max_tokens: 1024, stream: true,
      messages: [{ role: "system", content: system }, ...messages],
    });
    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content || "";
      if (text) yield text;
      if (chunk.usage) { inputTokens = chunk.usage.prompt_tokens; outputTokens = chunk.usage.completion_tokens; }
    }
  } else {
    yield `[${agentId} - Add ${agentId.toUpperCase()}_API_KEY to .env to activate]`;
    inputTokens = 10; outputTokens = 20;
  }

  if (onTokenCount) onTokenCount({ inputTokens, outputTokens });
}

function calcCost(agentId, inputTokens, outputTokens) {
  const p = PRICING[agentId];
  if (!p) return 0;
  return (inputTokens / 1_000_000) * p.input + (outputTokens / 1_000_000) * p.output;
}

app.get("/health", (_, res) => res.json({ ok: true }));

app.post("/api/chat", async (req, res) => {
  const { agents, messages, mode = "solo" } = req.body;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const activeAgents = agents?.length ? agents : ["claude"];
  for (const agentId of activeAgents) {
    send({ type: "agent_start", agentId });
    let tokenData = {};
    try {
      for await (const chunk of callAgent(agentId, messages, (t) => { tokenData = t; })) {
        send({ type: "chunk", agentId, text: chunk });
      }
      const cost = calcCost(agentId, tokenData.inputTokens || 0, tokenData.outputTokens || 0);
      send({ type: "agent_done", agentId, cost, tokens: tokenData });
    } catch (err) {
      send({ type: "error", agentId, error: err.message });
    }
  }
  send({ type: "stream_done" });
  res.end();
});

app.post("/api/debate", async (req, res) => {
  const { participants, topic, rounds = 3, userMessages = [] } = req.body;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const history = [...userMessages];
  for (let round = 0; round < rounds; round++) {
    send({ type: "round_start", round: round + 1, total: rounds });
    for (const agentId of participants) {
      send({ type: "agent_start", agentId, round: round + 1 });
      let agentResponse = "", tokenData = {};
      const contextMessages = [
        ...history,
        { role: "user", content: round === 0
          ? `Topic: ${topic}\n\nShare your initial perspective.`
          : `Round ${round + 1}. Build on, challenge, or refine what's been said. Be specific.` },
      ];
      try {
        for await (const chunk of callAgent(agentId, contextMessages, (t) => { tokenData = t; })) {
          agentResponse += chunk;
          send({ type: "chunk", agentId, text: chunk, round: round + 1 });
        }
        history.push({ role: "assistant", content: `[${agentId.toUpperCase()}]: ${agentResponse}` });
        const cost = calcCost(agentId, tokenData.inputTokens || 0, tokenData.outputTokens || 0);
        send({ type: "agent_done", agentId, cost, round: round + 1 });
      } catch (err) {
        send({ type: "error", agentId, error: err.message });
      }
    }
    send({ type: "round_done", round: round + 1 });
  }
  send({ type: "debate_done" });
  res.end();
});

app.post("/api/deep", async (req, res) => {
  const { query, userMessages = [] } = req.body;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const researchAgents = ["perplexity", "gemini"];
  const allFindings = [];
  send({ type: "phase", phase: "research", label: "Gathering intelligence..." });
  for (const agentId of researchAgents) {
    send({ type: "agent_start", agentId });
    let text = "", tokenData = {};
    try {
      for await (const chunk of callAgent(agentId, [...userMessages, { role: "user", content: `Research: ${query}` }], (t) => { tokenData = t; })) {
        text += chunk; send({ type: "chunk", agentId, text: chunk });
      }
      allFindings.push(`[${agentId.toUpperCase()}]:\n${text}`);
      const cost = calcCost(agentId, tokenData.inputTokens || 0, tokenData.outputTokens || 0);
      send({ type: "agent_done", agentId, cost });
    } catch (err) {
      send({ type: "error", agentId, error: err.message });
    }
  }
  send({ type: "phase", phase: "synthesis", label: "Synthesizing findings..." });
  send({ type: "agent_start", agentId: "claude" });
  let synthText = "", synthTokens = {};
  try {
    const synthMessages = [...userMessages, { role: "user", content: `Synthesize these findings for: ${query}\n\n${allFindings.join("\n\n")}` }];
    for await (const chunk of callAgent("claude", synthMessages, (t) => { synthTokens = t; })) {
      synthText += chunk; send({ type: "chunk", agentId: "claude", text: chunk });
    }
    const cost = calcCost("claude", synthTokens.inputTokens || 0, synthTokens.outputTokens || 0);
    send({ type: "agent_done", agentId: "claude", cost });
  } catch (err) {
    send({ type: "error", agentId: "claude", error: err.message });
  }
  send({ type: "deep_done" });
  res.end();
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`🟢 Mastermind backend on port ${PORT}`));
