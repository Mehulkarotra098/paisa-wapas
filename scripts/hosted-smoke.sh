#!/usr/bin/env bash
# Smoke test for a deployed link: presenter -> stage -> Ramesh pays Rs 1,240 -> receipt -> replay -> merchant view.
# Protected preview URLs go through `vercel curl` (needs VERCEL_TOKEN); the public alias works with `direct`.
# Usage: hosted-smoke.sh <deployment-url> [direct]   (direct = plain curl for the public production alias)
set -u
DEP="$1"; MODE="${2:-vercel}"
JAR=$(cygpath -w "$(mktemp)")
call() { # method path [json]
  local m="$1" p="$2" d="${3:-}"
  local args=(-s -X "$m" -c "$JAR" -b "$JAR" -H 'x-pw-demo: 1' -H 'content-type: application/json' -w '\n%{http_code} %{time_total}s')
  [ -n "$d" ] && args+=(--data "$d")
  if [ "$MODE" = direct ]; then curl "${args[@]}" "$DEP$p"; else MSYS_NO_PATHCONV=1 vercel curl "$p" --deployment "$DEP" -- "${args[@]}" 2>/dev/null; fi
}
j() { node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const L=s.trim().split('\n');const meta=L.pop();const o=JSON.parse(L.join('\n'));console.log(meta+'\t'+($1))})"; }
call POST /api/demo/presenter '{}' | j "o.role"
STAGE=$(call POST /api/demo/stage '{}')
echo "$STAGE" | j "o.scenes.map(s=>s.scene+':'+(s.run&&s.run.id)).join(' ')"
BK=$(echo "$STAGE" | node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const L=s.trim().split('\n');L.pop();const o=JSON.parse(L.join('\n'));const b=o.scenes.find(x=>x.scene==='bakipay');console.log(b.run.id+' '+b.checkouts.find(c=>c.customerId==='ramesh').ref)})")
RUN=${BK% *}; REF=${BK#* }
call POST /api/demo/session/persona "{\"checkoutRef\":\"$REF\"}" | j "o.persona"
call GET /api/checkouts/$REF | j "o.customer.name+' total '+o.ledger.totalPaise"
Q=$(call POST /api/runs/$RUN/bakipay/quotes "{\"checkoutRef\":\"$REF\",\"choice\":\"FULL\"}")
echo "$Q" | j "o.quote.id+' '+o.quote.amountPaise"
QID=$(echo "$Q" | head -n -1 | node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const o=JSON.parse(s);console.log(o.quote.id+' '+o.quote.quoteVersion)})")
KEY="smoke-$(date +%s)-key1"
BODY="{\"quoteId\":\"${QID% *}\",\"quoteVersion\":${QID#* },\"idempotencyKey\":\"$KEY\",\"confirmation\":\"approve\"}"
call POST /api/runs/$RUN/bakipay/payments/confirm "$BODY" | j "o.payment.status+' '+o.payment.receiptId+' '+o.payment.amountPaise+' replayed='+o.replayed"
call POST /api/runs/$RUN/bakipay/payments/confirm "$BODY" | j "o.payment.status+' '+o.payment.receiptId+' replayed='+o.replayed"
call GET /api/runs/$RUN/bakipay/merchant | j "'receipts '+o.receipts.length+' collected '+o.summary.collectedTodayPaise"
call GET /api/demo/stage | j "o.scenes.length+' scenes, bakipay run '+o.scenes[0].run.id"
rm -f "$JAR"
