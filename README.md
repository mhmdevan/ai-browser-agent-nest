# AI Browser Agent – Autonomous Web Automation with NestJS, Playwright & OpenAI

> Autonomous AI agent that controls a real browser to solve multi‑step tasks without hard‑coded flows or selectors.

---

## 1. Problem & Goals

This project implements a **browser‑driving AI agent** similar in spirit to Anthropic’s Claude Browser and Chrome assistant.  
The goal is to let a user describe a high‑level task in natural language (e.g. _“Clean up spam in my inbox”_, _“Find AI‑engineer jobs on hh.ru and apply”_), and then watch an autonomous agent:

- open a real browser,
- explore the page,
- reason step‑by‑step using an LLM,
- choose actions (navigation, clicks, form filling, scrolling),
- stop only when the task is done or it needs extra input from the user.

The focus of this solution is **architecture, autonomy and safety**, not a set of hand‑crafted scripts for specific sites.

---

## 2. High‑Level Overview

At a high level, the system consists of:

- A **NestJS HTTP API** exposing endpoints to:
  - start a new agent task,
  - continue a task when the agent asks the user a question,
  - optionally run a one‑shot helper endpoint for quick local testing.
- An **Agent loop** implementing a ReAct‑style pattern:
  - observe page → reason → choose a tool → execute → observe → repeat.
- A **Browser controller** built on top of **Playwright**, responsible for:
  - launching Chromium,
  - navigating, clicking, typing, scrolling and waiting,
  - building structured snapshots of the current page.
- An **LLM client** (OpenAI) that:
  - receives the goal, page snapshot and short history,
  - responds with a “thought” and a JSON tool call.
- A **Task store & context manager** that:
  - keeps track of multi‑step tasks,
  - supports pausing on `ASK_USER` and resuming after the user answers,
  - manages a compact textual summary of previous steps.

The result is an **autonomous, inspectable agent**: every step has a thought, chosen tool and observation in the history, which is returned from the API and visible in logs.

---

## 3. Features vs. Assignment Requirements

This section maps the implementation directly to the original test assignment requirements.

### ✅ Browser automation

- Uses **Playwright** (`BrowserService`) to:
  - launch Chromium (headless or visible),
  - open pages via `navigate(url)`,
  - click arbitrary elements via dynamically generated element IDs,
  - type into inputs,
  - scroll and wait.
- Extracts a **generic DOM snapshot**:
  - page URL & title,
  - a concise sample of visible text,
  - a list of “actionable” elements (buttons, links, inputs, etc.) with:
    - internal ID (`el_1`, `el_2`, …),
    - tag,
    - visible text (truncated),
    - `href`, `role`, `type`, `name`, `aria-label` where available.
- Maintains a mapping `window.__AGENT_ELEMENTS__` so that the agent can later refer to any element by its internal ID instead of a hard‑coded selector.

> There are **no hard‑coded selectors or URL paths** for Yandex Mail, hh.ru, food delivery services, etc.  
> The agent always reasons from the actual snapshot of the current page.

### ✅ Autonomous AI agent

- The **Agent loop** (`AgentService`) orchestrates:
  - getting a page snapshot,
  - asking the LLM for the next action,
  - executing the tool,
  - recording the event in state.
- The agent stops when:
  - the model calls `FINISH`, or
  - it triggers `ASK_USER` and needs user input, or
  - `maxSteps` is reached (safety limit).

The model is not following a pre‑recorded script; it is free to:

- navigate to a search engine,
- search for relevant sites,
- follow links,
- explore menus,
- backtrack and adjust.

### ✅ Context management

- `AgentState` contains:
  - the original user goal,
  - current step number,
  - `events[]` – each with thought, toolCall and resultSummary,
  - a flag `isFinished`.
- `ContextManager`:
  - appends events,
  - trims history to a bounded size (e.g. last 40 events).
