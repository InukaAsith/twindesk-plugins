# OpenSkydive Control

Give your Mac a job from your phone, and allow or deny each step that does something, or allow the whole job. OpenSkydive Control works with
[OpenSkydive](https://github.com/Mars-CRM-Agent/OpenSkydive), which you install yourself. It is not an official
OpenSkydive plugin.

![Typing a job and picking the apps on the phone](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/openskydive-control/start.png)

**What is on your Mac's screen in the apps you pick goes to the AI model chosen in OpenSkydive. A cloud model may
cost money.** OpenSkydive Control is off until you turn it on.

## Set up

**Set the key even if OpenSkydive already works for you.** As it comes, OpenSkydive takes jobs without a key: any
program running on the Mac can start one, and no phone is asked. Installing this plugin does not change that. The
plugin does not run jobs until OpenSkydive has a key and the plugin has read it.

1. In Terminal on the Mac, make a key and give it to OpenSkydive. Then quit OpenSkydive and open it again.

   ```bash
   launchctl setenv OPENSKYDIVE_TOKEN "$(openssl rand -hex 24)"
   ```

2. In TwinDesk on the Mac, open OpenSkydive Control, turn it on, and press *Read the key from this Mac*.

The key is never copied, so clipboard sharing can't send it to your phone. It lasts until the Mac restarts. After that,
OpenSkydive is open again until you do both steps again. Other tools that use OpenSkydive will need the same key.

## How it works

1. On the phone: type or say the job (see Talk below), tap **Pick** for up to 8 apps, press Start.
2. Before each click, typing, key press, scroll or app opening, the phone asks **Deny**, **Allow once** or **Allow all
   for this job**. **Reading the screen does not ask.**
   Apps switched to **Do without asking** can skip this (see below).
3. You see the steps and the answer. Stop ends the job. When it has ended, **New job** starts another.

![A step waiting for Allow or Deny](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/openskydive-control/ask.png)

![A finished job](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/openskydive-control/done.png)

## Do without asking

In the app list (tap **Pick**), each app has a **Do without asking** switch. It is off until you tap it. The Mac keeps
it, for each paired phone on its own, and remembers your last pick of apps.

When **every** picked app is switched on, a job runs without asking:

- Share screen's **Do it** starts the job at once, once. Otherwise the words only wait in the box for Start.
- Start works as before, but steps are allowed by themselves.
- The page says the job is running without asking, and Stop stays on screen.
- **Typing and clicks run without asking**, Enter and Tab in typed text included, and clicks the AI only describes in
  words. Still asked: opening a link, a file or a search, and key
  presses with a warning (paste, typing by keys, Command+Return, Command+Delete). Refused steps stay refused.

**It can press Send, Delete or Buy by mistake, and that may not be undone.** A misheard word, or words on the screen
such as an email or a web page, can steer the AI. It can also type into a box that turns out to be a password box,
because the plugin cannot always tell. Switch on only apps where a mistake would not hurt.

If one picked app is switched off, every step asks as before.

**Do it** starting by itself needs a TwinDesk app on the phone that has this. An older one only fills the box.

## Talk (works with FluidVoice, optional)

[FluidVoice](https://github.com/altic-dev/FluidVoice) is a free voice-to-text app for the Mac, installed separately.
This plugin is not an official FluidVoice plugin. With FluidVoice's Local API turned on, the phone page has a **Talk**
button: tap it, speak, tap again. While you speak, the words so far show under the button, where the TwinDesk app on the phone
can do that (the sound so far goes to FluidVoice about every 2 seconds). When you stop, the words appear in the job
box for you to read and fix. **The Talk button never
starts a job.** A recording is 45 seconds at most.

FluidVoice has no switch for its Local API on screen (checked in its code, 30 Dec 2026). Turn it on in Terminal, then
quit FluidVoice and open it again:

```bash
defaults write com.FluidApp.app LocalAPIEnabled -bool true
```

To turn it off, run the same line with `false` and reopen FluidVoice.

- The sound goes from your phone to your Mac, then to FluidVoice on that same Mac, where the voice model chosen in
  FluidVoice turns it into words. This plugin and TwinDesk keep no copy.
- **FluidVoice's Local API asks for no password.** While it is on, any program on your Mac can use it. And if
  FluidVoice is closed, another program could take its place and receive your recording. Turn the Local API off if
  you don't want that.
- Talk needs a TwinDesk that can record on a plugin page, on the Mac and on the phone (Android; not iPhone yet).
  Without it, or without FluidVoice, you get the **Speak** button (the phone's own speech service) or the mic on your
  keyboard.
- Talk was tried with FluidVoice 1.6.16 on a Mac and a Samsung S26 Ultra (30 Dec 2026). Not tried with an iPhone.

## Rules it keeps

- Only the phone that started a job can allow its steps. Any phone you let use the plugin can stop it.
- Only a clear Allow counts. No answer in 2 minutes means no. A job ends after 15 minutes or 40 turns,
  the most OpenSkydive allows. A locked Mac stops it at
  once.
- **Allow all for this job** needs two taps. From then on the job does not ask again until it ends. Password boxes
  and apps you did not pick are still refused, and Stop still works.
- **A phone that drops has 30 seconds to come back.** Meanwhile no step is allowed, but the job can still read the
  screen of the apps you picked, and send it to the AI model. After 30 seconds the job stops.
- Only the apps you picked, by their Mac bundle ID. Common password apps, terminals, screen sharing, iPhone
  Mirroring, Automator, Shortcuts, System Settings, TwinDesk and OpenSkydive can't be picked.
- Typing is refused when OpenSkydive says the box is a password box.
- History keeps the kind of step and the length of typed text, never the text.

## What it can't protect you from

- **Do without asking.** Typing and clicks run without asking in switched-on apps. It can send or delete by mistake, and a misheard word or words on the screen can steer it.
- **Allow all.** Text on the screen can steer the AI into something you did not want, such as sending or deleting,
  and you only see it after it happened. Use it for jobs and apps where that would not hurt.
- **Other programs running as you.** They can read the same key with `launchctl`, and then use OpenSkydive without
  asking your phone. The key stops web pages and other users' programs that don't have it, not software you run.
- **Password boxes it can't see.** OpenSkydive can't always tell, and says nothing about them for key presses. The
  question warns you; look at the Mac if you are not sure.
- **Apps that can run commands.** Editors with a built-in terminal, Shortcuts, Finder and browsers can be picked.
  Read every question before you allow it.
- **A click the AI describes in words.** The exact spot is chosen after you allow. The question says so.
- **The screen itself.** Text on screen can try to steer the AI. The questions are your check.
- The list of apps on your Mac is visible to the phones you let use the plugin.

Tried with OpenSkydive 0.1.68 on a Mac and a Samsung S26 Ultra. Not tried with an iPhone.
