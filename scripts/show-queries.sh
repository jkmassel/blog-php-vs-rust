#!/bin/bash
# Prints what each app sends to MySQL for one article page: the statements, from MySQL's general
# log, and a count of every command, which also shows the pings the general log leaves out.
set -euo pipefail
cd "$(dirname "$0")/.."

sql() { docker compose exec -T db mysql -uroot -pbench -N -e "$1" 2>/dev/null; }

# Commands and connections from the apps so far. The host filter leaves out MySQL's own health check.
counts() {
	sql "SELECT SUBSTRING_INDEX(EVENT_NAME, '/', -1), SUM(COUNT_STAR)
	       FROM performance_schema.events_statements_summary_by_account_by_event_name
	      WHERE USER = 'blog' AND HOST NOT IN ('localhost', '127.0.0.1') GROUP BY 1
	     UNION ALL
	     SELECT 'new connection', SUM(TOTAL_CONNECTIONS) FROM performance_schema.accounts
	      WHERE USER = 'blog' AND HOST NOT IN ('localhost', '127.0.0.1')"
}

sql "SET GLOBAL log_output = 'TABLE'"

for app in php:8301 php-persistent:8302 rust:8303; do
	name="${app%%:*}"
	port="${app##*:}"

	# Enough requests first that every PHP-FPM worker has served one, so connections and prepared
	# statements exist before counting starts.
	for _ in $(seq 100); do curl -s -o /dev/null "http://localhost:$port/articles/5"; done

	before=$(counts)
	sql "TRUNCATE mysql.general_log; SET GLOBAL general_log = ON"
	curl -s -o /dev/null "http://localhost:$port/articles/5"
	sql "SET GLOBAL general_log = OFF"
	after=$(counts)

	echo "== $name"
	sql "SELECT CONCAT('  ', CONVERT(argument USING utf8mb4)) FROM mysql.general_log
	      WHERE user_host LIKE 'blog%' AND command_type IN ('Query', 'Prepare', 'Execute') ORDER BY event_time"
	awk -F'\t' 'NR == FNR { seen[$1] = $2; next }
	            $2 > seen[$1] { printf "%s%s x%d", (found++ ? ", " : "  commands: "), $1, $2 - seen[$1] }
	            END { print "" }' <(echo "$before") <(echo "$after")
done