- The LLM receives:
  - the user goal,
  - the current page snapshot,
  - a **compact textual summary** of recent events, not the whole raw log.

This keeps prompts bounded while preserving enough context for reasoning.

### ✅ Advanced pattern: ReAct + tool DSL

The system uses a **ReAct‑style loop** with a JSON “tool DSL” instead of ad‑hoc strings:

- The LLM is instructed with a system prompt that:
  - describes the available tools,
  - instructs it to work in “Thought → Tool → Observation” cycles,
  - enforces a strict JSON format for output.
- Tools are simple and generic:
  - `READ_PAGE`, `NAVIGATE`, `CLICK`, `TYPE`, `SCROLL`, `WAIT`, `ASK_USER`, `FINISH`.
- The LLM response is always expected to be:

```json
{
  "thought": "short reasoning",
  "tool": "TOOL_NAME",
  "args": { ... }
}
```

This pattern is **provider‑agnostic**: the same Agent could run on OpenAI, Anthropic or any other LLM that can follow such instructions.

---

## 4. Architecture

### 4.1 Module structure

The project follows a clean, modular NestJS architecture:

- **`AppModule`**  
  Root module, wires everything together.

- **`ConfigModule` / `AppConfigService`**  
  Loads essential configuration (API keys, model, step limits, headless mode).

- **`BrowserModule` / `BrowserService`**  
  Wraps Playwright:
  - handles browser lifecycle,
  - exposes navigation & interaction methods,
  - builds `PageSnapshot` for the agent.

- **`LlmModule` / `LlmService`**  
  Wraps the OpenAI client:
  - constructs prompts,
  - passes goal + page + history,
  - parses the JSON tool call from model output.

- **`AgentModule`** with:
  - `AgentService`: core agent loop and tool execution,
  - `AgentTaskStore`: in‑memory storage for multi‑step tasks,
  - `ContextManager`: trims and maintains event history,
  - `AgentController`: HTTP API for starting & resuming tasks.

### 4.2 Data model

Core types in `src/agent/agent.types.ts`:

- `AgentState`
  - `goal` – original user task text,
  - `step` – current step number,
  - `events[]` – per‑step thoughts, tool calls and summaries,
  - `lastToolResult`,
  - `isFinished`.
- `AgentTask`
  - `id` – UUID,
  - `status` – `'running' | 'waiting_user' | 'finished'`,
  - `state` – current agent state,
  - `pendingUserQuestion` – question passed from `ASK_USER`, if any,
  - timestamps.

Tasks are stored in‑memory via `AgentTaskStore`. For a production system this could be swapped for Redis / Postgres with minimal changes.

### 4.3 Request Flow

#### 1) Start a task

`POST /api/agent/start`

- API receives a natural language `task` from user.
- `AgentService.startTask()`:
  - builds an initial `AgentState`,
  - enters `runLoop()` which:
    - repeatedly:
      - calls `BrowserService.snapshot()`,
      - calls `LlmService.decideNextAction(...)`,
      - executes the tool,
      - updates `AgentState` via `ContextManager`.
    - stops on:
      - `FINISH` → sets `isFinished = true`,
      - `ASK_USER` → records question,
      - step limit.
  - stores the resulting `AgentTask` in `AgentTaskStore`.
- Response includes:
  - `taskId`,
  - `status` (`finished` or `waiting_user`),
  - `pendingUserQuestion` (if any),
  - full `state` with step‑by‑step history.

#### 2) Answer a question (ASK_USER)

`POST /api/agent/answer`

- When the agent triggers `ASK_USER`, the user receives:
  - `taskId`,
  - `pendingUserQuestion`.
- The client can then send an answer:
  - `taskId` + `answer`.
- `AgentService.answerTask()`:
  - fetches the stored `AgentTask`,
  - verifies it is in `waiting_user` status,
  - appends a synthetic `AgentEvent` with `thought="USER_ANSWER"` and the answer in `resultSummary`,
  - resumes `runLoop()` with the updated `AgentState`.
