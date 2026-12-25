mkdir -p out; sw_vers | tee out/log.txt; system_profiler SPDisplaysDataType | grep -i resolution | tee -a out/log.txt
cat > /tmp/bg.html <<'H'
<body style="margin:0;overflow:hidden;font:600 19px/1.7 -apple-system;color:#fff;background:conic-gradient(from 40deg at 45% 60%,#0a84ff,#5e5ce6,#ff375f,#ff9f0a,#30d158,#0a84ff)"><script>document.write('Words behind it stay sharp unless something blurs them. '.repeat(420))</script>
H
screencapture -x out/desktop.png; echo "screencapture $?" >> out/log.txt
mkfifo /tmp/p; osascript -l JavaScript try/glass.js < /tmp/p > out/glass.txt 2>&1 & G=$!; exec 3>/tmp/p; sleep 2
echo '{"id":"a","x":60,"y":120,"w":420,"h":260,"r":28,"style":0,"dark":1}' >&3; echo '{"id":"b","x":520,"y":120,"w":300,"h":60,"r":18,"style":1,"dark":1}' >&3; echo '{"id":"c","x":520,"y":220,"w":300,"h":160,"r":28,"style":0,"dark":0}' >&3; echo '{"id":"d","x":60,"y":420,"w":420,"h":90,"r":28,"style":0,"dark":1,"tint":[0,0.57,1,0.5]}' >&3
sleep 2; screencapture -x out/glass-desktop.png
open -a "Google Chrome" --args --kiosk --no-first-run --no-default-browser-check file:///tmp/bg.html || open /tmp/bg.html; sleep 9; screencapture -x out/glass-page.png
ps -o rss,%cpu,command -p $G | tee -a out/log.txt; sleep 5; ps -o rss,%cpu -p $G | tee -a out/log.txt; cat out/glass.txt; exec 3>&-; sleep 1; ps -p $G >/dev/null && echo "still there" >> out/log.txt || echo "ended with its input" >> out/log.txt
