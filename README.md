<div align="center">
  <img src="assets/logo.png" alt="AutoTab AI Logo" width="148" style="border-radius: 26px;" />

  # AutoTab AI

  ### *Smart AI & Rule-Based Tab Grouping, Duplicate Cleanup & Group History for Brave and Chrome*

  <p align="center"><b>Turn 50 chaotic browser tabs into clean, color-coded, named tab groups in one click—with local-first privacy, optional Gemini / OpenAI / Ollama AI classification, instant undo, and persistent group history.</b></p>

  <p align="center">
    <img src="https://img.shields.io/badge/Manifest-V3-0a0a0c?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Browsers-Brave_%7C_Chrome_%7C_Edge-fb542b?style=flat-square&logo=brave&logoColor=white" alt="Browsers" />
    <img src="https://img.shields.io/badge/JavaScript-Zero--Build_ES_Modules-f7df1e?style=flat-square&logo=javascript&logoColor=black" alt="Vanilla JS" />
    <img src="https://img.shields.io/badge/AI-Gemini_%7C_OpenAI_%7C_Ollama-4f70ff?style=flat-square&logo=google&logoColor=white" alt="Hybrid AI" />
    <img src="https://img.shields.io/badge/Privacy-100%25_Local--First-10b981?style=flat-square" alt="Privacy Local-First" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-009688.svg?style=flat-square" alt="MIT License" /></a>
  </p>

  <p align="center">
    <a href="#-live-demo">🎬 Live Demo</a> •
    <a href="#-key-features">✨ Key Features</a> •
    <a href="#-visual-showcase">📸 Visual Showcase</a> •
    <a href="#-ai-classification-modes">🧠 AI Modes</a> •
    <a href="#%EF%B8%8F-architecture">🏗️ Architecture</a> •
    <a href="#-quick-start">⚡ Quick Start</a> •
    <a href="#-keyboard-shortcuts">⌨️ Shortcuts</a>
  </p>
</div>

---

<p align="center">
  <img src="assets/social-card.png" alt="AutoTab AI Overview Banner" width="100%" />
</p>

---

## 🎬 Live Demo

<div align="center">
  <img src="assets/demo.gif" alt="AutoTab AI Live Demo — Close Duplicates, AI Tidy, Collapse & Group Management" width="100%" />
  <p><em>Closing 7 duplicate tabs, sorting 50 scattered tabs into 6 AI topic groups, collapsing the tab bar, and closing groups cleanly in one workflow.</em></p>
</div>

---

## 💡 Why AutoTab AI?

Modern browsing quickly spirals into dozens of unorganized tabs—emails mixed with GitHub pull requests, YouTube tutorials buried beside shopping carts, and three copies of the same documentation page draining RAM. Native browser tab groups help, yet organizing them manually every hour is tedious.

**AutoTab AI** solves tab overload with a two-button workflow backed by a hybrid classification engine: **Tidy Tabs** sorts open tabs into color-coded, named Chromium Tab Groups across **25+ built-in categories** (or semantic AI topics), while **Close Duplicates** safely strips duplicate URLs without touching pinned or audible tabs—and every action is backed by **Undo snapshots**, **Session workspaces**, and **Group History**.

---

## 📸 Visual Showcase

<div align="center">

| 📂 Instant Grouping & AI Attribution | 🧹 Memory Saver & AI Cleanup Hub |
| :---: | :---: |
| <img src="assets/screenshots/popup-groups.png" width="380" alt="Popup Groups & AI Telemetry" /> | <img src="assets/screenshots/popup-clean.png" width="380" alt="Clean Hub — AI Prompt Closer & Memory Sleep" /> |
| *Color-coded topic groups, per-group sleep/close actions, and instant Undo.* | *Sleep idle tabs in RAM, filter old tabs (`15m–7d`), or tell AI which tabs to close.* |

| 🕘 Persistent Group History | 🌙 Memory Saver Preferences |
| :---: | :---: |
| <img src="assets/screenshots/popup-history.png" width="380" alt="Popup Group History Tab" /> | <img src="assets/screenshots/options-memory.png" width="440" alt="Memory Saver & Auto-Sleep Settings" /> |
| *Tracks created, closed, ungrouped, and browser-deleted groups for restore.* | *Configure idle sleep timers, auto-sleep on group collapse, and protected sites.* |

| 🧠 Hybrid AI & Live Model Picker | 🏷️ 25 Categories & Custom Rule Tester |
| :---: | :---: |
| <img src="assets/screenshots/options-ai.png" width="440" alt="AI Classification Settings" /> | <img src="assets/screenshots/options-categories.png" width="440" alt="Categories and Live Rule Tester" /> |
| *Auto-fetches all live models from Gemini, OpenAI-compatible, or Ollama APIs.* | *Test any URL live, add domain/regex overrides, and customize group colors.* |

</div>

---

## ✨ Key Features