- The loop once again runs until `FINISH`, another `ASK_USER` or the step limit.

This pattern implements exactly the behavior requested in the assignment:

> The agent works fully autonomously **until** it needs more information from the user, at which point it pauses and asks a question.

#### 3) One‑shot helper

`POST /api/agent/run` is a thin alias to `/agent/start`, provided for quick local testing (e.g. via Swagger) without worrying about multi‑step flows.

---

## 5. Browser Automation Strategy

Many automation solutions for specific sites rely on:

- hard‑coded URL patterns,
- fixed selectors (`a[data-qa='vacancy']`),
- brittle assumptions about layouts.

This project deliberately avoids such shortcuts.

### 5.1 Element discovery

For each page, the browser layer:

1. Queries the DOM for **generic clickable elements**:
   - `a[href]`,
   - `button`,
   - `[role='button']`,
   - `input[type='submit']`, `input[type='button']`.
2. Queries the DOM for **text inputs and textareas**:
   - `input[type='text']`, `input[type='email']`,
   - `textarea`,
   - `input:not([type])`.
3. Assigns each discovered element an internal ID (`el_1`, `el_2`, …).
4. Stores a mapping in `window.__AGENT_ELEMENTS__` so that only the internal ID is needed for future clicks/typing.
5. Builds a list of `ActionableElement` records with:
   - `id`, `tag`,
   - human‑readable `text` (innerText trimmed & truncated),
   - `href`, `role`, `type`, `name`, `ariaLabel`.

This gives the LLM a **semantic list of possible actions** (e.g. “button with text ‘Отправить’” or “link ‘Входящие’”) without exposing raw CSS/XPath selectors.

### 5.2 Readable page snapshot

In addition to the elements list, the snapshot includes:

- URL,
- title,
- `mainTextSample` – first few non‑empty lines of `document.body.innerText`.

This allows the model to understand **where it is**, even on unfamiliar sites:

- whether it is on a search results page,
- on a login form,
- inside inbox,
- on a vacancy page,
- on a checkout screen.

---

## 6. API Reference

Swagger UI is enabled and mounted at:

```text
http://localhost:3000/api/docs
```

### 6.1 `POST /api/agent/start`

Starts a new agent task.

#### Request

```json
{
  "task": "Прочитай последние 10 писем в яндекс почте и удали спам"
}
```

#### Response (shape)

```json
{
  "taskId": "uuid",
  "status": "waiting_user | finished | running",
  "pendingUserQuestion": "string or null",
  "state": {
    "goal": { "originalUserTask": "..." },
    "step": 5,
    "events": [
      {
        "step": 1,
        "thought": "string",
        "toolCall": "NAVIGATE {"url":"..."}",
        "resultSummary": "string"
      }
      // ...
    ],
    "isFinished": false
  }
}
```

### 6.2 `POST /api/agent/answer`

Resumes a task that previously requested user input via `ASK_USER`.

#### Request

```json
{
  "taskId": "uuid-from-start-response",
  "answer": "Адрес доставки: Москва, ..."
}
```

#### Response

Same shape as `/start`, with updated `status` and `state`.

### 6.3 `POST /api/agent/run`

Convenience endpoint identical to `/start` (returns `taskId` as well) for quick experiments.

---

## 7. Running Locally

### 7.1 Prerequisites

- Node.js >= 20
- `pnpm` (recommended) or `npm`
- Playwright browser binaries

### 7.2 Install dependencies

```bash
pnpm install
pnpm exec playwright install
```

### 7.3 Environment variables

Create a `.env` file:

```bash
OPENAI_API_KEY=sk-...
MODEL=gpt-4.1-mini
MAX_STEPS=40
HEADLESS=false   # set to true for CI / headless mode
PORT=3000
```

### 7.4 Start the server

