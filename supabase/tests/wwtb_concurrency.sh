#!/usr/bin/env bash
# WWTB: simultaneous selects from separate connections leave exactly five picks.
# Sourced by run.sh after the SQL tests (uses its PSQL connection settings and the zz_wwtb users).
set -euo pipefail
Q=(psql -h "$SOCK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X -t -A)
JASON=b7700000-0000-0000-0000-000000000001
JAYCE=b7700000-0000-0000-0000-000000000002
DARRIS=b7700000-0000-0000-0000-000000000003
LOCKED="'2027-01-09 12:00-06'"

new_week() { # creates the board current at $1 and n topics, prints "week topic1 topic2 ..."
  "${Q[@]}" <<SQL
select string_agg(x::text, ' ') from (
  select (wwtb.board('$JASON', '$1') -> 'week' ->> 'id')::int as x, 0 as o
  union all
  select wwtb.add_topic(case when i % 2 = 0 then '$JAYCE'::uuid else '$DARRIS'::uuid end,
                        (wwtb.board('$JASON', '$1') -> 'week' ->> 'id')::int, 'Race topic ' || i, 'desc', null, '$1'), i
  from generate_series(1, $2) i) s;
SQL
}
picks() { "${Q[@]}" -c "select count(*) || ':' || coalesce(string_agg(position::text, ',' order by position), '') from wwtb.selections where week_id = $1"; }

# 1) Four picked; the fifth and a sixth are selected at the same moment on two connections.
read -r W T1 T2 T3 T4 T5 T6 <<<"$(new_week '2027-01-05 10:00-06' 6)"
for t in $T1 $T2 $T3 $T4; do "${Q[@]}" -c "select wwtb.select_topic('$JASON', $W, $t, $LOCKED)" >/dev/null; done
OUT=$(mktemp -d)
# A holds the week lock for a moment after taking the fifth slot; B arrives while A is still open.
( "${Q[@]}" -c "begin; select wwtb.select_topic('$JAYCE', $W, $T5, $LOCKED); select pg_sleep(1.5); commit;" >"$OUT/a" 2>&1 || echo "FAILED" >>"$OUT/a" ) &
sleep 0.4
( "${Q[@]}" -c "select wwtb.select_topic('$DARRIS', $W, $T6, $LOCKED);" >"$OUT/b" 2>&1 || echo "FAILED" >>"$OUT/b" ) &
wait
grep -q FAILED "$OUT/a" && { echo "fifth pick failed: $(cat "$OUT/a")"; exit 1; }
grep -q 'Five already selected. Deselect one first.' "$OUT/b" || { echo "sixth pick was not refused: $(cat "$OUT/b")"; exit 1; }
[ "$(picks "$W")" = "5:1,2,3,4,5" ] || { echo "expected exactly five picks, got $(picks "$W")"; exit 1; }

# 2) Eight connections select eight different topics at once on an empty board.
read -r W2 REST <<<"$(new_week '2027-01-12 10:00-06' 8)"
LOCKED2="'2027-01-16 12:00-06'"
i=0
for t in $REST; do
  i=$((i + 1))
  who=$([ $((i % 2)) = 0 ] && echo "$JAYCE" || echo "$JASON")
  ( "${Q[@]}" -c "select wwtb.select_topic('$who', $W2, $t, $LOCKED2)" >"$OUT/r$i" 2>&1 || true ) &
done
wait
REFUSED=$(grep -l 'Five already selected' "$OUT"/r* | wc -l | tr -d ' ')
[ "$(picks "$W2")" = "5:1,2,3,4,5" ] || { echo "burst: expected exactly five picks, got $(picks "$W2")"; exit 1; }
[ "$REFUSED" = "3" ] || { echo "burst: expected 3 refusals, got $REFUSED"; exit 1; }
rm -rf "$OUT"
echo "  wwtb concurrency assertions passed"
