# AI agents

**Let Claude, Cursor and other AI agents use your phone and TwinDesk, as far as you allow.**

![The AI agents page with two agents added](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/ai-agents/agents.png)

## What you get

- **Your phone, for your agent.** It can look up a message, find a contact, save a photo or send a file, from the chat you already have open.
- **You decide each thing.** Every permission is Off, Ask or Allow, for all devices or one.
- **It asks before it acts.** A window shows the exact text, number or file. No answer means no.
- **You see everything.** A sign with Stop shows while an agent works, and Activity lists what each one did.
- **Off until you turn it on**, and only programs on this computer can reach it.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![What one agent may do, each set to Off, Ask or Allow](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/ai-agents/permissions.png)
*What one agent may do, each set to Off, Ask or Allow*

![The question before an agent sends a text](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/ai-agents/question.png)
*The question before an agent sends a text*

The devices, people and messages in the pictures are made up.

## In detail

Lets AI agents on this computer (Claude Code, Claude Desktop, Cursor, Codex, VS Code and any other that speaks MCP) use
your phones, your computers and TwinDesk, as far as you allow each one.

## Set it up

1. On the AI agents page, switch on *Let AI agents use TwinDesk*.
2. Under *Add an agent*, type a name. Its page opens, with the setup for each agent to copy. The key in it is shown for
   15 minutes; after that, make a new one.
3. Or *Let an agent ask to be added*: its setup has no key. The agent shows a code, and you compare it with TwinDesk's window.

## What an agent may do

Each permission is Off, Ask or Allow, for every device or one. At first an agent only sees which devices are connected;
everything else asks or is off. An agent can be paused, removed, given an end date, or kept to some devices and folders.

- The question shows the whole text, number, path or value. No answer in time is a no. Three no's in 10 minutes pause the agent.
- Calls, deleting, scripts, keys, typing and opening things ask every time. Sending a text, a reply or a file, locking,
  other actions and settings ask at least once, even on Allow.
- One-time codes and links next to them are hidden, unless you allow them. It's a guess from the text and can miss one.
- What other people wrote is marked as theirs. That helps an agent, but the question is what protects you: read it.
- *Activity* keeps who did what, without its content. A small sign with Stop shows while an agent works.

## How it works

An MCP server on 127.0.0.1 only: version 2026-07-28 and the ones with `initialize` back to 2024-11-05, over HTTP or with
`bridge.js` over stdio (run by TwinDesk's own program). It runs only while switched on with an agent there. Only a key's hash is kept,
sealed by the system where it can. Requests from web pages, wrong keys, over 1 MB or over 120 a minute are refused.

## Limits

- What an agent reads goes to the company that runs it.
- TwinDesk's own switches come first: Messages off there is off here. iPhones share no messages, calls, contacts or notifications.
- A program running as you could read an agent's key from that agent's settings, or the port's key from TwinDesk's folder.
- Many agents give up after 60 seconds, so a question waits 50. Longer: raise both.
- Agents on other computers can't connect.

## Tests

`TWINDESK_APP=<a checkout of TwinDesk> node plugins/ai-agents/test/permissions.js`, and `server.js`, `bridge.js`.