```bash
pnpm start:dev
```

You should see log output like:

```text
AI Browser Agent API running on http://localhost:3000/api
Swagger UI: http://localhost:3000/api/docs
```

Open Swagger UI in the browser and use `/agent/start` or `/agent/run` to send tasks and watch the agent reasoning step‑by‑step.

---

## 8. Example Scenarios

These are example tasks aligned with the assignment.  
The agent uses only generic tools and DOM snapshots; there are **no scripts for specific sites**.

> **Note:** In all examples it is assumed that the user has already logged in to the relevant service in the browser profile.

### 8.1 Email spam cleanup (Yandex Mail)

User:

```text
Прочитай последние 10 писем в яндекс почте и удали спам
```

Typical agent behavior:

1. If not already on mail, navigate to Yandex Mail (via search or direct URL).
2. Use `READ_PAGE` to locate a link/button like “Входящие”.
3. Click the inbox link.
4. Iterate over the last 10 visible messages:
   - follow each row/link into the message view,
   - read the subject, sender and body sample,
   - decide if it looks like spam (newsletter, phishing, etc.),
   - go back and locate the appropriate “Delete” / “Spam” action via the elements list.
5. Apply deletion/spam markers only when the model is confident.
6. Call `FINISH` with a clear summary:
   - how many messages were checked,
   - how many were removed as spam,
   - examples of messages left untouched.

### 8.2 Food order (delivery service)

User:

```text
Закажи мне BBQ-бургер и картошку фри из того места, откуда я заказывал на прошлой неделе на сайте ...
```

Typical agent behavior:

1. Navigate to the specified food delivery service.
2. Use `READ_PAGE` to discover:
   - profile/account menu,
   - “История заказов” or similar.
3. Open the order history and identify the relevant restaurant/order from last week.
4. Either:
   - re‑order from history, or
   - navigate to the restaurant page and add equivalent items:
     - carefully distinguish similar menu items (different sizes / combos).
5. Proceed to checkout, but **do not confirm payment**:
   - stop on the final review page,
   - call `FINISH` with:
     - restaurant name,
     - selected items,
     - total price,
     - any missing information (e.g. delivery address) to be confirmed by the user.

If any critical information is missing (e.g. delivery address or phone), the agent can call `ASK_USER`:

```json
{
  "tool": "ASK_USER",
  "args": {
    "question": "На какой адрес нужно доставить заказ?"
  }
}
```

The task then pauses until the user answers via `/agent/answer`.

### 8.3 Job search on hh.ru

User:

```text
Найди 3 подходящие вакансии AI-инженера на hh.ru и откликнись на них
```

Typical agent behavior:

1. Navigate to `https://hh.ru` (directly or via search).
2. Use `READ_PAGE` to locate the search input and filters.
3. Use `TYPE` to enter `AI-инженер` and possibly refine by location/remote.
4. Scroll through results, open promising vacancies in turn:
   - use `READ_PAGE` inside each vacancy to get:
     - title,
     - company,
     - salary (if present),
     - requirements and responsibilities.
5. Compare vacancy requirements with user’s profile (fetched once via reading the user’s hh.ru profile page).
6. For the top 3 matches:
   - locate and click the “Откликнуться” / “Apply” button,
   - generate a job‑specific cover letter and type it into the application form,
   - submit the application (within safe limits).
7. Finish with a clear summary:
   - list of positions,
   - companies and links,
   - short justification for each match.

---

## 9. Testing

The project uses **Jest** for tests.

### 9.1 Unit tests

The most critical piece is the **AgentService**, which contains the agent loop and task lifecycle logic.

- `test/agent.service.spec.ts`:
  - uses a **mock BrowserService** (no real Playwright),
  - uses a **mock LlmService** with scripted tool responses,
  - uses real `AgentTaskStore` and `ContextManager`.

Covered scenarios:

