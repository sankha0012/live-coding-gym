const mainEl = document.getElementById("main");
let main = mainEl; // where a view appends; on exercise pages it is the Task tab of the work pane
let DEV = false; // dev mode: everything open and revealed, no progress shown
let tick = null; // the running timer, cleared on every route change

async function api(path, body) {
  const opts = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const r = await fetch("/api" + path, opts);
  if (!r.ok) throw new Error((await r.json()).detail || r.statusText);
  return r.json();
}

// h("div", {class: "row", onclick: fn}, child, "text", ...) builds a DOM node.
// Text is always inserted as text, never as HTML, except the explicit `html` attribute.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) el.append(kid);
  return el;
}

const md = (text) => h("div", { html: marked.parse(text) });
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function editor(parent, kind, value) {
  return CodeMirror(parent, {
    value, mode: kind === "sql" ? "text/x-sql" : "python", lineNumbers: true, indentUnit: 4,
    extraKeys: { Tab: (cm) => cm.replaceSelection("    ") },
  });
}

// Starts a visible clock and returns a function giving elapsed seconds.
function startTimer(el, limit) {
  const t0 = Date.now();
  const elapsed = () => (Date.now() - t0) / 1000;
  clearInterval(tick);
  tick = setInterval(() => {
    const s = elapsed();
    el.textContent = limit ? `${fmt(s)} / ${fmt(limit)}` : fmt(s);
    el.className = "timer" + (limit && s > limit ? " bad" : "");
  }, 500);
  return elapsed;
}

// tip(el, text): hover tooltip (also read by screen readers).
function tip(el, text) { el.setAttribute("data-tip", text); el.setAttribute("title", text); el.classList.add("tip"); return el; }

const COMPETENCY = {
  C1: "Work comfortably on Coderbyte: stdin, stdout, run, test", C2: "Production-quality Python for ML systems",
  C3: "Robust code: validate input, handle failure", C4: "Deterministic code: same input, same output",
  C5: "Reliable code: retries, timeouts, fallbacks, idempotency", C6: "Real data behaviour: nulls, duplicates, joins, time",
  C7: "Common model failures in production", C8: "Steer the assistant with good prompts", C9: "Explain every line afterwards",
  C10: "Find answers in the documentation you are given",
};
const GROUP_INFO = {
  Read: "Understand code before you touch it: what happens if one line changes?",
  Build: "Plan, ask the assistant for small pieces, run, then prove control.",
  Catch: "Find what the assistant got wrong.",
  Defend: "Answer the follow-up questions an interviewer asks.",
};
const KIND_INFO = {
  python: ["Python", "Write a function in Python. Hidden tests check it, like Coderbyte."],
  sql: ["SQL", "Write a SQL query. Its result is compared with a reference result."],
  tests: ["Write tests", "Write pytest tests. They must pass on the correct code and fail on every buggy version."],
  quiz: ["Quiz", "Multiple choice, graded instantly. Wrong answers come with an explanation."],
  open: ["Open question", "Answer in your own words. An AI interviewer scores it against a rubric."],
  prompt: ["Prompt", "Write the prompt you would give an AI assistant. An AI interviewer scores the prompt."],
  explain: ["Explain code", "Explain the code as you would to the interviewer. An AI interviewer scores it."],
  read: ["Read code", "Read a script and say what happens when one line changes. No writing code."],
  triage: ["Accept or reject", "The assistant proposed changes. Decide which to accept and say why."],
};

function kindBadge(kind) {
  const [label, info] = KIND_INFO[kind] || [kind, ""];
  return tip(h("span", { class: "badge" }, label), info);
}

function mark(value) {
  if (value === null) return null;
  return h("span", { class: value ? "ok" : "bad" }, value ? "✓" : "✗");
}

const CHIP_INFO = {
  tests: "Hidden tests: passed once. For readings: the What if round answered right.",
  review: "AI review: every criterion at or above the step's minimum score.",
  explain: "The assistant wrote code for this exercise, so you show you understand it by answering the interviewer's questions about it.",
  fix: "Change the code so that it prints the target output.",
  control: "Control check: answer the interviewer's questions about your own code, then (on longer exercises) make one small change by hand with the assistant locked.",
  bug: "Name the bug in one sentence after you fixed it. An AI interviewer compares it with the real cause.",
  prompts: "If you asked the assistant for code, those prompts must pass the AI prompt review (small, clear, with constraints). Press Grade my prompts in the Assistant tab. Questions and no prompts are not graded.",
  assisted: "You asked the assistant to write code for this exercise.",
};

let LAST_ST = null; // the open exercise's latest status, so the Next button can say what is missing
const MISSING = { tests: "the tests (or the What if round)", review: "the AI review", explain: "the interviewer's questions about your code",
  fix: "the fix", control: "the control check", bug: "naming the bug", prompts: "the prompt review, needed because you asked the assistant for code (press Grade my prompts in the Assistant tab)" };
function statusLine(st, kind) {
  LAST_ST = { st, kind };
  if (DEV) return h("span");
  const chip = (key, label) => (st[key] === null ? null
    : tip(h("span", { class: "chip " + (st[key] ? "done" : "todo") }, label, " ", mark(st[key])), CHIP_INFO[key]));
  return h("span", {}, chip("tests", kind === "read" ? "what if" : "tests"), chip("review", "AI review"),
    chip("explain", "interviewer"), chip("fix", "fix it"), chip("control", "control check"), chip("bug", "name the bug"), chip("prompts", "prompts"),
    st.assisted ? tip(h("span", { class: "chip assisted" }, "assisted"), CHIP_INFO.assisted) : null);
}

function reviewBox(rev, onRetry) {
  if (!rev) return null;
  const box = h("div", { class: "review" });
  if (rev.status === "pending") {
    box.append(h("p", { class: "bad" }, rev.feedback), h("button", { onclick: onRetry }, "Retry review"));
    return box;
  }
  box.append(h("p", {}, h("strong", {}, rev.verdict)));
  for (const [criterion, score] of Object.entries(rev.scores)) {
    box.append(h("div", {}, `${score}/5  ${criterion}`));
  }
  box.append(h("p", {}, rev.feedback));
  return box;
}

function extrasPanel(ex) {
  const wrap = h("div");
  if (ex.hint) wrap.append(h("details", {}, h("summary", {}, "Hint"), md(ex.hint)));
  if (ex.guide) wrap.append(h("details", { class: "reveal" }, h("summary", {}, "Walkthrough: how to think about it"), md(ex.guide)));
  if (ex.reference) {
    const kind = ex.kind === "sql" ? "sql" : "python";
    wrap.append(h("details", { class: "reveal" }, h("summary", {}, ex.kind === "tests" ? "Reference tests" : "Reference solution"),
      h("pre", {}, ex.reference), h("p", { class: "muted" }, kind === "sql" ? "Other correct queries exist." : "Other correct solutions exist. Yours does not have to match.")));
  }
  if (ex.bug) wrap.append(h("details", { class: "reveal" }, h("summary", {}, "The bug"), md(ex.bug)));
  if (ex.change_solution) wrap.append(h("details", { class: "reveal" }, h("summary", {}, "Reference solution of the control-check change"), h("pre", {}, ex.change_solution)));
  if (ex.say) wrap.append(h("details", {}, h("summary", {}, "How to say it out loud"), md(ex.say)));
  if (ex.model_prompt) wrap.append(h("details", {}, h("summary", {}, "A good prompt for an AI assistant"), md(ex.model_prompt)));
  return wrap;
}

function nextBar(ex, passed) {
  const bar = h("div", { class: "bar" });
  if (passed) bar.append(h("strong", { class: "ok" }, "✓ Passed."));
  bar.append(ex.next
    ? h("a", { class: passed ? "button" : "", href: `#/ex/${ex.next.id}`, onclick: (e) => {
      if (passed || (LAST_ST && LAST_ST.st.done)) return;
      const miss = LAST_ST ? Object.keys(MISSING).filter((k) => LAST_ST.st[k] === false).map((k) => (k === "tests" && LAST_ST.kind !== "read" ? "the tests" : MISSING[k])) : [];
      const what = miss.length ? "\n\nStill missing:\n- " + miss.join("\n- ") : "";
      if (!confirm("This lesson is not finished. Your progress is recorded only when you complete all of it." + what + "\n\nMove on anyway?")) e.preventDefault();
    } }, "Next: " + ex.next.title + " →")
    : h("a", { href: `#/step/${ex.step_id}` }, "Back to the step"));
  return bar;
}

