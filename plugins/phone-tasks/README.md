# Phone Tasks

Give your Mac a job from your phone, and allow or deny every step. Phone Tasks works with
[OpenSkydive](https://github.com/Mars-CRM-Agent/OpenSkydive), which you install yourself. It is not an official
OpenSkydive plugin. Early version: tested against a pretend OpenSkydive only.

**What is on your Mac's screen in the apps you pick goes to the AI model chosen in OpenSkydive. A cloud model may
cost money.** It is off until you turn it on.

## How it works

1. On the Mac: turn it on, and give it the OpenSkydive key (copy it, then press *Use the key from the clipboard*).
2. On the phone: type or say the job, pick the apps, press Start.
3. Before each click, typing, key press, scroll or app opening, the phone asks Allow or Deny. Reading the screen
   does not ask.
4. You see the steps and the answer. Stop ends the job.

## Rules it keeps

- Only the phone that started a job can allow its steps. Any phone you let use the plugin can stop it.
- Only a clear Allow counts. No answer means no. A locked Mac stops the job at once.
- A phone that drops has 30 seconds to come back. Meanwhile no step is allowed, but the job can still read the
  screen of the apps you picked. Then the job stops.
- Only the apps you picked, by their Mac bundle ID. Password boxes are refused. Password apps, terminals, System
  Settings, TwinDesk and OpenSkydive can't be picked.
- The key stays on the Mac, and is sent only to a service that the signed OpenSkydive app started.
- History keeps the kind of step and the length of typed text, never the text.
