import { useState, useRef, useEffect, useCallback } from "react";

// ── Config ───────────────────────────────────────────────────────────────────
const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

// ── Pricing display ($ per 1M tokens) ────────────────────────────────────────
const PRICING = {
  claude:     { input: 3.0,  output: 15.0, label: "Claude 3.5 Sonnet" },
  gpt4o:      { input: 5.0,  output: 15.0, label: "GPT-4o"            },
  gemini:     { input: 3.5,  output: 10.5, label: "Gemini 1.5 Pro"    },
  perplexity: { input: 5.0,  output: 5.0,  label: "Perplexity"        },
};

const AGENTS = [
  { id: "claude",     name: "Claude",     role: "Deep Analysis",       avatar: "C",  color: "#D97706", bg: "rgba(217,119,6,0.12)",   border: "rgba(217,119,6,0.4)"   },
  { id: "gpt4o",      name: "GPT-4o",     role: "Creative Generalist", avatar: "G",  color: "#10B981", bg: "rgba(16,185,129,0.12)",  border: "rgba(16,185,129,0.4)"  },
  { id: "gemini",     name: "Gemini",     role: "Research & Docs",     avatar: "Ge", color: "#6366F1", bg: "rgba(99,102,241,0.12)",  border: "rgba(99,102,241,0.4)"  },
  { id: "perplexity", name: "Perplexity", role: "Live Search",         avatar: "P",  color: "#EC4899", bg: "rgba(236,72,153,0.12)",  border: "rgba(236,72,153,0.4)"  },
];

const MODES = [
  { id: "solo",   icon: "◎", label: "Solo",   desc: "One AI responds"          },
  { id: "panel",  icon: "⊞", label: "Panel",  desc: "All respond in parallel"  },
  { id: "debate", icon: "⇄", label: "Debate", desc: "AIs iterate on each other"},
  { id: "deep",   icon: "⬢", label: "Deep",   desc: "Research synthesis mode"  },
];

const QUICK_PROMPTS = [
  "Analyze pros & cons",
  "Find the flaws",
  "Devil's advocate",
  "Summarize consensus",
  "What am I missing?",
  "Generate action items",
];

// ── SSE streaming helper ──────────────────────────────────────────────────────
async function streamSSE(url, body, onEvent) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (line.startsWith("data: ")) {
        try {
          const event = JSON.parse(line.slice(6));
          onEvent(event);
        } catch {}
      }
    }
  }
}

// ── Typing dots ───────────────────────────────────────────────────────────────
function TypingIndicator({ color }) {
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center", height: 20 }}>
      {[0,1,2].map(i => (
        <div key={i} style={{
          width: 6, height: 6, borderRadius: "50%",
          background: color,
          animation: `bounce 1.2s ease-in-out ${i*0.2}s infinite`,
        }} />
      ))}
    </div>
  );
}