function quizView(ex) {
  const picks = ex.quiz.map(() => null);
  const note = h("div");
  const boxes = ex.quiz.map((q, i) => h("div", { class: "review" },
    h("p", {}, h("strong", {}, `${i + 1}. ${q.q}`)),
    q.options.map((o, j) => h("label", { style: "display:block" },
      h("input", { type: "radio", name: `q${i}`, onchange: () => { picks[i] = j; } }), " " + o,
      DEV && q.answer === j ? h("strong", { class: "ok" }, "  ← answer") : null)),
    DEV && q.why ? h("p", { class: "muted" }, q.why) : null));
  main.append(...boxes, h("div", { class: "bar" },
    h("button", { class: "primary", onclick: async () => {
      if (picks.includes(null)) { note.replaceChildren(h("p", { class: "bad" }, "Answer every question.")); return; }
      const r = await api("/quiz", { exercise_id: ex.id, answers: picks });
      r.results.forEach((res, i) => boxes[i].append(h("p", { class: res.correct ? "ok" : "bad" },
        (res.correct ? "✓ " : `✗ right answer: ${ex.quiz[i].options[res.answer]}. `) + res.why)));
      note.replaceChildren(h("p", {}, `${r.correct}/${r.total}. ` +
        (r.passed ? "Passed." : "Not yet: read the explanations, then try again."),
        " ", h("button", { onclick: route }, "Try again")), nextBar(ex, r.passed));
    } }, "Submit answers")), note);
}

function results(out, r, how) {
  out.textContent = "";
  if (how === "run" && !r.tests.length) {
    out.append(r.passed ? "✓ Ran without errors.\n" : "✗ Your code raised an error:\n");
    if (r.passed && !r.output.trim()) {
      out.append("Nothing was printed. Use print(...) to see values here, or press Submit to run the hidden tests.");
      return;
    }
  }
  for (const t of r.tests) out.append(`${t.passed ? "PASS" : "FAIL"}  ${t.name}\n`);
  out.append((r.tests.length ? "\n" : "") + r.output);
}

// ---------------- knowledge base: Reference pages and the exercise help sidebar ----------------
const helpPane = document.getElementById("help");
const helpToggle = document.getElementById("help-toggle");
let kbIndex = null;
async function kbList() { return kbIndex || (kbIndex = await api("/kb")); }

function setHelpOpen(open) {
  document.body.classList.toggle("help-open", open);
  helpToggle.textContent = open ? "Hide help ›" : "‹ Help";
  try { localStorage.setItem("helpOpen", open ? "1" : "0"); } catch (e) { /* private mode: just do not remember */ }
}
helpToggle.addEventListener("click", () => setHelpOpen(!document.body.classList.contains("help-open")));

function hideHelp() {
  helpPane.hidden = true;
  helpToggle.hidden = true;
  document.body.classList.remove("help-open");
}

function kbMatches(list, query) {
  const q = query.trim().toLowerCase();
  return list.filter((t) => (t.title + " " + t.summary + " " + t.tags.join(" ")).toLowerCase().includes(q));
}

const POLICY_NOTE = {
  train: "This assistant types code for you, but only one small piece per ask. Plan first, ask for one function, read every line, run it. Big asks are sent back.",
  explain: "This assistant explains only. It never writes code here. Use it to understand what a line or a script does.",
  off: "The assistant is off on this exercise. Find and fix the problem yourself, like in the real interview when it fails you.",
  free: "Interview conditions: the assistant writes code when you ask. Keep asks small and read what it gives you.",
};
const QUICK = [
  ["Explain the task", "Explain this task in plain words and tell me what to think about first. Do not give the solution."],
  ["Why does my code fail?", "My code fails or gives a wrong result. Look at my code and the last output, point at the likely problem and explain why, but do not rewrite it for me."],
  ["Review my code", "Review my current code for correctness, edge cases and readability. List the problems; do not rewrite it."],
];

// The assistant chat. ctx = { getCode(), getOutput(), getLine(), onAssisted(), grade } gives it the learner's current state.
function assistantPanel(scope, ctx) {
  const list = h("div", { class: "chat-list" });
  const note = h("p", { class: "muted chat-note" });
  const quick = h("div", { class: "chat-quick" });
  const gradeSlot = h("div");
  const error = h("p", { class: "bad" });
  const input = h("textarea", { class: "chat-input", rows: "3",
    placeholder: "Ask for ONE small piece. Enter sends, Shift+Enter adds a line." });
  const gradeBtn = tip(h("button", { onclick: async () => {
    gradeBtn.disabled = true;
    try { const rev = await api("/chat/grade", { scope }); gradeSlot.replaceChildren(reviewBox(rev, null)); if (ctx.onGraded) ctx.onGraded(); }
    catch (e) { gradeSlot.replaceChildren(h("p", { class: "bad" }, e.message)); }
    gradeBtn.disabled = false;
  } }, "Grade my prompts"), "An AI interviewer scores the prompts you typed here: clarity, size of each ask, constraints, whether you stay in control.");
  const clearBtn = tip(h("button", { onclick: async () => {
    if (!confirm("Clear this chat? (It will not undo the 'assisted' mark on this exercise.)")) return;
    await api("/chat/clear", { scope }); await load();
  } }, "Clear chat"), "Delete this conversation.");
  let state = { messages: [], policy: "train", locked: false };

  function decorate(box) {  // a Copy button on every code block
    box.querySelectorAll("pre").forEach((pre) => {
      const b = h("button", { class: "copy", onclick: async () => {
        try { await navigator.clipboard.writeText(pre.innerText.replace(/\nCopy$/, "")); b.textContent = "Copied"; }
        catch (e) { b.textContent = "Select and copy"; }
        setTimeout(() => { b.textContent = "Copy"; }, 1500);
      } }, "Copy");
      pre.append(b);
    });
  }
  function draw() {
    const off = state.policy === "off", locked = state.locked;
    note.textContent = locked ? "Locked: the control check is open. Make the change by hand; the assistant is back when you finish it." : POLICY_NOTE[state.policy];
    list.replaceChildren(...(state.messages.length ? state.messages.map((m) => {
      const box = m.role === "user" ? h("div", { class: "msg user" }, m.content) : h("div", { class: "msg assistant" }, md(m.content));
      if (m.role !== "user") {
        decorate(box);
        if (m.size) box.prepend(tip(h("span", { class: "chip " + (m.size === "large" ? "todo" : "done") }, m.size === "large" ? "large ask" : "small ask"),
          "How big your request was. Small asks keep you in control."));
      }
      return box;
    }) : [h("p", { class: "muted" }, off ? "" : "Ask about a concept, or for one small piece of code. Or use a quick button below.")]));
    list.scrollTop = list.scrollHeight;
    const can = !off && !locked;
    const lineBtn = h("button", { onclick: () => {
      const l = ctx.getLine && ctx.getLine();
      if (!l) { error.textContent = "Click a line in the editor first."; return; }
      send(`Explain this line in plain words: ${l}`);
    } }, "Explain this line");
    quick.replaceChildren(...(can ? [lineBtn, ...QUICK.map(([label, text]) => h("button", { onclick: () => send(text) }, label))] : []));
    input.disabled = !can;
    gradeBtn.hidden = !(ctx.grade && state.messages.some((m) => m.role === "user"));
  }
  async function send(text, explainOnly = false) {
    text = (text ?? input.value).trim();
    if (!text) return;
    error.textContent = "";
    input.value = "";
    state.messages.push({ role: "user", content: text });
    state.messages.push({ role: "assistant", content: "Thinking..." });
    draw();
    try {
      const r = await api("/chat", { scope, message: text, code: ctx.getCode(), output: ctx.getOutput(), explain_only: explainOnly });
      const wasAssisted = state.assisted;
      state = { ...state, messages: r.messages, assisted: r.assisted, policy: r.policy, locked: r.locked };
      if (r.assisted && !wasAssisted && ctx.onAssisted) ctx.onAssisted();
    } catch (e) {
      state.messages.splice(-2, 2);
      input.value = text;
      error.textContent = e.message;
    }
    draw();
  }
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  async function load() {
    try { state = await api(`/chat?scope=${encodeURIComponent(scope)}`); }
    catch (e) { error.textContent = e.message; }
    draw();
  }
  const el = h("div", { class: "chat" },
    h("div", { class: "bar" }, h("strong", {}, "Assistant"), clearBtn),
    note, list, error, quick, input,
    h("div", { class: "bar" }, h("button", { class: "primary", onclick: () => send() }, "Send"), gradeBtn), gradeSlot);
  el.refresh = load;
  el.ask = (text) => send(text, true);
  load();
  return el;
}

