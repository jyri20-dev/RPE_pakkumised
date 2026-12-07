#!/bin/sh
# Paigaldusviisard: näitab vabu porte ja laseb pordi valida või ise sisestada.
CANDIDATES="8573 8574 8575 8576 8580 8585 8590 8600 8642 8700 8800 9573 18573 28573"

# Kuulavad pordid /proc/net/tcp ja tcp6 failidest (olek 0A = LISTEN)
used_ports() {
  for f in /proc/net/tcp /proc/net/tcp6; do
    [ -r "$f" ] || continue
    awk 'NR>1 && $4=="0A" { split($2,a,":"); print a[2] }' "$f"
  done | while read -r hex; do printf '%d\n' "0x$hex"; done | sort -u
}
USED="$(used_ports)"
is_used() { echo "$USED" | grep -qx "$1"; }

FREE=""
for p in $CANDIDATES; do
  is_used "$p" || FREE="$FREE $p"
done
FREE="$(echo $FREE)"
DEF="$(echo "$FREE" | awk '{print $1}')"
[ -z "$DEF" ] && DEF=8573
LIST="$(echo "$FREE" | sed 's/ /, /g')"
[ -z "$LIST" ] && LIST="(soovitatud pordid on kasutusel – sisesta muu)"

cat > "$SYNOPKG_TEMP_LOGFILE" <<JSON
[{
  "step_title": "RPE Pakkumised – port",
  "items": [{
    "type": "textfield",
    "desc": "Vali port, millel rakendus töötab. Vabad pordid selles NAS-is: <b>$LIST</b>.<br>Võid sisestada ka muu pordi (1024–65535). Porti saab hiljem muuta rakenduse Seadetes.",
    "subitems": [{
      "key": "wizard_port",
      "desc": "Port",
      "defaultValue": "$DEF",
      "validator": {
        "allowBlank": false,
        "regex": { "expr": "/^(102[4-9]|10[3-9][0-9]|1[1-9][0-9]{2}|[2-9][0-9]{3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$/", "errorText": "Sisesta number vahemikus 1024–65535" }
      }
    }]
  }]
}]
JSON
exit 0
