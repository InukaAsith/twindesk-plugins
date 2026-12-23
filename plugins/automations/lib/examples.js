// TwinDesk plugins. GPL-3.0, see LICENSE.
// The ready-made ones. Added switched off, to be changed first where something of yours is missing.
'use strict';

const act = (id, args = {}) => ({ type: 'action', id, args });

module.exports = [
  { about: 'When your phone is no longer nearby', name: 'Lock when I walk away', when: [{ type: 'device.away' }], if: [{ type: 'locked', is: 'no' }], do: [act('sys.lock')] },
  { about: 'Mutes the computer while the phone rings or you talk', name: 'Quiet for a call', when: [{ type: 'call.ringing' }, { type: 'call.started' }], do: [act('volume.mute')] },
  { about: 'The other half of Quiet for a call', name: 'Sound back after a call', when: [{ type: 'call.ended' }], do: [act('volume.unmute')] },
  {
    about: 'Asks you, then sends a message to who called', name: 'Answer a missed call', when: [{ type: 'call.ended', missed: 'missed' }], if: [{ type: 'value', name: 'number', is: 'some' }],
    do: [{ type: 'ask', title: 'Send {sender} a message?', text: 'Sorry, I can’t talk now. I’ll call you back.' }, { type: 'sms', to: '{number}', text: 'Sorry, I can’t talk now. I’ll call you back.' }],
  },
  {
    about: 'From a text message, ready to paste', name: 'Copy sign-in codes', when: [{ type: 'sms', text: 'code' }], if: [{ type: 'value', name: 'code', is: 'some' }],
    do: [{ type: 'copy', text: '{code}' }, { type: 'notify', title: 'Code copied', text: '{code} from {sender}' }],
  },
  { about: 'Before it runs out', name: 'Phone battery low', when: [{ type: 'battery', is: 'below', level: 20 }], do: [{ type: 'notify', title: '{device} is at {battery}%', text: 'Time to charge it' }] },
  { about: 'Kinder to a laptop’s battery', name: 'Unplug the laptop', when: [{ type: 'computer.battery', is: 'above', level: 80 }], if: [{ type: 'battery', is: 'charging' }], do: [{ type: 'notify', title: 'The battery is at {battery}%', text: 'You can unplug it' }] },
  { about: 'Do Not Disturb on the phone while a meeting app is in front', name: 'Meeting starts', when: [{ type: 'app.front', app: 'zoom, teams' }], do: [act('phone.dnd', { on: true })] },
  { about: 'Sound off when you join a Wi-Fi network: type its name first', name: 'At work', when: [{ type: 'wifi', is: 'joins', network: 'Name of the network' }], do: [act('volume.mute'), act('phone.dnd', { on: true })] },
  { about: 'Every hour, on weekdays and only while you’re here', name: 'Take a break', when: [{ type: 'every', minutes: 60 }], match: 'all', if: [{ type: 'days', days: [1, 2, 3, 4, 5] }, { type: 'time', from: '09:00', to: '18:00' }, { type: 'locked', is: 'no' }], do: [{ type: 'notify', title: 'Take a break', text: 'It’s {time}' }] },
  { about: 'What arrives here goes on to another device: choose it first', name: 'Pass files on', when: [{ type: 'file.received', types: 'pdf' }], do: [{ type: 'files', device: '?', what: 'received' }, { type: 'notify', title: 'Passed on', text: '{file}' }] },
  {
    about: 'A shortcut that asks which', name: 'What now?', when: [{ type: 'shortcut', keys: '' }],
    do: [{ type: 'choose', title: 'What now?', options: 'Focus\nA break\nDone for today' },
      { type: 'if', if: [{ type: 'value', name: 'choice', is: 'is', to: 'Focus' }], then: [act('volume.mute'), act('phone.dnd', { on: true })], else: [] },
      { type: 'if', if: [{ type: 'value', name: 'choice', is: 'is', to: 'A break' }], then: [act('volume.unmute'), act('phone.dnd', { on: false })], else: [] },
      { type: 'if', if: [{ type: 'value', name: 'choice', is: 'is', to: 'Done for today' }], then: [act('phone.dnd', { on: false }), act('sys.lock')], else: [] }],
  },
];