// Tabs inside the right-hand sidebar.
function sidebarTabs(panes) {
  let saved = "help";
  try { saved = localStorage.getItem("helpTab") || "help"; } catch (e) { /* default */ }
  if (!panes.some((p) => p.id === saved)) saved = panes[0].id;
  const buttons = panes.map((p) => h("button", { class: "tab", onclick: () => show(p.id) }, p.label));
  function show(id) {
    panes.forEach((p, i) => { p.el.hidden = p.id !== id; buttons[i].classList.toggle("active", p.id === id); });
    try { localStorage.setItem("helpTab", id); } catch (e) { /* not remembered */ }
  }
  sidebarShow = show;
  helpPane.replaceChildren(h("div", { class: "tabs" }, ...(panes.length > 1 ? buttons : [])), ...panes.map((p) => p.el));
  show(saved);
  helpPane.hidden = false;
  helpToggle.hidden = false;
  let open = true;
  try { open = localStorage.getItem("helpOpen") !== "0"; } catch (e) { /* keep default */ }
  setHelpOpen(open);
}

// The sidebar for one exercise: its relevant topics, a search over everything, articles opened in place, and the assistant.
function helpSidebar(ex, ctx, mount = true) {
  const body = h("div");
  const search = h("input", { type: "search", placeholder: "Search the reference (e.g. join, sorted, window)" });
  const showArticle = async (id) => {
    const t = await api(`/kb/${id}`);
    body.replaceChildren(h("p", {}, h("button", { onclick: showTopics }, "← Back to this exercise's help")),
      h("h2", {}, t.title), md(t.body));
    (body.closest("#work-pane") || helpPane).scrollTop = 0;
  };
  const topicLink = (t) => h("div", { class: "kb-hit" }, h("a", { href: `#/kb/${t.id}` }, t.title),
    h("div", { class: "muted" }, t.summary));
  function showTopics() {
    search.value = "";
    body.replaceChildren(ex.kb.length
      ? h("p", { class: "muted" }, "Concepts this exercise uses. Open one for syntax and examples. They explain the tools, not the answer.")
      : h("p", { class: "muted" }, "No topics are linked to this exercise yet. Use the search box above."),
      ...ex.kb.map((t) => h("details", { class: "kb-card" }, h("summary", {}, h("strong", {}, t.title),
        h("div", { class: "muted" }, t.summary)), md(t.brief),
        h("p", {}, h("a", { href: `#/kb/${t.id}` }, "Learn more →")))));
  }
  search.addEventListener("input", async () => {
    if (!search.value.trim()) return showTopics();
    const hits = kbMatches(await kbList(), search.value);
    body.replaceChildren(h("p", { class: "muted" }, `${hits.length} topic(s)`), ...hits.slice(0, 30).map(topicLink));
  });
  // Links to other articles open inside the sidebar, so the editor is never lost.
  body.onclick = (e) => {
    const a = e.target.closest("a");
    const href = a && a.getAttribute("href");
    if (href && href.startsWith("#/kb/")) { e.preventDefault(); showArticle(href.slice(5)); }
    else if (a) a.target = "_blank";
  };
  showTopics();
  const panes = [{ id: "help", label: "Help", el: h("div", {}, search, body) }];
  if (ex.kind !== "quiz") { ctx.assistantEl = assistantPanel(ex.id, ctx); panes.push({ id: "assistant", label: "Assistant", el: ctx.assistantEl }); }
  if (mount) sidebarTabs(panes);
  return panes;
}

async function kbView(id) {
  if (id) {
    const t = await api(`/kb/${id}`);
    main.append(h("p", {}, h("a", { href: "#/kb" }, "← Reference")), h("h1", {}, t.title),
      h("p", { class: "muted" }, t.summary), md(t.body));
    return;
  }
  const list = await kbList();
  const results = h("div");
  const draw = (items) => {
    const groups = {};
    for (const t of items) (groups[t.tags[0] || "other"] = groups[t.tags[0] || "other"] || []).push(t);
    results.replaceChildren(...Object.keys(groups).sort().flatMap((g) => [h("h2", {}, g),
      ...groups[g].map((t) => h("div", { class: "row" }, h("a", { class: "grow", href: `#/kb/${t.id}` }, t.title),
        h("span", { class: "muted" }, t.summary)))]));
  };
  const search = h("input", { type: "search", placeholder: "Search " + list.length + " topics" });
  search.addEventListener("input", () => draw(kbMatches(list, search.value)));
  main.append(h("h1", {}, "Reference"),
    h("p", { class: "muted" }, "Short articles on the syntax and ideas the exercises use. The same articles open in the Help sidebar next to every exercise."),
    search, results);
  draw(list);
}

function stepRow(s, j) {
  const pct = s.total ? Math.round(100 * s.done / s.total) : 0;
  const need = s.total ? Math.round(100 * s.needed / s.total) : 0;
  const part = s.total ? Math.round(100 * (s.done + s.started) / s.total) : 0;
  const bar = tip(h("div", { class: "progress" }, h("div", { class: "fill started", style: `width:${part}%` }), h("div", { class: "fill", style: `width:${pct}%` }),
    s.optional ? null : h("div", { class: "needed", style: `left:${need}%` })),
    s.total ? `${s.done} of ${s.total} done.` + (s.started ? ` ${s.started} more started (some checks passed, not all).` : "") + (s.optional ? "" : ` The marker shows the ${s.needed} needed to pass.`) : "No exercises here.");
  const label = s.optional ? h("span", { class: "muted" }, `optional · ${s.done}/${s.total}` + (s.started ? ` · ${s.started} started` : ""))
    : s.passed ? tip(h("span", { class: "ok" }, "passed ✓"), "You finished enough of this step.")
    : s.total ? h("span", { class: "muted" }, `${s.done}/${s.total} (need ${s.needed})` + (s.started ? ` · ${s.started} started` : "")) : h("span", { class: "muted" }, "mock rounds");
  const name = `${s.order}. ${s.title}`;
  const title = s.unlocked ? h("a", { href: `#/step/${s.id}` }, name)
    : tip(h("span", {}, `🔒 ${name}`), "Opens when you finish the step above, or unlock it yourself.");
  const row = h("div", { class: "row" + (s.unlocked ? "" : " locked") }, h("span", { class: "grow" }, title), DEV ? h("span", { class: "muted" }, `${s.total} core`) : bar, DEV ? null : label);
  if (!s.unlocked) {
    row.append(tip(h("button", { onclick: async () => { await api("/unlock", { step_id: s.id }); route(); } }, "Unlock"),
      "Open this step now without finishing the previous one."));
  }
  return row;
}

