<div align="center">
  <img src="assets/logo.png" alt="AutoTab AI Logo" width="136" style="border-radius: 26px;" />

  # AutoTab AI

  ### *Unlimited AI Tab Grouping, Active Memory Saver, Duplicate Cleaner & Group History*

  <p align="center"><b>Turn 50 messy tabs into unlimited AI-named topic groups, sleep idle tabs to reclaim RAM, tell AI which tabs to close, and restore anything with one-click Undo.</b></p>

  <p align="center">
    <img src="https://img.shields.io/badge/Manifest-V3-0a0a0c?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Browsers-Brave_%7C_Chrome_%7C_Edge-fb542b?style=flat-square&logo=brave&logoColor=white" alt="Browsers" />
    <img src="https://img.shields.io/badge/AI-Gemini_%7C_OpenAI_%7C_Ollama-4f70ff?style=flat-square&logo=google&logoColor=white" alt="Hybrid AI" />
    <img src="https://img.shields.io/badge/RAM_Saver-chrome.tabs.discard-10b981?style=flat-square" alt="Native Memory Saver" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-009688.svg?style=flat-square" alt="MIT License" /></a>
  </p>

  <p align="center">
    <a href="#-live-demo">🎬 Live Demo</a> •
    <a href="#-key-features">✨ Features</a> •
    <a href="#-visual-showcase">📸 Showcase</a> •
    <a href="#-quick-start">⚡ Quick Start &amp; AI Keys</a> •
    <a href="#%EF%B8%8F-shortcuts">⌨️ Shortcuts</a>
  </p>
</div>

---

<p align="center">
  <img src="assets/social-card.png" alt="AutoTab AI Overview Banner" width="100%" />
</p>

---

## 🎬 Live Demo

<div align="center">
  <img src="assets/demo.gif" alt="AutoTab AI Live Demo — Close Duplicates, AI Tidy & Group Management" width="100%" />
  <p><em>Closing duplicates, sorting 50 tabs into AI topic groups, collapsing to sleep RAM, and managing groups in one click.</em></p>
</div>

---

## ✨ Key Features

| Feature | Why People Love It |
| :--- | :--- |
| **Unlimited AI Topic Grouping** | **AI Deep Semantic** & **Hybrid** modes invent custom topic groups from real page titles (splitting YouTube, Reddit, and docs cleanly)—backed by **25+ offline categories** & custom rules. |
| **True Memory Saver (`chrome.tabs.discard`)** | Automatically puts idle tabs (`30m` default) or collapsed groups to sleep in RAM while keeping every group color and favicon intact—sparing active, pinned, media, and whitelisted sites. |
| **AI & Age Tab Cleaner (`Clean & Sleep`)** | Type *"close all tabs related to emulators or games"* to review matched tabs with 1-line AI reasons before closing, or bulk-close/sleep tabs idle `5m–7d`. |
| **Safe Duplicate Remover** | Strips duplicate URLs (ignoring hashes or UTM tracking) while protecting active, pinned, and playing tabs. |
| **One-Click Undo & Group History** | Multi-step Undo plus automatic **Group History**—reopen closed, ungrouped, or manually deleted groups anytime. |

---

## 📸 Visual Showcase

<div align="center">

| 📂 3-Pillar Hero & Live Groups | 🧹 Clean & Sleep Hub (AI + Idle Timer) |
| :---: | :---: |
| <img src="assets/screenshots/popup-groups.png" width="380" alt="Popup Hero & Live Groups" /> | <img src="assets/screenshots/popup-clean.png" width="380" alt="Clean & Sleep Hub with AI Prompt Closer" /> |
| *Tidy Tabs, Duplicates & Clean & Sleep up front, plus per-group sleep/close controls.* | *Free RAM in 1 click, filter tabs idle 5m–7d, or tell AI which tabs to close.* |

| 🕘 Persistent Group History | 🌙 Memory Saver & Auto-Sleep Settings |
| :---: | :---: |
| <img src="assets/screenshots/popup-history.png" width="380" alt="Popup Group History Tab" /> | <img src="assets/screenshots/options-memory.png" width="440" alt="Memory Saver Settings" /> |
| *Reopen closed, ungrouped, or browser-deleted groups or single tabs.* | *Configure idle sleep timeouts, collapse-to-sleep, and protected domains.* |

| 🧠 Unlimited AI & Live Model Picker | 🏷️ Custom Rules & Starter Categories |
| :---: | :---: |
| <img src="assets/screenshots/options-ai.png" width="440" alt="AI Classification Settings" /> | <img src="assets/screenshots/options-categories.png" width="440" alt="Categories and Live Rule Tester" /> |
| *Auto-fetches live models from Gemini, OpenAI-compatible APIs, or local Ollama.* | *Test any URL live, add regex/domain rules, and tweak starter categories.* |

</div>

---

## ⚡ Quick Start

1. Clone this repository or extract the `.zip` from **Releases**:
   ```bash
   git clone https://github.com/Waleed-Khalid-dev/AutoTab-AI.git
   ```
2. Open **`brave://extensions`** or **`chrome://extensions`**, toggle **Developer mode**, click **Load unpacked**, and select `AutoTab-AI`.
3. **Unlock Full AI Power *(Optional — Highly Recommended)*:** Open **⚙️ Settings → AI Classification**, choose **AI Deep Semantic** or **Hybrid Fallback**, and add:
   - **Google Gemini API** — paste a free API key from [Google AI Studio](https://aistudio.google.com/apikey) (auto-fetches live models like `gemini-3.1-flash-lite`).
   - **OpenAI / Groq / OpenRouter / Ollama** — works with any OpenAI-compatible endpoint or local **Ollama** (`http://localhost:11434`).

---

## ⌨️ Shortcuts & Trust

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + T` | Tidy tabs into topic groups |
| `Alt + Shift + D` | Close duplicate tabs |
| `Alt + Shift + U` | Ungroup all tabs |
| `Alt + Shift + Z` | Undo last action |

Run zero-dependency **Node 20+** tests anytime: `node --test tests/*.test.js` · See [PRIVACY.md](PRIVACY.md) and [LICENSE](LICENSE).