1. **Immediate finish**

   - LLM returns a single `FINISH` tool call.
   - The agent loop runs once.
   - Task status becomes `finished`, `state.isFinished === true`.
   - A single event is recorded with a `FINISHED: ...` summary.

2. **ASK_USER + resume**

   - First, the LLM returns `ASK_USER` with a human question.
   - `/agent/start` stops with status `waiting_user` and exposes `pendingUserQuestion`.
   - `/agent/answer`:
     - injects a synthetic `USER_ANSWER` event into history,
     - runs another loop where the LLM now returns `FINISH`.
   - Final task status is `finished`,
   - history contains both the user answer and the final FINISH step.

This proves that the **pause/resume behavior** requested in the assignment is correctly implemented, without depending on a real LLM or browser.

### 9.2 Running tests

```bash
pnpm test
```

---

## 10. Design Decisions & Trade‑Offs

Some deliberate choices and their rationale:

### 10.1 Single browser instance & context

For the scope of this assignment, the application uses:

- one Playwright browser instance,
- one page shared by tasks.

Pros:

- simpler lifecycle management,
- easier to observe the agent in real time during demos.

Cons / future work:

- not suitable for multi‑tenant production use,
- would need per‑task browser contexts and proper session isolation.

### 10.2 In‑memory task storage

`AgentTaskStore` is implemented as an in‑memory map:

- perfectly adequate for:
  - local development,
  - single‑process demos,
  - unit tests.
- For a real system this can be replaced by:
  - Redis,
  - a database table,
  - or a dedicated state backend.

The rest of the code is structured so that replacing the store should be straightforward.

### 10.3 JSON tool DSL instead of formal function‑calling

Instead of binding tightly to a provider’s function‑calling format, the project uses a **simple JSON contract**:

- `thought: string`,
- `tool: string`,
- `args: object`.

This makes:

- prompts very transparent and debuggable,
- errors easy to handle (invalid JSON → fallback to `READ_PAGE`),
- migration to another provider trivial.

### 10.4 Context summarization via textual history

For simplicity and clarity, context management is implemented as:

- a fixed‑size window of recent events,
- a **compact textual summary** with lines like:

```text
#5 thought=... | tool=CLICK {...} | result=Clicked element el_3
```

Future improvements could include:

- LLM‑based summarization of long histories,
- structured memory for site‑specific knowledge learned on the fly,
- vector‑store indexing for cross‑task reuse.

---

## 11. Possible Extensions

Some natural next steps:

- **WebSocket / SSE streaming** of agent steps to a live UI:
  - great for debugging and demos,
  - avoids waiting for a large final response.
- **More robust element ranking**:
  - scoring elements by visibility, placement, semantic hints, etc.
- **Better robustness on dynamic UIs**:
  - handling infinite scroll,
  - detecting and closing popups and modals,
  - respecting cookie banners.
- **Authentication helpers**:
  - managing persistent login sessions securely,
  - optional scripted login flows per service (without hard‑coding core logic).

Even without these, the current implementation already demonstrates:

- autonomous reasoning,
- generic browser control,
- proper pause/resume behavior with `ASK_USER`,
- clean, testable architecture in NestJS.

---

## 12. Summary

This repository showcases an **end‑to‑end AI browser agent** that:

- adheres to the constraints of the assignment (no scripted flows, no site‑specific selectors),
- uses **NestJS** for clean modular structure,
- leverages **Playwright** for robust browser automation,
- uses an **LLM‑driven ReAct loop** with a small, well‑defined tool set,
- supports **multi‑step tasks with user interaction** (`ASK_USER` + resume),
- is **observable and testable** (Swagger API, structured history, unit tests).

It is intentionally kept focused on **core agent mechanics** rather than UI, to highlight architectural thinking, reasoning patterns and clean code rather than frontend polish.

---

## 13. License

```text
MIT License

Copyright (c) 2025 Mohammad Eslamnia
```