async function journeyView() {
  const j = await api("/journey");
  main.append(h("h1", {}, DEV ? "All steps (dev mode)" : "Your track"),
    h("p", { class: "muted" }, "The goal is control, not memorised syntax: read every line, steer the assistant in small steps, catch its mistakes, and explain what you ship. Work from the top. Each step opens when you finish most of the previous one."));
  if (j.errors.length) main.append(h("pre", { class: "bad" }, "Broken content:\n" + j.errors.join("\n")));
  if (DEV) main.append(h("p", { class: "notice" }, "Dev mode: every step is open, answers and reference solutions are shown, and no progress is displayed. Switch it off in the top bar."));
  else main.append(j.next
    ? h("div", { class: "bar" }, tip(h("a", { class: "button", href: `#/ex/${j.next.exercise_id}` }, "Continue: " + j.next.title),
        "Jumps to the next unfinished exercise, in " + j.next.step_title))
    : h("p", {}, "Every step is done. Run a mock round to test yourself."));
  if (!DEV) main.append(h("p", {},
    tip(h("span", {}, j.readiness === null ? "Readiness: not yet measured" : `Readiness: ${j.readiness}/100`),
      "Average score of your last three mock rounds. It is an estimate, not a promise."),
    "   ", h("a", { href: "#/cards" }, `Flashcards due today: ${j.due_cards}`)));
  for (const s of j.steps) main.append(stepRow(s, j));
  if (DEV) return;
  if (j.mocks.length) {
    main.append(h("h2", {}, "Mock round history"));
    for (const m of j.mocks) main.append(h("div", { class: "row" }, `${m.started_at}  score ${m.total}/100`));
  }
  main.append(h("h2", {}, "Reset"), h("div", { class: "bar" },
    tip(h("button", { class: "danger", onclick: async () => {
      if (!confirm("Delete ALL your progress: attempts, reviews, flashcard schedule, unlocked steps and mock scores? This cannot be undone.")) return;
      await api("/progress/reset", {});
      route();
    } }, "Reset all progress"), "Start again from zero. Your typed code drafts stay in this browser."),
    h("span", { class: "muted" }, "Deletes attempts, reviews, flashcards schedule, unlocks and mock scores.")));
}

async function stepView(id) {
  const s = await api(`/step/${id}`);
  const g = s.gate;
  main.append(h("p", {}, h("a", { href: "#/" }, "← Track")), h("h1", {}, s.title));
  if (s.intro) main.append(h("p", {}, s.intro));
  if (g.total && !s.optional && !DEV) {
    main.append(h("p", { class: "muted" },
      `Pass this step by finishing ${g.needed} of its ${g.total} required exercises (${g.done} done). ` +
      "Hover a badge or tick for what it means."));
  }
  if (s.lessons.length) main.append(h("h2", {}, "Read first"));
  for (const lesson of s.lessons) {
    main.append(h("details", {}, h("summary", {}, lesson.title), md(lesson.body)));
  }
  if (!s.exercises.length) {
    main.append(h("p", {}, "This step is practised with ", h("a", { href: "#/mock" }, "mock rounds"), "; your last three scores give the readiness estimate."));
    return;
  }
  const row = (ex) => h("div", { class: "row" },
    h("a", { class: "grow", href: `#/ex/${ex.id}` }, ex.title),
    kindBadge(ex.kind),
    ...(ex.serves || []).map((c) => tip(h("span", { class: "badge" }, c), COMPETENCY[c] || "")),
    statusLine(ex.status, ex.kind));
  for (const group of ["Read", "Build", "Catch", "Defend"]) {
    const here = s.exercises.filter((ex) => ex.group === group);
    if (!here.length) continue;
    const core = here.filter((ex) => ex.required), extra = here.filter((ex) => !ex.required);
    main.append(h("h2", {}, tip(h("span", {}, group), GROUP_INFO[group])), ...core.map(row));
    if (extra.length) main.append(h("details", {}, h("summary", { class: "muted" }, `Extra practice (${extra.length})`), ...extra.map(row)));
  }
}

// ---------- exercise kinds added by the redesign ----------
// ---------------- exercise pages: code on the left, the work on the right, each filling the screen ----------------
let sidebarShow = null; // switches the right-hand sidebar tab on pages without the split layout
let ASK = null; // (text) => send a question to the assistant and open its tab
let CODE = null; // the code pane of the open exercise: tabs of editors, and the main editor for pointing at lines
function splitLayout() {
  mainEl.className = "split";
  try { const w = localStorage.getItem("codeWidth"); if (w) mainEl.style.setProperty("--code-w", w); } catch (e) { /* default */ }
  const bar = h("div", { class: "tabs code-tabs" }), body = h("div", { class: "code-body" }), tabs = {};
  CODE = {
    cm: null, mainTab: null,
    tab(name, nodes, select = true) {
      if (!tabs[name]) {
        tabs[name] = { btn: h("button", { class: "tab", onclick: () => CODE.show(name) }, name), body: h("div", { class: "code-tab" }) };
        bar.append(tabs[name].btn); body.append(tabs[name].body);
        tabs[name].body.hidden = true;
      }
      tabs[name].body.replaceChildren(...nodes.filter(Boolean));
      if (select || Object.keys(tabs).length === 1) CODE.show(name);
      bar.hidden = Object.keys(tabs).length < 2;
      return tabs[name].body;
    },
    show(name) {
      for (const [n, t] of Object.entries(tabs)) { t.body.hidden = n !== name; t.btn.classList.toggle("active", n === name); }
      tabs[name].body.querySelectorAll(".CodeMirror").forEach((c) => c.CodeMirror.refresh());
    },
  };
  const code = h("section", { id: "code-pane" }, bar, body);
  const work = h("section", { id: "work-pane" });
  const divider = h("div", { id: "divider", title: "Drag to resize" });
  divider.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const move = (ev) => {
      const pct = Math.min(75, Math.max(25, 100 * (ev.clientX - mainEl.getBoundingClientRect().left) / mainEl.clientWidth));
      mainEl.style.setProperty("--code-w", pct.toFixed(1) + "%");
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      try { localStorage.setItem("codeWidth", mainEl.style.getPropertyValue("--code-w")); } catch (err) { /* not remembered */ }
      code.querySelectorAll(".CodeMirror").forEach((c) => c.CodeMirror.refresh());
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  });
  mainEl.replaceChildren(code, divider, work);
  return work;
}

// An editor that fills its tab in the code pane.
function paneEditor(kind, value, readOnly = false) {
  const holder = h("div", { class: "cm-holder" });
  const cm = CodeMirror(holder, { value, mode: kind === "sql" ? "text/x-sql" : "python", lineNumbers: true, indentUnit: 4, readOnly,
    extraKeys: { Tab: (c) => c.replaceSelection("    ") } });
  setTimeout(() => cm.refresh(), 0);
  return { holder, cm };
}

// Tabs at the top of the work pane: Task, Help, Assistant.
function workTabs(work, panes) {
  const buttons = panes.map((p) => h("button", { class: "tab", onclick: () => show(p.id) }, p.label));
  function show(id) { panes.forEach((p, i) => { p.el.hidden = p.id !== id; buttons[i].classList.toggle("active", p.id === id); }); work.scrollTop = 0; }
  work.replaceChildren(h("div", { class: "tabs work-tabs" }, ...buttons), ...panes.map((p) => p.el));
  show(panes[0].id);
  work.showTab = show;
}

// Point at the line a question names: highlight it in the main editor and show the question under it.
let pointed = null;
function pointAt(text) {
  clearPoint();
  const t = /Task (\d+), [Ll]ine (\d+)/.exec(text), m = t || /Line (\d+)/.exec(text);
  if (!m || !CODE || !CODE.cm) return;
  const cm = t && CODE.editors ? CODE.editors[Number(t[1]) - 1] : CODE.cm, line = Number(m[m.length - 1]) - 1;
  if (!cm || line < 0 || line >= cm.lineCount()) return;
  if (t && CODE.editors) CODE.show(`Task ${t[1]}`); else if (CODE.mainTab) CODE.show(CODE.mainTab);
  cm.addLineClass(line, "background", "cm-pointed");
  pointed = { cm, line, widget: cm.addLineWidget(line, h("div", { class: "cm-change" }, md(text))) };
  cm.scrollIntoView({ line, ch: 0 }, 120);
}
function clearPoint() {
  if (!pointed) return;
  pointed.cm.removeLineClass(pointed.line, "background", "cm-pointed");
  pointed.widget.clear();
  pointed = null;
}
function pointable(el, text) {
  let pinned = false;
  el.classList.add("pointable");
  el.addEventListener("mouseenter", () => pointAt(text));
  el.addEventListener("mouseleave", () => { if (!pinned) clearPoint(); });
  el.addEventListener("click", (e) => { if (e.target.closest("input, button, label")) return; pinned = !pinned; pinned ? pointAt(text) : clearPoint(); });
  return el;
}

