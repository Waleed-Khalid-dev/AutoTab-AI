<div align="center">
  <img src="assets/logo.png" alt="AutoTab AI Logo" width="128" style="border-radius: 24px;" />

  # AutoTab AI

  ### *AI Tab Grouping, Memory Saver, Duplicate Cleaner & Group History for Brave and Chrome*

  <p align="center"><b>Sort dozens of tabs into color-coded groups, put idle tabs to sleep in RAM, ask AI which tabs to close, and restore anything with one-click Undo.</b></p>

  <p align="center">
    <img src="https://img.shields.io/badge/Manifest-V3-0a0a0c?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Browsers-Brave_%7C_Chrome_%7C_Edge-fb542b?style=flat-square&logo=brave&logoColor=white" alt="Browsers" />
    <img src="https://img.shields.io/badge/Zero_Build-Vanilla_JS-f7df1e?style=flat-square&logo=javascript&logoColor=black" alt="Vanilla JS" />
    <img src="https://img.shields.io/badge/AI-Gemini_%7C_OpenAI_%7C_Ollama-4f70ff?style=flat-square&logo=google&logoColor=white" alt="Hybrid AI" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-009688.svg?style=flat-square" alt="MIT License" /></a>
  </p>

  <p align="center">
    <a href="#-live-demo">🎬 Demo</a> •
    <a href="#-what-it-does">✨ Features</a> •
    <a href="#-screenshots">📸 Screenshots</a> •
    <a href="#-quick-start">⚡ Install & AI Setup</a> •
    <a href="#%EF%B8%8F-shortcuts">⌨️ Shortcuts</a>
  </p>
</div>

---

## 🎬 Live Demo

<div align="center">
  <img src="assets/demo.gif" alt="AutoTab AI Live Demo" width="100%" />
  <p><em>Closing duplicates, AI-tidying 50 tabs into 6 topic groups, and collapsing or closing groups in seconds.</em></p>
</div>

---

## ✨ What It Does

| Feature | How It Helps |
| :--- | :--- |
| **Tidy Tabs (25 Categories + AI)** | Groups open tabs by domain/path rules offline or uses **AI Deep Semantic** to split YouTube, Reddit, and articles by real topic. |
| **Active Memory Saver (`chrome.tabs.discard`)** | Sleeps idle or collapsed-group tabs to free renderer RAM while keeping them in their colored groups (spares active, pinned, audio, and whitelisted sites). |
| **AI & Idle Tab Cleaner (`Clean & Sleep`)** | Type *"close all tabs related to emulators or games"* to review matched tabs with 1-line AI reasons before closing, or sweep tabs untouched for `15m–7d`. |
| **Safe Duplicate Remover** | Strips duplicate URLs (strict, ignore `#hash`, or strip UTM/tracking) while keeping active, pinned, and playing tabs. |
| **Undo & Persistent Group History** | Multi-step Undo plus automatic **Group History**—reopen closed, ungrouped, or manually deleted groups anytime. |

---

## 📸 Screenshots

<div align="center">

| 📂 Hero Controls & Live Groups | 🧹 Clean & Memory Hub |
| :---: | :---: |
| <img src="assets/screenshots/popup-groups.png" width="380" alt="Popup Hero & Live Groups" /> | <img src="assets/screenshots/popup-clean.png" width="380" alt="Clean & Sleep Hub with AI Prompt Closer" /> |

| 🕘 Persistent Group History | 🌙 Memory Saver & Auto-Sleep Settings |
| :---: | :---: |
| <img src="assets/screenshots/popup-history.png" width="380" alt="Group History Restore" /> | <img src="assets/screenshots/options-memory.png" width="440" alt="Memory Saver Settings" /> |

</div>

---

## ⚡ Quick Start

1. Clone this repo or extract the `.zip` from **Releases**:
   ```bash
   git clone https://github.com/Waleed-Khalid-dev/AutoTab-AI.git
   ```
2. Open **`brave://extensions`** or **`chrome://extensions`**, turn on **Developer mode**, click **Load unpacked**, and pick the `AutoTab-AI` folder.
3. **(Optional — Make It Smarter with AI):** Open **⚙️ Settings → AI Classification**, pick **Hybrid Fallback** or **AI Deep Semantic**, and add:
   - **Google Gemini API** — paste a free key from [Google AI Studio](https://aistudio.google.com/apikey) to auto-fetch live models (`gemini-3.1-flash-lite`, etc.).
   - **OpenAI / Groq / OpenRouter / Ollama** — use any OpenAI-compatible endpoint or local Ollama (`localhost:11434`).

---

## ⌨️ Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + T` | Tidy tabs into topic groups |
| `Alt + Shift + D` | Close duplicate tabs |
| `Alt + Shift + U` | Ungroup all tabs |
| `Alt + Shift + Z` | Undo last action |

Runs **Node 20+** tests (`node --test tests/*.test.js`) with zero dependencies. See [PRIVACY.md](PRIVACY.md) and [LICENSE](LICENSE).
