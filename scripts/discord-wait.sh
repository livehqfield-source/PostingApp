#!/usr/bin/env bash
# Waits in the HQ Live #hq-claude Discord channel for new messages from allowed accounts.
# Usage: scripts/discord-wait.sh AFTER_MESSAGE_ID [LAST_ACTIVITY_EPOCH] [MAX_SECONDS]
# Background watcher (wakes Claude when a message arrives): discord-wait.sh ID never 7000
# Prints NEW followed by the new messages (JSON lines) and exits 0 as soon as one arrives;
# prints INACTIVE and exits 3 once 15 minutes pass since LAST_ACTIVITY_EPOCH with nothing new;
# prints WAITING and exits 4 after MAX_SECONDS (default 540; run it again with the same arguments).
# LAST_ACTIVITY_EPOCH 'never' turns the inactivity stop off.
CH=1586639835102191747
ALLOWED="${DISCORD_ALLOWED:-1570058499579314298}"   # comma-separated author ids who may give requests
after="$1"; since="${2:-$(date +%s)}"; max="${3:-540}"; start=$(date +%s)
[ "$since" = never ] && since=99999999999
while :; do
  out=$(curl -s "https://discord.com/api/v10/channels/$CH/messages?after=$after&limit=50" | ALLOWED="$ALLOWED" python3 -c '
import json,os,sys
try: d=json.load(sys.stdin)
except Exception: sys.exit()
if not isinstance(d,list): sys.exit()
ok=set(os.environ["ALLOWED"].split(","))
for m in sorted(d,key=lambda m:int(m["id"])):
    a=m["author"]
    if a.get("bot"): continue
    print(json.dumps({"id":m["id"],"author":a["username"],"author_id":a["id"],"allowed":a["id"] in ok,"time":m["timestamp"],"content":m["content"],"attachments":[x["url"] for x in m.get("attachments",[])]}))
')
  if [ -n "$out" ]; then echo NEW; echo "$out"; exit 0; fi
  now=$(date +%s)
  if [ $((now - since)) -ge 900 ]; then echo INACTIVE; exit 3; fi
  if [ $((now - start)) -ge $max ]; then echo WAITING; exit 4; fi
  sleep 20
done