// A written answer as a short exchange with an interviewer: one question at a time, one follow-up at most.
const VERDICT = { good: ["got it", "done"], partial: ["partly", "todo"], missed: ["missed", "todo"] };
function interviewPanel(ex, id, part, opts, afterChange) {
  const el = h("div", { class: "interview" });
  let view = null, busy = false;
  const base = opts.mock ? `/mock/${opts.mock}/interview` : null;
  const act = async (action, text = "") => {
    busy = true; draw();
    try { view = await api(base ? base + "/answer" : "/interview/answer", base ? { action, text } : { exercise_id: id, part, action, text }); afterChange(view); }
    catch (err) { view.error = err.message; }
    busy = false; draw();
  };
  function draw() {
    el.replaceChildren();
    if (!view) { el.append(h("p", { class: "muted" }, "Loading...")); return; }
    const total = view.qs.length, upTo = view.i === null ? total : view.i + 1;
    view.qs.slice(0, upTo).forEach((q, n) => {
      const box = h("div", { class: "iv-q" });
      if (total > 1 || !opts.hideQuestion) box.append(h("div", { class: "iv-head" }, total > 1 ? h("strong", {}, `Question ${n + 1} of ${total}`) : h("strong", {}, "Interviewer"),
        q.verdict ? h("span", { class: "chip " + VERDICT[q.verdict][1] }, VERDICT[q.verdict][0]) : null));
      if (!opts.hideQuestion) {
        const bubble = h("div", { class: "bubble them" }, md(q.q));
        box.append(/[Ll]ine \d+/.test(q.q) ? pointable(bubble, q.q) : bubble);
      }
      q.turns.forEach((t) => box.append(h("div", { class: "bubble " + (t.who === "you" ? "you" : "them") }, t.text)));
      if (q.verdict && q.strong) {
        box.append(h("div", { class: "iv-strong" }, h("strong", {}, "A strong answer sounds like: "), q.strong,
          q.verdict !== "good" && ASK ? h("button", { class: "ask", onclick: () => ASK(
            `The interviewer asked: ${q.q}\nMy answers: ${q.turns.filter((t) => t.who === "you").map((t) => t.text).join(" / ")}\nA strong answer: ${q.strong}\nI do not see the gap in my answer. Please explain what I missed, without writing code for me.`) }, "Ask the assistant about this") : null));
      }
      el.append(box);
    });
    if (view.done && opts.hideResult) return;
    if (view.done) {
      el.append(h("div", { class: "iv-result" }, view.passed ? h("p", { class: "ok" }, "✓ Done: nothing missed.")
        : h("p", { class: "bad" }, "Not yet: at least one question was missed. Read the strong answers above, then try again with fresh questions."),
        view.passed ? null : h("button", { class: "primary", onclick: async () => { view = await api("/interview/reset", { exercise_id: id, part }); afterChange(view); draw(); } }, "Try again")));
      return;
    }
    const q = view.qs[view.i];
    const box = h("textarea", { class: "iv-input", rows: "3", ...(busy ? { disabled: "" } : {}),
      placeholder: opts.placeholder || "Answer first, then why, then one edge case. Two or three sentences, like out loud. Ctrl+Enter sends." });
    const send = () => { if (box.value.trim()) act("answer", box.value); };
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
    el.append(box, h("div", { class: "bar" },
      h("button", { class: "primary", ...(busy ? { disabled: "" } : {}), onclick: send }, busy ? "The interviewer is thinking..." : "Answer"),
      tip(h("button", { ...(busy || q.hinted ? { disabled: "" } : {}), onclick: () => act("hint") }, "Give me a hint"), "A nudge. The question then counts as partly answered at best."),
      tip(h("button", { ...(busy ? { disabled: "" } : {}), onclick: () => act("skip") }, "Skip"), "Shows a strong answer and counts as missed.")),
      ...(view.error ? [h("p", { class: "bad" }, view.error)] : []));
    if (!busy) setTimeout(() => box.focus(), 0);
  }
  api(base || `/interview?exercise_id=${id}&part=${part}`).then((v) => { view = v; draw(); }).catch((e) => el.replaceChildren(h("p", { class: "bad" }, e.message)));
  draw();
  return el;
}

// What if: a change is made to the code and the learner says what happens. The server runs the change to know.
function whatIfPanel(info, id, afterChange, locked) {
  const el = h("div", { class: "whatif" });
  const LABELS = { pass: "The tests still pass", fail: "The tests fail", same: "Same output", different: "Different output", crash: "It crashes" };
  function draw(state, results) {
    const picks = state.questions.map(() => null);
    el.replaceChildren();
    if (state.ok) { el.append(h("p", { class: "ok" }, "✓ What if: done.")); return; }
    el.append(h("p", { class: "muted" }, "What happens after this change? Hover a question to see its line in the code (click to keep it). The app really runs each change to find out."));
    const boxes = state.questions.map((q, i) => pointable(h("div", { class: "review" }, h("p", {}, h("strong", {}, `${i + 1}. `), md(q.change)),
      h("div", {}, ...state.choices.map((c) => h("label", { style: "margin-right:1rem" },
        h("input", { type: "radio", name: `w${id}${i}`, onchange: () => { picks[i] = c; } }), " " + LABELS[c])))), q.change));
    const note = h("div"), bar = h("div", { class: "bar" });
    const check = h("button", { class: "primary", onclick: async (e) => {
      if (picks.includes(null)) { note.replaceChildren(h("p", { class: "bad" }, "Answer every question.")); return; }
      e.target.disabled = true;
      try {
        const r = await api("/whatif/answer", { exercise_id: id, answers: picks });
        r.results.forEach((res, i) => {
          boxes[i].append(h("p", { class: res.correct ? "ok" : "bad" },
            (res.correct ? "✓ " : `✗ it was: ${LABELS[res.answer]}. `) + (res.result || "")));
          if (ASK) boxes[i].append(h("button", { class: "ask", onclick: () => ASK(
            `A What if question: ${state.questions[i].change}\nI answered "${LABELS[picks[i]]}". The right answer is "${LABELS[res.answer]}". ` +
            `The explanation I was shown: ${res.result || "(none)"}\nI do not fully understand. Please explain it in more detail, with a small example if that helps. Do not write the solution.`) },
            "Ask the assistant about this"));
        });
        boxes.forEach((b) => b.querySelectorAll("input").forEach((x) => { x.disabled = true; }));
        // the answers stay on screen until the learner moves on
        if (r.ok) {
          note.replaceChildren(h("p", { class: "ok" }, "✓ All right."));
          bar.replaceChildren(h("button", { class: "primary", onclick: () => { afterChange(r); draw(r.whatif); } }, "Continue"));
        } else {
          note.replaceChildren(h("p", {}, "Not all right. Read the explanations above, then go on with new questions."));
          bar.replaceChildren(h("button", { class: "primary", onclick: () => draw(r.whatif) }, "Next questions"));
          afterChange(r);
        }
      } catch (err) { note.replaceChildren(h("p", { class: "bad" }, err.message)); e.target.disabled = false; }
    } }, "Check my answers");
    bar.append(check);
    el.append(...boxes, bar, note);
  }
  draw(info);
  return el;
}