### 1. One-Click Tab Grouping (`Tidy Tabs`)
- **25 Built-In Categories:** Automatically classifies `Email`, `Docs & Office`, `AI & LLMs`, `Dev & Code`, `Messaging & Calls`, `Social`, `Video & Streaming`, `Music & Audio`, `News & Reading`, `Research & Reference`, `Shopping`, `Finance & Crypto`, `Design & Creative`, `Gaming`, `Learning & Courses`, `Productivity & Tasks`, `Cloud & Storage`, `Travel & Maps`, `Food & Recipes`, `Health & Fitness`, `Jobs & Career`, `Forums & Q&A`, `Security & Privacy`, `Browser & System`, and `Other`.
- **Collision-Free Group Placement:** Safely separates mixed groups and merges matching category groups without merging adjacent groups or moving pinned tabs.
- **Instant & Preview Modes:** Tidy immediately in one click, or toggle **Preview** to inspect grouped tabs before applying.

### 2. Safe Duplicate Tab Cleaner (`Close Duplicates`)
- **Three Canonical Matching Modes:** Exact URL (ignoring `#hash`), strict exact URL, or normalized URL (stripping `utm_*`, `fbclid`, `gclid`, and tracking query parameters).
- **Smart Keeper Priority:** Keeps your active, pinned, audible (playing video/audio), or most recently accessed tab, with selective checkboxes in the **Dupes** inspector.

### 3. Persistent Group History & One-Click Undo
- **Group History Tab:** Automatically logs groups **created** via Tidy Tabs, **closed** or **ungrouped** from the popup, and even groups **deleted directly inside Brave/Chrome's tab strip** (captured via a live shadow group cache before `chrome.tabGroups.onRemoved` clears their tabs).
- **Restore Anytime:** Reopen an entire historical group with its original name and color, or click a single tab inside any history entry to reopen just that page.
- **Multi-Step Undo Stack:** Instantly reverts tidying, duplicate closing (reopening closed tabs at their prior positions), ungrouping, sorting, or stale sweeping.

### 4. Active Tab Memory Saver (`chrome.tabs.discard`)
- **Zero-RAM Sleeping Tabs:** Uses Chromium's native `chrome.tabs.discard()` to freeze idle renderer processes and reclaim gigabytes of RAM while keeping every tab inside its colored group with its title and favicon intact.
- **Auto-Sleep & Collapse-to-Sleep:** Automatically sleeps tabs untouched past your configured timer (`30m` default, `10m–24h`) via `chrome.alarms`, sleeps groups the moment you collapse them, or sleeps any group/window in one click via per-group moon icons and the **Sleep** bar.
- **Safety Guardrails:** Strictly spares the active tab, pinned tabs, audio/video tabs, and customizable protected domains (e.g. `web.whatsapp.com`, `mail.google.com`, `meet.google.com`).

### 5. Natural-Language AI Tab Cleanup & Age Sweeper (`Clean`)
- **Tell AI What to Close:** Type instructions like *"close all tabs related to emulators or games"* or *"close old YouTube video tabs"* and inspect a pre-checked preview list with 1-line AI reasons before clicking **Close Matched** (works via Gemini/OpenAI/Ollama or smart local keyword matching).
- **One-Click Idle Age Sweeper:** Filter untouched tabs (`15m`, `1h`, `6h`, `1d`, `3d`, `7d`) with checkboxes to bulk-close, put to sleep, or archive into a collapsed `"Stale"` group—backed by strict **Undo** snapshots.
- **Session Snapshots & Quick Group Bar:** Save windows as named workspaces and run `Ungroup`, `Collapse`, `Expand`, `Sort`, or `Sleep` globally.

---

## 🧠 AI Classification Modes

AutoTab AI works **100% offline out of the box** and lets you pick how aggressively AI assists:

| Mode | How It Works | Best For |
| :--- | :--- | :--- |
| **Local Rules Only** | Instant domain, subdomain, URL path, and title keyword matching across 25 categories. | Zero network calls, instant offline tidying. |
| **Hybrid Fallback** | Runs fast local rules first; sends only unrecognized or ambiguous tabs to AI. | Balanced speed + handling niche or obscure sites. |
| **AI Deep Semantic** | Sends all unpinned tabs so AI reads page titles and splits broad sites (like YouTube or Reddit) by true topic. | Maximum semantic organization and topic precision. |

- **Supported Backends:** **Google Gemini API** (auto-fetches all live models via `v1beta/models`), **OpenAI / Groq / OpenRouter** (any OpenAI-compatible API), **Ollama** (local `localhost:11434`), and **Chrome Built-in Prompt API** (`LanguageModel`).
- **Privacy Guardrails:** Query parameters and auth tokens are stripped before sending tab hints when *Redact query parameters* is enabled. Look at [PRIVACY.md](PRIVACY.md) for full details.

---

## 🏗️ Architecture

