# Privacy Policy — AutoTab AI

**Effective Date:** November 27, 2026

AutoTab AI is built with a local-first architecture. Your browsing data belongs strictly to you.

## 1. Data Stored Locally
AutoTab AI stores the following configuration and convenience state exclusively on your device inside `chrome.storage.local`:
- Extension settings, category preferences, and custom URL/title rules
- Optional AI provider selection, model choice, and user-provided API key
- Recent Undo snapshots, Session snapshots, and Tab Group History entries

AutoTab AI does **not** operate any developer-controlled servers, analytics pipelines, telemetry trackers, or advertising SDKs.

## 2. Optional AI Classification
- **Local Rules Only** mode runs 100% offline inside your browser using deterministic domain, URL, and title rules with zero network requests.
- **Hybrid Fallback** and **AI Deep Semantic** modes are strictly opt-in. When enabled, tab hostnames, truncated path hints (with query strings and tokens stripped by default when *Redact query parameters* is enabled), and tab titles are sent directly from your browser to the AI provider endpoint you configure:
  - **Ollama** (your local machine at `http://localhost:11434`)
  - **Chrome Built-in Prompt API** (on-device browser inference)
  - **Google Gemini API** (using your own API key)
  - **OpenAI-compatible endpoint** (OpenAI, Groq, OpenRouter, or custom URL using your own API key)

## 3. Permissions Used
- `tabs`: Inspect active tab URLs, titles, pinned/audible state, and last-accessed timestamps to group, deduplicate, sweep stale tabs, and restore history.
- `tabGroups`: Create, name, color, collapse/expand, and monitor tab groups.
- `storage`: Persist user rules, undo history, sessions, and preferences locally.
- `alarms`: Support optional user-scheduled Auto-Tidy intervals.
- `host_permissions` / `optional_host_permissions`: Allow direct client-side requests to your chosen AI API endpoint only when AI classification or model fetching is used.

## 4. Contact
For questions or privacy requests, please open an issue on the [AutoTab AI GitHub repository](https://github.com/Waleed-Khalid-dev/AutoTab-AI/issues).