// Reading exercises: What if rounds, then (level 2) one sentence on the trap or (level 3) a fix and an explanation.
function readView(ex, id, afterChange) {
  const whatSlot = h("div"), outBox = h("pre", { class: "out", hidden: "" }), later = h("div");
  const showOut = (t) => { outBox.hidden = false; outBox.textContent = "What the original prints:\n" + t; };
  if (ex.expected) showOut(ex.expected);
  const code = paneEditor("python", ex.snippet, true);
  CODE.cm = code.cm; CODE.mainTab = "Code";
  CODE.tab("Code", [code.holder, outBox]);
  const written = ex.level >= 2 ? h("div", {}, h("h2", {}, ex.level === 2 ? "2. Name the trap" : "3. Explain it"),
    interviewPanel(ex, id, "main", { placeholder: ex.level === 2 ? "One or two sentences: what is the trap, and what does it cause?" : undefined }, (r) => afterChange(r.status))) : null;
  const fixMsg = h("div"), fixOut = h("pre", { class: "out" });
  let fixEd = null, fixDone = !!ex.status.fix;
  const fix = ex.level >= 3 ? h("div", {}, h("h2", {}, "2. Fix it"), md(ex.fix),
    h("p", { class: "muted" }, "Edit the code in the Fix it tab on the left, then press Run and check there."),
    h("button", { onclick: () => CODE.show("Fix it") }, "Open the Fix it tab"), fixMsg) : null;
  function openLater() {
    later.replaceChildren(...(fix && !fixDone ? [fix, h("p", { class: "muted" }, "3. Explain it unlocks once your fix prints the target.")] : [fix, written].filter(Boolean)));  // level 3: the explanation comes after the fix
    if (fix && !fixEd) {
      fixEd = paneEditor("python", ex.snippet);
      CODE.tab("Fix it", [fixEd.holder, h("div", { class: "bar" }, h("button", { class: "primary", onclick: async () => {
        const r = await api("/fix", { exercise_id: id, code: fixEd.cm.getValue() });
        fixOut.textContent = r.output;
        const verdict = h("p", { class: r.passed ? "ok" : "bad" }, r.passed ? "✓ It prints the target." : "✗ Not the target output yet.");
        fixMsg.replaceChildren(verdict.cloneNode(true));
        fixOut.prepend((r.passed ? "✓ It prints the target.\n\n" : "✗ Not the target output yet.\n\n"));
        afterChange(r.status);
        if (r.passed && !fixDone) { fixDone = true; openLater(); }
      } }, "Run and check")), fixOut], false);
    }
  }
  main.append(h("h2", {}, "1. What if?"), whatSlot, later);
  function wire(info) {
    whatSlot.replaceChildren(whatIfPanel(info, id, (r) => { afterChange(r.status); if (r.ok) { api(`/exercise/${id}`).then((x) => x.expected && showOut(x.expected)); openLater(); } }));
  }
  api("/whatif/start", { exercise_id: id }).then((r) => { wire(r.whatif); if (r.whatif.ok) openLater(); });
}

function triageView(ex, id, afterChange) {
  const picks = ex.proposals.map(() => null);
  const out = h("div");
  const boxes = ex.proposals.map((p, i) => h("div", { class: "review" }, h("p", {}, h("strong", {}, `${i + 1}. ${p.title}`)), h("pre", {}, p.code),
    h("div", {}, ...["accept", "reject"].map((c) => h("label", { style: "margin-right:1rem" },
      h("input", { type: "radio", name: `p${i}`, onchange: () => { picks[i] = c; } }), " " + c))),
    DEV && p.correct ? h("p", { class: "ok" }, `Right call: ${p.correct}. ${p.why}`) : null));
  main.append(...boxes, h("div", { class: "bar" }, h("button", { class: "primary", onclick: async (e) => {
    if (picks.includes(null)) { out.replaceChildren(h("p", { class: "bad" }, "Decide on every change.")); return; }
    e.target.disabled = true;
    try {
      const r = await api("/triage", { exercise_id: id, decisions: picks.map((choice) => ({ choice })) });
      r.results.forEach((res, i) => {
        boxes[i].append(h("p", { class: res.correct ? "ok" : "bad" }, (res.correct ? "✓ " : `✗ the right call was ${res.key}. `) + res.why));
        if (!res.correct && ASK) boxes[i].append(h("button", { class: "ask", onclick: () => ASK(
          `A review exercise: ${ex.proposals[i].title}\n${ex.proposals[i].code}\nI chose "${picks[i]}" but the right call is "${res.key}" because: ${res.why}\nPlease explain the reasoning in more detail, without writing code for me.`) }, "Ask the assistant about this"));
      });
      out.replaceChildren(h("p", {}, `${r.correct}/${r.total} right. ` + (r.passed ? "Passed." : "Not yet: read the reasons above, then retry.")));
      afterChange(r.status);
    } catch (err) { out.replaceChildren(h("p", { class: "bad" }, err.message)); }
    e.target.disabled = false;
  } }, "Submit decisions")), out);
}

// name-the-bug box: shown once the learner's fix passes
function bugPanel(ex, id, afterChange) {
  return h("div", { class: "notice" }, h("strong", {}, "Name the bug. "), "Once the tests pass, say what was wrong, as you would tell a teammate.",
    interviewPanel(ex, id, "bug", { hideQuestion: false, placeholder: "The bug, where it was, and what it caused. One or two sentences." }, () => afterChange()));
}

// The control check after a core build passes: an interviewer asks about your own code (2 questions at level 1, 3 above),
// then levels 2 and 3 add a change by hand. The assistant is locked until it is done.
function controlPanel(ex, id, ctx, afterChange) {
  const el = h("div", { class: "notice" });
  const level = ex.control.level;
  async function call(path, body) { const r = await api(path, { exercise_id: id, ...body }); if (r.status) afterChange(r.status); if (ctx.assistantEl) ctx.assistantEl.refresh(); return r; }
  let last = "";
  const INTRO = { 1: "Show that you understand your code: an interviewer asks two questions about it.",
    2: "Show that you control your code: an interviewer asks three questions about it, then you make one small change by hand.",
    3: "Show that you control your code: an interviewer asks three questions about it, then you make one small change by hand." };
  let changeEd = null;
  const changeOut = h("pre", { class: "out" }), changeMsg = h("div");
  function changeBox(info) {
    const first = !changeEd;
    if (first) {
      changeEd = paneEditor(ex.kind, last);
      changeEd.cm.on("change", () => { last = changeEd.cm.getValue(); });
    }
    CODE.tab("Change by hand", [changeEd.holder, h("div", { class: "bar" }, h("button", { class: "primary", onclick: async () => {
      const r = await call("/control/change", { code: changeEd.cm.getValue() }); results(changeOut, r);
      changeMsg.replaceChildren(h("p", { class: r.passed ? "ok" : "bad" }, r.passed ? "✓ The change tests pass." : "✗ The change tests fail. See the output on the left."));
      draw(r.control, changeEd.cm.getValue());
    } }, "Run the change tests"), h("span", { class: "muted" }, "The assistant is locked until this is done.")), changeOut], first && !info.b_ok);
    return [h("h3", {}, "2. Make this change by hand"), md(info.change),
      info.b_ok ? h("p", { class: "ok" }, "✓ Done.") : h("p", { class: "muted" }, "Edit your code in the Change by hand tab on the left and run the change tests there."),
      h("button", { onclick: () => CODE.show("Change by hand") }, "Open the Change by hand tab"), changeMsg];
  }
  function draw(info, code) {
    if (code) last = code;
    el.replaceChildren(h("strong", {}, "Control check. "));
    if (info.complete) { el.append(h("span", { class: "ok" }, "✓ Done.")); return; }
    if (!info.started) {
      const startBtn = h("button", { class: "primary", onclick: async () => {
        const r = await call("/control/start", {}); draw(r.control, r.code);
      } }, "Start control check");
      if (!info.ready) startBtn.setAttribute("disabled", "");
      if (DEV && info.change) el.append(h("p", { class: "muted" }, "Dev mode: the change you would be asked to make is"), md(info.change));
      el.append(INTRO[level], h("div", { class: "bar" }, startBtn, info.ready ? null : h("span", { class: "muted" }, "Pass the tests first.")));
      return;
    }
    el.append(h("h3", {}, "1. The interviewer's questions"),
      info.a_ok && !info.asked ? h("p", { class: "ok" }, "✓ Done (credit from an earlier check).") : interviewPanel(ex, id, "defend", {}, (r) => { afterChange(r.status); if (ctx.assistantEl) ctx.assistantEl.refresh(); if (r.done) draw(r.control); }));
    if (level >= 2 && info.a_ok) el.append(...changeBox(info));
  }
  (async () => {
    const info = ex.control;
    if (info.started && !info.complete) { const r = await api("/control/start", { exercise_id: id }); draw(r.control, r.code); }
    else draw(info, "");
  })();
  el.redraw = async () => { const fresh = (await api(`/exercise/${id}`)).control; if (!fresh.started || fresh.complete) draw(fresh, ""); };
  return el;
}

