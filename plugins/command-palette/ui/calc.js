// TwinDesk plugins, Command palette. GPL-3.0, see LICENSE.
// A small calculator: + - * / ^ ( ) and %, read by hand, never run as code. PaletteCalc.sum('2*(3+4)') → '14', or ''
// for anything that isn't a sum.
'use strict';

(function (root) {
  function sum(text) {
    const s = String(text || '').replace(/^\s*=/, '').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim();
    if (s.length > 200 || !/^[\d\s().,+\-*/%^]+$/.test(s) || !/\d/.test(s) || !/[+\-*/%^]/.test(s.slice(1))) return '';
    const toks = s.match(/\d[\d.,]*|\.\d+|[()+\-*/%^]/g) || [];
    if (toks.join('') !== s.replace(/\s+/g, '')) return '';
    let at = 0;
    let deep = 0;
    const bad = () => { throw new Error('not a sum'); };
    const number = (t) => {
      if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, '')); // 1,000.5
      if (/^\d+,\d+$/.test(t)) return Number(t.replace(',', '.')); // 1,5
      return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : bad();
    };
    const value = () => {
      if (++deep > 100) bad();
      const t = toks[at++];
      let v;
      if (t === '-') v = -power();
      else if (t === '+') v = power();
      else if (t === '(') { v = add(); if (toks[at++] !== ')') bad(); } else v = t === undefined ? bad() : number(t);
      while (toks[at] === '%') { at++; v /= 100; }
      deep--;
      return v;
    };
    function power() { const v = value(); if (toks[at] !== '^') return v; at++; return v ** power(); }
    function times() { let v = power(); while (toks[at] === '*' || toks[at] === '/') v = toks[at++] === '*' ? v * power() : v / power(); return v; }
    function add() { let v = times(); while (toks[at] === '+' || toks[at] === '-') v = toks[at++] === '+' ? v + times() : v - times(); return v; }
    try {
      const v = add();
      if (at !== toks.length || !Number.isFinite(v)) return '';
      return String(Number(v.toPrecision(12)));
    } catch (_) { return ''; }
  }

  const api = { sum };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.PaletteCalc = api;
})(typeof window === 'undefined' ? globalThis : window);