// ── Single message bubble ─────────────────────────────────────────────────────
function Message({ msg, onRoute }) {
  const agent = msg.agentId ? AGENTS.find(a => a.id === msg.agentId) : null;

  if (msg.type === "user") {
    return (
      <div style={{ display:"flex", justifyContent:"flex-end", marginBottom:16 }}>
        <div style={{
          maxWidth:"60%", background:"rgba(255,255,255,0.08)",
          border:"1px solid rgba(255,255,255,0.15)",
          borderRadius:"16px 16px 4px 16px", padding:"12px 16px",
          fontSize:14, lineHeight:1.6, color:"#F1F5F9",
        }}>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:6, fontFamily:"monospace" }}>
            YOU · {msg.time}
          </div>
          {msg.content}
        </div>
      </div>
    );
  }

  if (msg.type === "system") {
    return (
      <div style={{
        textAlign:"center", margin:"12px 0",
        fontSize:11, color:"rgba(255,255,255,0.3)",
        fontFamily:"monospace", letterSpacing:1,
      }}>── {msg.content} ──</div>
    );
  }

  if (!agent) return null;

  return (
    <div style={{ display:"flex", gap:12, marginBottom:16, animation:"fadeSlideIn 0.4s ease" }}>
      <div style={{
        width:36, height:36, borderRadius:"50%",
        background:agent.bg, border:`2px solid ${agent.border}`,
        display:"flex", alignItems:"center", justifyContent:"center",
        fontSize:11, fontWeight:700, color:agent.color,
        flexShrink:0, fontFamily:"monospace", marginTop:2,
      }}>{agent.avatar}</div>

      <div style={{ flex:1 }}>
        <div style={{
          background:agent.bg, border:`1px solid ${agent.border}`,
          borderRadius:"4px 16px 16px 16px", padding:"12px 16px",
          fontSize:14, lineHeight:1.7, color:"#E2E8F0",
        }}>
          <div style={{ display:"flex", justifyContent:"space-between", marginBottom:8 }}>
            <span style={{ fontSize:12, fontWeight:700, color:agent.color, fontFamily:"monospace" }}>
              {agent.name}
              {msg.round && <span style={{ opacity:0.5, marginLeft:6 }}>R{msg.round}</span>}
            </span>
            <span style={{ fontSize:10, color:"rgba(255,255,255,0.3)", fontFamily:"monospace" }}>
              {msg.time}{msg.cost ? ` · $${msg.cost.toFixed(5)}` : ""}
            </span>
          </div>
          {msg.typing ? <TypingIndicator color={agent.color} /> : <div style={{ whiteSpace:"pre-wrap" }}>{msg.content}</div>}
        </div>

        {/* Route to another agent */}
        {!msg.typing && msg.content && (
          <div style={{ display:"flex", gap:6, marginTop:6, paddingLeft:4 }}>
            {AGENTS.filter(a => a.id !== msg.agentId).map(a => (
              <button key={a.id} onClick={() => onRoute(a.id, msg.content)} style={{
                fontSize:10, padding:"2px 8px",
                background:"transparent", border:`1px solid ${a.border}`,
                borderRadius:20, color:a.color, cursor:"pointer",
                fontFamily:"monospace",
              }}>→ {a.name}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Cost sidebar ──────────────────────────────────────────────────────────────
function CostPanel({ costs, totalCost }) {
  return (
    <div style={{
      background:"rgba(0,0,0,0.4)", border:"1px solid rgba(255,255,255,0.08)",
      borderRadius:12, padding:16, fontFamily:"monospace",
    }}>
      <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:12, letterSpacing:1 }}>
        SESSION COST
      </div>
      {AGENTS.map(agent => (
        <div key={agent.id} style={{ display:"flex", justifyContent:"space-between", marginBottom:8 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ width:6, height:6, borderRadius:"50%", background:agent.color }} />
            <span style={{ fontSize:11, color:"rgba(255,255,255,0.6)" }}>{agent.name}</span>
          </div>
          <span style={{ fontSize:11, color:agent.color }}>${(costs[agent.id]||0).toFixed(4)}</span>
        </div>
      ))}
      <div style={{ borderTop:"1px solid rgba(255,255,255,0.1)", marginTop:10, paddingTop:10, display:"flex", justifyContent:"space-between" }}>
        <span style={{ fontSize:12, color:"rgba(255,255,255,0.8)", fontWeight:700 }}>TOTAL</span>
        <span style={{ fontSize:14, color:"#FFF", fontWeight:700 }}>${totalCost.toFixed(4)}</span>
      </div>
    </div>
  );
}

// ── Left sidebar ──────────────────────────────────────────────────────────────
function Sidebar({ mode, setMode, activeAgents, toggleAgent, debateRounds, setDebateRounds, debateParticipants, setDebateParticipants }) {
  return (
    <div style={{
      width:220, background:"rgba(255,255,255,0.02)",
      borderRight:"1px solid rgba(255,255,255,0.06)",
      display:"flex", flexDirection:"column",
      padding:16, gap:20, flexShrink:0, overflowY:"auto",
    }}>
      <div style={{ paddingBottom:12, borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
        <div style={{ fontSize:13, fontWeight:700, fontFamily:"monospace", color:"#F1F5F9", letterSpacing:-0.5 }}>
          AI MASTERMIND
        </div>
        <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)", marginTop:2, fontFamily:"monospace" }}>
          ROUND TABLE v0.1
        </div>
      </div>

      {/* Mode */}
      <div>
        <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:8, fontFamily:"monospace", letterSpacing:1 }}>MODE</div>
        {MODES.map(m => (
          <div key={m.id} onClick={() => setMode(m.id)} style={{
            display:"flex", alignItems:"center", gap:10,
            padding:"8px 10px", borderRadius:8, marginBottom:4,
            background: mode===m.id ? "rgba(99,102,241,0.15)" : "transparent",
            border: `1px solid ${mode===m.id ? "rgba(99,102,241,0.3)" : "transparent"}`,
            cursor:"pointer", transition:"all 0.15s",
          }}>
            <span style={{ fontSize:14, color:mode===m.id?"#818CF8":"rgba(255,255,255,0.3)", fontFamily:"monospace" }}>{m.icon}</span>
            <div>
              <div style={{ fontSize:12, fontWeight:600, color:mode===m.id?"#E2E8F0":"rgba(255,255,255,0.4)" }}>{m.label}</div>
              <div style={{ fontSize:10, color:"rgba(255,255,255,0.25)" }}>{m.desc}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Agents (solo/panel) */}
      {(mode==="solo"||mode==="panel") && (
        <div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:8, fontFamily:"monospace", letterSpacing:1 }}>AGENTS</div>
          {AGENTS.map(agent => {
            const on = activeAgents.includes(agent.id);
            return (
              <div key={agent.id} onClick={()=>toggleAgent(agent.id)} style={{
                display:"flex", alignItems:"center", gap:10,
                padding:"9px 10px", borderRadius:10, marginBottom:6,
                background: on ? agent.bg : "rgba(255,255,255,0.03)",
                border:`1px solid ${on ? agent.border : "rgba(255,255,255,0.06)"}`,
                cursor:"pointer", opacity: on?1:0.5, transition:"all 0.2s",
              }}>
                <div style={{
                  width:26, height:26, borderRadius:"50%",
                  background: on ? agent.bg : "rgba(255,255,255,0.05)",
                  border:`1.5px solid ${on ? agent.color : "rgba(255,255,255,0.15)"}`,
                  display:"flex", alignItems:"center", justifyContent:"center",
                  fontSize:10, fontWeight:700,
                  color: on ? agent.color : "rgba(255,255,255,0.3)",
                  fontFamily:"monospace",
                }}>{agent.avatar}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:12, fontWeight:600, color: on?"#F1F5F9":"rgba(255,255,255,0.4)" }}>{agent.name}</div>
                  <div style={{ fontSize:10, color:"rgba(255,255,255,0.3)" }}>{agent.role}</div>
                </div>
                <div style={{ width:7, height:7, borderRadius:"50%", background: on?agent.color:"rgba(255,255,255,0.15)", boxShadow: on?`0 0 7px ${agent.color}`:"none" }} />
              </div>
            );
          })}
        </div>
      )}

      {/* Debate config */}
      {mode==="debate" && (
        <div style={{ background:"rgba(0,0,0,0.3)", border:"1px solid rgba(99,102,241,0.3)", borderRadius:12, padding:14, fontFamily:"monospace" }}>
          <div style={{ fontSize:11, color:"rgba(99,102,241,0.8)", marginBottom:12, letterSpacing:1 }}>⇄ DEBATE CONFIG</div>
          <div style={{ marginBottom:12 }}>
            <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginBottom:6 }}>ROUNDS</div>
            <div style={{ display:"flex", gap:6 }}>
              {[2,3,4,5].map(n => (
                <button key={n} onClick={()=>setDebateRounds(n)} style={{
                  width:32, height:32, borderRadius:6,
                  background: debateRounds===n ? "rgba(99,102,241,0.3)" : "rgba(255,255,255,0.05)",
                  border:`1px solid ${debateRounds===n ? "rgba(99,102,241,0.6)" : "rgba(255,255,255,0.1)"}`,
                  color: debateRounds===n ? "#818CF8" : "rgba(255,255,255,0.4)",
                  cursor:"pointer", fontSize:12, fontFamily:"monospace",
                }}>{n}</button>
              ))}
            </div>
          </div>
          <div>
            <div style={{ fontSize:10, color:"rgba(255,255,255,0.4)", marginBottom:6 }}>DEBATERS</div>
            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              {AGENTS.map(a => {
                const on = debateParticipants.includes(a.id);
                return (
                  <button key={a.id} onClick={()=>{
                    if (on && debateParticipants.length>2) setDebateParticipants(debateParticipants.filter(x=>x!==a.id));
                    else if (!on) setDebateParticipants([...debateParticipants, a.id]);
                  }} style={{
                    padding:"4px 10px", borderRadius:20,
                    background: on ? a.bg : "rgba(255,255,255,0.04)",
                    border:`1px solid ${on ? a.border : "rgba(255,255,255,0.1)"}`,
                    color: on ? a.color : "rgba(255,255,255,0.3)",
                    cursor:"pointer", fontSize:10, fontFamily:"monospace",
                  }}>{a.name}</button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main app ──────────────────────────────────────────────────────────────────
export default function AIMastermind() {
  const [mode, setMode]           = useState("debate");
  const [activeAgents, setActiveAgents] = useState(["claude","gpt4o"]);
  const [messages, setMessages]   = useState([
    { type:"system", content:"SESSION STARTED · AI MASTERMIND TABLE", time: nowTime() },
  ]);
  const [input, setInput]         = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [costs, setCosts]         = useState({});
  const [totalCost, setTotalCost] = useState(0);
  const [debateRounds, setDebateRounds] = useState(3);
  const [debateParticipants, setDebateParticipants] = useState(["claude","gpt4o"]);
  const [history, setHistory]     = useState([]); // [{role,content}] for API
  const scrollRef = useRef(null);
  const typingRefs = useRef({});   // agentId → msgId for in-progress messages

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  function nowTime() {
    return new Date().toLocaleTimeString("en-US", { hour:"2-digit", minute:"2-digit" });
  }

  function addCost(agentId, amount) {
    if (!amount) return;
    setCosts(prev => ({ ...prev, [agentId]: (prev[agentId]||0) + amount }));
    setTotalCost(prev => prev + amount);
  }

  // Start a streaming typing bubble for an agent
  function startTyping(agentId, round) {
    const id = `${agentId}-${Date.now()}`;
    typingRefs.current[`${agentId}-${round||0}`] = id;
    setMessages(m => [...m, { id, type:"ai", agentId, content:"", typing:true, time:nowTime(), round }]);
    return id;
  }

  // Append chunk to existing bubble
  function appendChunk(msgId, text) {
    setMessages(m => m.map(msg =>
      msg.id === msgId ? { ...msg, content: msg.content + text, typing: true } : msg
    ));
  }

  // Finalize bubble
  function finishTyping(msgId, cost) {
    setMessages(m => m.map(msg =>
      msg.id === msgId ? { ...msg, typing: false, cost } : msg
    ));
  }

  function addSystem(content) {
    setMessages(m => [...m, { type:"system", content, time:nowTime() }]);
  }

  // ── Send ────────────────────────────────────────────────────────────────────
  const send = useCallback(async (overrideInput) => {
    const text = (overrideInput || input).trim();
    if (!text || isThinking) return;

    const userMsg = { type:"user", content:text, time:nowTime() };
    setMessages(m => [...m, userMsg]);
    setInput("");
    setIsThinking(true);

    const newHistory = [...history, { role:"user", content:text }];

    try {
      if (mode === "solo" || mode === "panel") {
        const agents = mode === "solo" ? [activeAgents[0]] : activeAgents;
        const bubbles = {};
        agents.forEach(id => { bubbles[id] = startTyping(id); });

        await streamSSE(`${API_BASE}/api/chat`, {
          agents,
          messages: newHistory,
          mode,
        }, (event) => {
          if (event.type === "chunk")       appendChunk(bubbles[event.agentId], event.text);
          if (event.type === "agent_done")  { finishTyping(bubbles[event.agentId], event.cost); addCost(event.agentId, event.cost); }
          if (event.type === "error")       finishTyping(bubbles[event.agentId], 0);
        });

      } else if (mode === "debate") {
        addSystem(`DEBATE · ${debateParticipants.map(id=>AGENTS.find(a=>a.id===id)?.name).join(" ⇄ ")} · ${debateRounds} rounds`);
        const bubbles = {};

        await streamSSE(`${API_BASE}/api/debate`, {
          participants: debateParticipants,
          topic: text,
          rounds: debateRounds,
          userMessages: newHistory.slice(0,-1),
        }, (event) => {
          if (event.type === "round_start") addSystem(`ROUND ${event.round} / ${event.total}`);
          if (event.type === "agent_start") {
            const key = `${event.agentId}-${event.round}`;
            bubbles[key] = startTyping(event.agentId, event.round);
          }
          if (event.type === "chunk") {
            const key = `${event.agentId}-${event.round}`;
            if (bubbles[key]) appendChunk(bubbles[key], event.text);
          }
          if (event.type === "agent_done") {
            const key = `${event.agentId}-${event.round}`;
            if (bubbles[key]) { finishTyping(bubbles[key], event.cost); addCost(event.agentId, event.cost); }
          }
          if (event.type === "debate_done") addSystem("DEBATE COMPLETE");
        });

      } else if (mode === "deep") {
        addSystem("DEEP RESEARCH · INITIATING");
        const bubbles = {};

        await streamSSE(`${API_BASE}/api/deep`, {
          query: text,
          userMessages: newHistory.slice(0,-1),
        }, (event) => {
          if (event.type === "phase")       addSystem(event.label);
          if (event.type === "agent_start") { bubbles[event.agentId] = startTyping(event.agentId); }
          if (event.type === "chunk")       { if (bubbles[event.agentId]) appendChunk(bubbles[event.agentId], event.text); }
          if (event.type === "agent_done")  { if (bubbles[event.agentId]) { finishTyping(bubbles[event.agentId], event.cost); addCost(event.agentId, event.cost); } }
          if (event.type === "deep_done")   addSystem("RESEARCH COMPLETE");
        });
      }

      setHistory(newHistory);
    } catch (err) {
      addSystem(`ERROR: ${err.message}`);
    }

    setIsThinking(false);
  }, [input, isThinking, mode, activeAgents, debateRounds, debateParticipants, history]);

  // Route a message to a specific agent
  function handleRoute(agentId, previousResponse) {
    const routePrompt = `Based on this response: "${previousResponse.slice(0,200)}..." — what's your perspective?`;
    setInput(routePrompt);
    setActiveAgents([agentId]);
    setMode("solo");
  }

  function toggleAgent(id) {
    setActiveAgents(prev =>
      prev.includes(id) ? prev.length > 1 ? prev.filter(x=>x!==id) : prev : [...prev, id]
    );
  }

  const currentMode = MODES.find(m => m.id === mode);

  return (
    <div style={{
      display:"flex", height:"100vh",
      background:"#080B12", color:"#E2E8F0",
      fontFamily:"'IBM Plex Sans','Helvetica Neue',sans-serif",
      overflow:"hidden",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;600;700&family=IBM+Plex+Mono:wght@400;700&display=swap');
        * { box-sizing:border-box; }
        ::-webkit-scrollbar { width:4px; }
        ::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.1); border-radius:2px; }
        textarea { resize:none; }
        textarea:focus { outline:none; }
        button { cursor:pointer; transition:all 0.15s; }
        button:hover { opacity:0.85; }
        @keyframes fadeSlideIn { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
        @keyframes bounce { 0%,80%,100%{transform:scale(0.6);opacity:0.4} 40%{transform:scale(1);opacity:1} }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
      `}</style>

      {/* Left sidebar */}
      <Sidebar
        mode={mode} setMode={setMode}
        activeAgents={activeAgents} toggleAgent={toggleAgent}
        debateRounds={debateRounds} setDebateRounds={setDebateRounds}
        debateParticipants={debateParticipants} setDebateParticipants={setDebateParticipants}
      />

      {/* Chat */}
      <div style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0 }}>
        {/* Header */}
        <div style={{
          height:52, borderBottom:"1px solid rgba(255,255,255,0.06)",
          display:"flex", alignItems:"center", padding:"0 20px", gap:12,
          flexShrink:0, background:"rgba(0,0,0,0.2)",
        }}>
          <div style={{ fontSize:14, fontWeight:700, fontFamily:"monospace", color:"#818CF8" }}>
            {currentMode?.icon} {currentMode?.label.toUpperCase()} MODE
          </div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.3)", fontFamily:"monospace" }}>
            {mode==="debate"
              ? `${debateParticipants.map(id=>AGENTS.find(a=>a.id===id)?.name).join(" ⇄ ")} · ${debateRounds} rounds`
              : mode==="deep" ? "Perplexity + Gemini → Claude synthesis"
              : activeAgents.map(id=>AGENTS.find(a=>a.id===id)?.name).join(", ")}
          </div>
          {isThinking && (
            <div style={{ marginLeft:"auto", fontSize:10, color:"#818CF8", fontFamily:"monospace", animation:"pulse 1.5s ease-in-out infinite" }}>
              ● LIVE
            </div>
          )}
        </div>

        {/* Messages */}
        <div ref={scrollRef} style={{ flex:1, overflowY:"auto", padding:"20px 24px" }}>
          {messages.map((msg,i) => (
            <Message key={msg.id||i} msg={msg} onRoute={handleRoute} />
          ))}
        </div>

        {/* Input */}
        <div style={{
          borderTop:"1px solid rgba(255,255,255,0.06)",
          padding:"16px 24px", background:"rgba(0,0,0,0.2)", flexShrink:0,
        }}>
          <div style={{ display:"flex", gap:8, marginBottom:10 }}>
            {["📎 Doc","🖼 Image","🔍 Search","📹 Video"].map(label => (
              <button key={label} style={{
                fontSize:10, padding:"4px 10px",
                background:"rgba(255,255,255,0.04)",
                border:"1px solid rgba(255,255,255,0.1)",
                borderRadius:20, color:"rgba(255,255,255,0.4)",
                fontFamily:"monospace",
              }}>{label}</button>
            ))}
          </div>
          <div style={{
            display:"flex", gap:12, alignItems:"flex-end",
            background:"rgba(255,255,255,0.04)",
            border:"1px solid rgba(255,255,255,0.1)",
            borderRadius:14, padding:"12px 16px",
          }}>
            <textarea
              value={input}
              onChange={e=>setInput(e.target.value)}
              onKeyDown={e=>{ if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send();} }}
              placeholder={`Message the ${mode==="debate"?"debate table":"table"}… (Enter to send)`}
              rows={1}
              style={{
                flex:1, background:"transparent", border:"none",
                color:"#F1F5F9", fontSize:14,
                fontFamily:"'IBM Plex Sans',sans-serif",
                lineHeight:1.6, maxHeight:120, overflowY:"auto", padding:0,
              }}
            />
            <button onClick={()=>send()} disabled={!input.trim()||isThinking} style={{
              width:36, height:36, borderRadius:"50%",
              background: input.trim()&&!isThinking?"#6366F1":"rgba(255,255,255,0.08)",
              border:"none",
              color: input.trim()&&!isThinking?"#FFF":"rgba(255,255,255,0.3)",
              fontSize:16, display:"flex", alignItems:"center", justifyContent:"center",
              flexShrink:0,
            }}>↑</button>
          </div>
        </div>
      </div>

      {/* Right sidebar */}
      <div style={{
        width:200, borderLeft:"1px solid rgba(255,255,255,0.06)",
        background:"rgba(255,255,255,0.02)",
        display:"flex", flexDirection:"column",
        padding:16, gap:16, flexShrink:0, overflowY:"auto",
      }}>
        <CostPanel costs={costs} totalCost={totalCost} />

        <div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:8, fontFamily:"monospace", letterSpacing:1 }}>QUICK PROMPTS</div>
          {QUICK_PROMPTS.map(p => (
            <div key={p} onClick={()=>send(p)} style={{
              fontSize:11, padding:"7px 10px", marginBottom:4,
              background:"rgba(255,255,255,0.03)",
              border:"1px solid rgba(255,255,255,0.07)",
              borderRadius:8, color:"rgba(255,255,255,0.45)",
              cursor:"pointer", lineHeight:1.4, transition:"all 0.15s",
            }}
            onMouseEnter={e=>e.currentTarget.style.color="#E2E8F0"}
            onMouseLeave={e=>e.currentTarget.style.color="rgba(255,255,255,0.45)"}
            >{p}</div>
          ))}
        </div>

        <div style={{ background:"rgba(0,0,0,0.3)", borderRadius:10, padding:12, fontFamily:"monospace" }}>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.4)", marginBottom:8, letterSpacing:1 }}>SESSION</div>
          <div style={{ fontSize:11, color:"rgba(255,255,255,0.5)", marginBottom:4 }}>
            Messages: <span style={{ color:"#E2E8F0" }}>{messages.filter(m=>m.type!=="system").length}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