// An extra (not core) build where the assistant wrote code: the interviewer's questions show the learner understood it.
function assistDefend(ex, id, afterChange) {
  const el = h("div", { class: "notice" });
  async function open() {
    el.replaceChildren(h("strong", {}, "Interviewer. "), "The assistant wrote code for this exercise, so it only counts once you show you understand it.",
      interviewPanel(ex, id, "defend", {}, (x) => afterChange(x.status)));
  }
  el.redraw = (st) => {
    if (DEV || !st.assisted || st.explain === true) { el.replaceChildren(); return; }
    if (el.querySelector(".interview")) return;
    el.replaceChildren(h("strong", {}, "Interviewer. "), "The assistant wrote code for this exercise, so it only counts once you show you understand it. ",
      h("button", { class: "primary", ...(st.tests ? {} : { disabled: "" }), onclick: open }, "Start"),
      st.tests ? null : h("span", { class: "muted" }, " Pass the tests first."));
  };
  return el;
}

async function exView(id, mode = "blank") {
  LAST_ST = null;
  const ex = await api(`/exercise/${id}?mode=${mode}`);
  const coded = ex.modes.length > 0;
  const back = h("p", {}, h("a", { href: `#/step/${ex.step_id}` }, "← Back to the step"));
  const split = ex.kind === "read" || coded || (ex.kind === "triage" && !!ex.snippet);
  let work = null;
  if (split) { work = splitLayout(); main = h("div", { class: "task-tab" }); }
  main.append(back, h("h1", {}, ex.title, " ", kindBadge(ex.kind)));
  const ctx = { getCode: () => "", getOutput: () => "", getLine: () => "", onAssisted: () => {}, grade: ex.grade_prompts };
  const statusEl = h("span", {});
  let applyStatus = (st) => { statusEl.replaceChildren(statusLine(st, ex.kind)); };
  const refreshStatus = async () => applyStatus((await api(`/exercise/${id}?mode=${mode}`)).status);
  const after = (st) => { if (st) applyStatus(st); else refreshStatus(); };
  ctx.onGraded = refreshStatus;
  const helpTabs = helpSidebar(ex, ctx, !split);
  if (split) {
    workTabs(work, [{ id: "task", label: "Task", el: main }, ...helpTabs]);
    ASK = (text) => { work.showTab("assistant"); ctx.assistantEl.ask(text); };
  } else if (ctx.assistantEl) ASK = (text) => { setHelpOpen(true); sidebarShow("assistant"); ctx.assistantEl.ask(text); };
  if (ex.kind === "quiz") { main.append(md(ex.prompt)); return quizView(ex); }
  if (split) {  // the task text folds away once read, so the questions sit next to the code
    const key = `fold:${id}`;
    let folded = false;
    try { folded = localStorage.getItem(key) === "1"; } catch (e) { /* default open */ }
    const task = h("details", { class: "task-text", ...(folded ? {} : { open: "" }) }, h("summary", {}, "The task"), md(ex.prompt));
    task.addEventListener("toggle", () => { try { localStorage.setItem(key, task.open ? "0" : "1"); } catch (e) { /* not remembered */ } });
    main.append(task);
  } else main.append(md(ex.prompt));
  if (ex.schema) main.append(h("details", {}, h("summary", {}, "Tables"), h("pre", {}, ex.schema)));
  if (ex.docs) main.append(h("details", split ? {} : { open: "" }, h("summary", {}, "Documentation (you may consult it, like in the interview)"), md(ex.docs)));
  const progress = DEV ? h("span") : h("div", { class: "bar" }, h("span", { class: "muted" }, "Progress (hover a tick):"), statusEl);
  applyStatus(ex.status);

  const extras = h("div");
  const nextSlot = h("div");
  nextSlot.replaceChildren(nextBar(ex, false));
  const refreshExtras = async () => extras.replaceChildren(extrasPanel(await api(`/exercise/${id}?mode=${mode}`)));
  refreshExtras();

  const finished = async (st) => {
    const now = st || (await api(`/exercise/${id}`)).status;
    applyStatus(now); refreshExtras(); nextSlot.replaceChildren(nextBar(ex, now.done));
  };
  if (ex.kind === "read") {
    ctx.getCode = () => ex.snippet;
    main.append(progress);
    readView(ex, id, finished);
    main.append(nextSlot, extras);
    return;
  }
  if (ex.kind === "triage") {
    if (split) { const c = paneEditor("python", ex.snippet, true); CODE.cm = c.cm; CODE.mainTab = "Script"; CODE.tab("Script", [c.holder]); }
    main.append(progress);
    triageView(ex, id, finished);
    main.append(nextSlot, extras);
    return;
  }
  if (!coded) {  // open, explain and prompt exercises: an exchange with the interviewer
    main.append(progress, interviewPanel(ex, id, "main", { hideQuestion: true,
      placeholder: ex.kind === "prompt" ? "Write the prompt you would give the assistant." : undefined },
      (r) => { after(r.status); if (r.done) { refreshExtras(); nextSlot.replaceChildren(nextBar(ex, r.passed)); } }), nextSlot, extras);
    return;
  }

  const assistWhat = !ex.control && (ex.kind === "python" || ex.kind === "sql") ? assistDefend(ex, id, after) : null;
  applyStatus = (st) => {
    statusEl.replaceChildren(statusLine(st, ex.kind));
    if (assistWhat) assistWhat.redraw(st);
    if (st.tests && bugSlot && ex.name_bug && !bugSlot.firstChild) bugSlot.append(bugPanel(ex, id, refreshStatus));
    if (controlEl && st.tests) controlEl.redraw();
  };
  const clock = h("span", { class: "timer" });
  const bugSlot = h("div");
  const controlEl = ex.control ? controlPanel(ex, id, ctx, after) : null;
  const challenge = mode === "challenge";
  const modeBar = h("div", { class: "bar" },
    tip(h("button", { onclick: () => render(() => exView(id, challenge ? "blank" : "challenge")) },
      challenge ? "Back to the starter code" : "Challenge: empty editor"),
      "Optional hard mode: start from an empty editor. It counts like any pass but never blocks you."),
    tip(clock, "Elapsed time. There is no limit."),
    ex.plan_required ? tip(h("span", { class: "chip todo" }, `plan: ${ex.plan_required}+ comment lines`),
      "Write your plan as # comment lines in the editor first. Submit is refused without it.") : null,
    ex.assistant === "off" ? tip(h("span", { class: "chip todo" }, "assistant off"), "Fix this one yourself.") : null);
  main.append(modeBar, progress);

  const out = h("pre", { class: "out" });
  let cm = null, elapsed = () => 0;
  ctx.getCode = () => (cm ? cm.getValue() : "");
  ctx.getOutput = () => out.textContent;
  ctx.getLine = () => (cm ? cm.getLine(cm.getCursor().line).trim() : "");
  ctx.onAssisted = refreshStatus;
  applyStatus(ex.status);

  const draftKey = `draft:${id}:${mode}`;
  const readDraft = () => { try { return localStorage.getItem(draftKey); } catch (e) { return null; } };
  const writeDraft = (v) => { try { if (v === null) localStorage.removeItem(draftKey); else localStorage.setItem(draftKey, v); } catch (e) { /* drafts are a convenience only */ } };
  const saved = readDraft();
  const ed = paneEditor(ex.kind, saved === null ? ex.code : saved);
  cm = ed.cm;
  CODE.cm = cm; CODE.mainTab = "Your code";
  cm.on("change", () => writeDraft(cm.getValue()));
  setTimeout(() => cm.refresh(), 0); // an editor built before it is on the page draws blank until refreshed
  elapsed = startTimer(clock, 0);

  CODE.tab("Your code", [ed.holder, h("div", { class: "bar" },
    tip(h("button", { onclick: async () => cm && results(out, await api("/run", { exercise_id: id, code: cm.getValue() }), "run") },
      "Run"), "Runs your code as a script so you can try it with print(...). Nothing is recorded. Submit runs the hidden tests."),
    tip(h("button", { onclick: () => {
      if (!cm) return;
      if (cm.getValue() !== ex.code && !confirm("Replace your code with the starter?")) return;
      cm.setValue(ex.code); writeDraft(null); out.textContent = "";
    } }, "Reset code"), "Put the editor back to how this exercise started. Your typed code is replaced."),
    tip(h("button", { class: "primary", onclick: async () => {
      if (!cm) return;
      const r = await api("/submit", { exercise_id: id, code: cm.getValue(), mode, duration_s: elapsed() });
      results(out, r);
      applyStatus(r.status);
      if (r.passed) { refreshExtras(); nextSlot.replaceChildren(nextBar(ex, true)); }
    } }, "Submit"), "Run the hidden tests and record the attempt. A pass counts toward the step.")), out]);
  main.append(nextSlot, bugSlot, ...[controlEl, assistWhat].filter(Boolean), extras);  // append(null) prints "null"
  if (ex.status.tests && ex.name_bug) bugSlot.append(bugPanel(ex, id, refreshStatus));
}

