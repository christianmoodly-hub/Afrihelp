# Afrihelp Chat Helper

A Chrome side panel (also loads in Edge) that drafts WhatsApp replies with Ollama on this PC. You copy the text. It never sends a message.

The extension folder to load is `extension/`.

## Install

1. Install Ollama from [ollama.com](https://ollama.com) and leave it running.
2. Pull a model, for example:

   ```text
   ollama pull llama3.2
   ```

3. Let the extension talk to Ollama. Set a **user** environment variable, then quit Ollama from the system tray and start it again:

   ```text
   OLLAMA_ORIGINS=chrome-extension://*
   ```

   On Windows: Start, search for “environment variables”, choose “Edit environment variables for your account”, add `OLLAMA_ORIGINS` with value `chrome-extension://*`. Edge uses the same `chrome-extension://` origin.

4. Open `chrome://extensions` (or `edge://extensions`). Turn on **Developer mode**. Click **Load unpacked** and choose the `extension` folder.
5. Open [WhatsApp Web](https://web.whatsapp.com). Click the Chat Helper toolbar icon, or press `Ctrl+Shift+H`.
6. Open the side panel’s **Data** tab and click **Connection check**. Green means Ollama answered and lists the installed models. Red means it is not reachable, or it returned 403 and the environment variable still needs a restart of Ollama.

If `Ctrl+Shift+H` does nothing, open `chrome://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`) and assign **Open the Chat Helper side panel**.

## Settings

On the Data tab: drafting model name, an optional scorecard model (blank means the drafting model), scorecard questions (ask each item twice by default, or once), context size (`num_ctx`, default 4096), temperature (default 0.3), and how long Ollama keeps the drafting model loaded (`keep_alive`, default `30m`). These are stored in `chrome.storage.local`. Cloud models are refused. The scorecard keeps its model loaded for 2 minutes, and unloads it straight away when it is not the drafting model.

The header has the extension logo and a **Dark theme** / **Light theme** button. The choice is saved with the other settings.

If the dashboard chat is opened after messages are already there, the side panel asks whether those outgoing messages were yours. The answer is stored as a number only, and forgotten after 7 days. `npm run retrieval-bench` prints the top Help Centre sources for an invented fibre activation chat. `npm run flow-bench` asks the local drafting model which setup step that chat is on.

## What stays on this PC

Chat text is sent only to Ollama at `127.0.0.1:11434`. Help Centre and Afrihost website lookups go to `*.afrihost.com`. Nothing else is called.

Suggestions use the Help Centre index only. `extension/knowledge/pack.json` (trainer notes) remains in the repo but is not loaded for drafts. Mojo CRM text is used only after the side panel links that Mojo client to the open chat (identity hashes in memory; never stored).