```mermaid
flowchart TD
    Popup["Popup UI (popup.html / popup.js)"] -->|Actions & Preview| SW["Service Worker (background.js)"]
    Options["Options Page (options.html / options.js)"] -->|Rules & AI Config| Storage["chrome.storage.local"]
    Shortcuts["Shortcuts (Alt+Shift+T / D / U / Z)"] --> SW
    Events["tabs & tabGroups Events"] -->|"Live Shadow Cache"| Storage

    SW --> Classifier["Hybrid Classifier (classifier.js)"]
    Classifier --> Custom["1. Custom Rules"]
    Classifier --> Taxonomy["2. 25+ Category Taxonomy (categories.js)"]
    Classifier --> AI["3. AI Fallback / Deep Mode (ai_classifier.js)"]

    SW --> Dedupe["Duplicate Planner (deduplicator.js)"]
    SW --> Tidier["Tidy & Snapshot Engine (tidier.js)"]
    Tidier -->|"Undo, Sessions & History"| Storage
    Tidier -->|"Safe Moves & Groups"| ChromeAPIs["chrome.tabs & chrome.tabGroups"]
```

### Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Extension Runtime** | Chrome Manifest V3 + Service Worker | Event-driven tab grouping, shortcuts, alarms, and live shadow caching |
| **Frontend UI** | Zero-build Vanilla ES Modules + HTML/CSS | Instant **Load unpacked** with zero bundler or build step required |
| **Browser APIs** | `tabs`, `tabGroups`, `storage`, `alarms` | Native Chromium/Brave tab grouping, snapshots, and scheduled auto-tidy |
| **AI Integrations** | Gemini REST, OpenAI Chat Completions, Ollama, Prompt API | Dynamic model listing and batched JSON topic classification |
| **Testing** | Node.js Built-in Test Runner (`node --test`) + Brave CDP E2E | Unit tests, mocked MV3 service worker tests, and live Brave browser verification |

---

## ⚡ Quick Start

### Install in Brave or Chrome (Unpacked)
1. Clone this repository (or download and extract the latest `.zip` from **Releases**):
   ```bash
   git clone https://github.com/Waleed-Khalid-dev/AutoTab-AI.git
   ```
2. Open **`brave://extensions`** or **`chrome://extensions`**.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the cloned `AutoTab-AI` folder.
5. Pin **AutoTab AI** to your toolbar and click **Tidy Tabs** or **Close Duplicates**.

### Supercharge with AI (Optional — Highly Recommended)
AutoTab AI groups tabs accurately offline out of the box, and becomes **dramatically smarter** when connected to an LLM (e.g., understanding exact YouTube video titles, GitHub repos, research PDFs, and splitting mixed tabs into semantic topics):
1. Click the **⚙️ Settings** icon in the popup and open the **AI Classification** tab.
2. Pick your preferred engine:
   - **AI Deep Semantic** *(smartest)* — lets the LLM read page titles & split mixed sites (like YouTube videos, Reddit threads, and articles) by true topic.
   - **Hybrid Fallback** — runs fast local rules first and sends only unknown/ambiguous tabs to AI.
3. Choose a provider & add your key (stored locally in browser storage only):
   - **Google Gemini API** — paste a free API key from [Google AI Studio](https://aistudio.google.com/apikey) and AutoTab AI automatically fetches your live Gemini models (such as `gemini-3.1-flash-lite` or `gemini-2.5-flash`).
   - **OpenAI / Groq / OpenRouter / Custom** — enter your API key and endpoint URL for any OpenAI-compatible provider.
   - **Ollama (100% Local AI)** — point to `http://localhost:11434` to auto-discover your local models privately with zero cloud calls.
4. Click **Test AI Connection** to confirm everything responds cleanly.

### Run Automated Tests (Optional)
Requires **Node.js 20+** (zero npm packages required):
```bash
node --test tests/classifier.test.js tests/deduplicator.test.js tests/tidier.test.js tests/ai_classifier.test.js tests/e2e_background.test.js
```

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + T` | Tidy open tabs into colored topic groups |
| `Alt + Shift + D` | Close duplicate tabs safely |
| `Alt + Shift + U` | Ungroup all tabs in the current window |
| `Alt + Shift + Z` | Undo the last AutoTab AI action |

Customize anytime at `brave://extensions/shortcuts` or `chrome://extensions/shortcuts`.

---

## 🗺️ Roadmap

- [x] 25+ local topic categories + custom domain/URL/title/regex rules + live tester
- [x] Safe duplicate cleaner with canonical URL normalization & audible/pinned protection
- [x] Hybrid Fallback + AI Deep Semantic mode with live model fetching & telemetry
- [x] Multi-step Undo stack, Stale Tab Sweeper, Session Snapshots, and Group History
- [ ] Chrome Web Store publication (`AutoTab AI` v1.0.0)
- [ ] Per-workspace auto-tidy rule presets & Firefox MV3 compatibility

---

## 📄 License & Contributing

Distributed under the **MIT License**. See [LICENSE](LICENSE) for full details.

Contributions, bug reports, and new domain categorization PRs are welcome! Open an issue or submit a pull request on [GitHub](https://github.com/Waleed-Khalid-dev/AutoTab-AI).