async function cardsView() {
  const due = await api("/cards/due");
  main.append(h("h1", {}, "Warm-up cards"),
    h("p", { class: "muted" }, "Look at the card, say or type your answer, then press Flip to check. Cards you miss come back today; cards you get right come back after 1, 2, 4, 8, then 16 days."));
  if (!due.length) { main.append(h("p", {}, "Nothing due. Come back tomorrow.")); return; }
  const card = due[0];
  const back = h("pre", { hidden: "" }, card.back);
  const grade = async (correct) => { await api("/cards/grade", { card_id: card.id, correct }); route(); };
  const buttons = h("div", { class: "bar", hidden: "" },
    h("button", { onclick: () => grade(true) }, "Got it"),
    h("button", { onclick: () => grade(false) }, "Missed it"));
  main.append(h("p", { class: "muted" }, `${due.length} due`), md(card.front),
    h("textarea", { placeholder: "Your answer (optional), then flip." }),
    h("div", { class: "bar" }, h("button", { class: "primary", onclick: () => { back.hidden = false; buttons.hidden = false; } }, "Flip")),
    back, buttons);
}

async function mockView() {
  main.append(h("h1", {}, "Mock round"),
    h("p", {}, "Two Python tasks with the assistant on and the documentation open, 35 minutes. Then the interviewer asks about two lines of your own code and three follow-up questions, with your code still on screen. The clock starts when you press Start. Score out of 100: hidden tests 35%, reviews and answers 25%, finishing in time 10%, small asks 10%, running code before accepting the assistant's code 10%, explaining your lines 10%."));
  main.append(h("button", { class: "primary", onclick: async () => {
    const m = await api("/mock/start", {});
    const scope = `mock:${m.mock_id}`;
    const work = splitLayout();
    main = h("div", { class: "task-tab" });
    const clock = h("span", { class: "timer" });
    const elapsed = startTimer(clock, m.time_limit_s);
    const editors = m.tasks.map((t, i) => {
      const ed = paneEditor("python", t.code), out = h("pre", { class: "out" });
      CODE.tab(`Task ${i + 1}`, [ed.holder, h("div", { class: "bar" }, h("button", { onclick: async () =>
        results(out, await api("/run", { exercise_id: t.id, code: ed.cm.getValue(), scope }), "run") }, "Run")), out], i === 0);
      return ed.cm;
    });
    CODE.cm = editors[0]; CODE.mainTab = "Task 1"; CODE.editors = editors;
    const finish = h("button", { class: "primary", onclick: async (e) => {
      e.target.disabled = true;
      const r = await api(`/mock/${m.mock_id}/submit`, { codes: editors.map((x) => x.getValue()), duration_s: elapsed() });
      clearInterval(tick);
      editors.forEach((x) => x.setOption("readOnly", true));
      const scoreSlot = h("div");
      const passed = r.results.map((res, i) => `Task ${i + 1}: ${res.tests.filter((x) => x.passed).length}/${res.tests.length} hidden tests`).join(", ");
      workTabs(work, [{ id: "talk", label: "Follow-ups", el: h("div", {}, h("h1", {}, "Follow-up questions"), h("p", { class: "muted" }, passed + ". Your code stays on the left."), scoreSlot,
        interviewPanel(null, null, "main", { mock: m.mock_id, hideResult: true }, (view) => {
          if (!view.done || !view.score) return;
          const sc = view.score, pc = (x) => Math.round(x * 100) + "%";
          scoreSlot.replaceChildren(h("div", { class: "notice" }, h("h2", {}, `Score: ${sc.total}/100`),
            h("p", {}, `Tests passed: ${pc(sc.pass_rate)}. Reviews and answers: ${sc.review_avg.toFixed(1)}/5. ${sc.in_time ? "Inside" : "Over"} the time limit. ` +
              `Small asks: ${pc(sc.asks)}. Ran code before accepting: ${pc(sc.ran)}. Line explanations: ${pc(sc.lines)}. ` +
              (view.readiness === null ? "" : `Readiness estimate: ${view.readiness}/100.`)),
            ...view.reviews.map((rev) => reviewBox(rev, null))));
        })) }]);
    } }, "Finish coding");
    main.append(h("div", { class: "bar" }, h("strong", {}, "Mock round"), clock, finish));
    m.tasks.forEach((t, i) => main.append(h("h2", {}, `Task ${i + 1}: ${t.title}`), md(t.prompt),
      t.docs ? h("details", {}, h("summary", {}, "Documentation"), md(t.docs)) : null));
    workTabs(work, [{ id: "tasks", label: "Tasks", el: main },
      { id: "assistant", label: "Assistant", el: assistantPanel(scope, {
        getCode: () => editors.map((e, i) => `# TASK ${i + 1}\n${e.getValue()}`).join("\n\n"), getOutput: () => "",
        getLine: () => { const e = editors.find((x) => x.hasFocus()) || editors[0]; return e.getLine(e.getCursor().line).trim(); },
        onAssisted: () => {}, grade: true }) }]);
  } }, "Start"));
}

async function render(view) {
  clearInterval(tick);
  hideHelp();
  clearPoint();
  CODE = null;
  ASK = null;
  main = mainEl;
  mainEl.className = "";
  mainEl.replaceChildren();
  try { await view(); } catch (e) { main.append(h("pre", { class: "bad" }, String(e))); }
}

function route() {
  const [, name, id] = location.hash.split("/");
  const section = name === "step" || name === "ex" ? "" : (name || "");
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.route === section));
  if (name === "step") render(() => stepView(id));
  else if (name === "ex") render(() => exView(id));
  else if (name === "cards") render(cardsView);
  else if (name === "mock") render(mockView);
  else if (name === "kb") render(() => kbView(id));
  else render(journeyView);
}

fetch("/api/version").then((r) => r.json()).then((v) => {
  const el = document.getElementById("version");
  el.textContent = "version " + v.version;
  el.title = "Running from " + v.path;
}).catch(() => {});

async function setupProvider() {
  const sel = document.getElementById("provider");
  const draw = (s) => {
    sel.replaceChildren(...s.providers.map((p) => h("option",
      { value: p.id, ...(p.configured ? {} : { disabled: "" }), ...(p.id === s.provider ? { selected: "" } : {}) },
      `${p.label} · ${p.model}${p.configured ? "" : " (no key in .env)"}`)));
  };
  try {
    draw(await api("/settings"));
    sel.addEventListener("change", async () => {
      try { draw(await api("/settings", { provider: sel.value })); }
      catch (e) { alert(e.message); draw(await api("/settings")); }
    });
  } catch (e) { sel.parentElement.hidden = true; }
}
setupProvider();

document.getElementById("theme-toggle").addEventListener("click", () => {
  const root = document.documentElement;
  const dark = root.getAttribute("data-theme") === "dark" ||
    (!root.getAttribute("data-theme") && matchMedia("(prefers-color-scheme: dark)").matches);
  const next = dark ? "light" : "dark";
  root.setAttribute("data-theme", next);
  try { localStorage.setItem("theme", next); } catch (e) { /* not remembered in private mode */ }
});

const devBtn = document.getElementById("dev-toggle");
function drawDev(state) {
  DEV = state.dev;
  document.body.classList.toggle("dev", DEV);
  devBtn.classList.toggle("active", DEV);
  devBtn.textContent = DEV ? "Dev: on" : "Dev";
  devBtn.disabled = state.forced;
  devBtn.title = state.forced ? "Dev mode is forced on by GYM_DEV=1" : "Dev mode: open every step, show all answers, hide progress";
}
devBtn.addEventListener("click", async () => { drawDev(await api("/dev", { dev: !DEV })); route(); });

window.addEventListener("hashchange", route);
api("/dev").then(drawDev).catch(() => {}).finally(route);
