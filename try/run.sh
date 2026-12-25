set -x; mkdir -p out; T() { perl -e 'alarm shift; exec @ARGV' "$@"; }
sw_vers; T 10 screencapture -x out/desktop.png; echo "screencapture $?"
cat > /tmp/bg.html <<'H'
<body style="margin:0;overflow:hidden;font:600 19px/1.7 -apple-system;color:#fff;background:conic-gradient(from 40deg at 45% 60%,#0a84ff,#5e5ce6,#ff375f,#ff9f0a,#30d158,#0a84ff)"><script>document.write('Words behind it stay sharp unless something blurs them. '.repeat(420))</script>
H
(T 20 open /tmp/bg.html; sleep 6; T 5 screencapture -x out/page.png) || true
(sleep 2; echo '{"id":"a","x":60,"y":220,"w":420,"h":260,"r":28,"style":0,"dark":1}'; echo '{"id":"b","x":520,"y":220,"w":300,"h":60,"r":18,"style":1,"dark":1}'; echo '{"id":"c","x":520,"y":310,"w":300,"h":170,"r":28,"style":0,"dark":0}'; echo '{"id":"d","x":60,"y":500,"w":420,"h":90,"r":28,"style":0,"dark":1,"tint":[0,0.57,1,0.5]}'; sleep 14) | T 40 osascript -l JavaScript try/glass.js > out/glass.txt 2>&1 &
sleep 7; T 8 screencapture -x out/glass.png; ps axo pid,rss,%cpu,command | grep "osascript -l" | grep -v "grep\|perl" ; sleep 4; ps axo pid,rss,%cpu,command | grep "osascript -l" | grep -v "grep\|perl"; sleep 9; ps axo pid,command | grep "osascript -l" | grep -v "grep\|perl" || echo "ended with its input"; cat out/glass.txt; exit 0
