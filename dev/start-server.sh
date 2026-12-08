#!/usr/bin/env bash
# Starts the local test database (port 3317) and the PHP API server (http://127.0.0.1:8090). Local testing only.
# The web app: `cd client && npm run dev` (http://127.0.0.1:5173, proxies /api to 8090) or `npm run build` (then served on 8090).
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.dev/mariadb-data"
if ! /c/xampp/mysql/bin/mysql.exe -h127.0.0.1 -P3317 -uroot -pdevroot -e "SELECT 1" >/dev/null 2>&1; then
  /c/xampp/mysql/bin/mysqld.exe --defaults-file="$DATA/my.ini" --bind-address=127.0.0.1 --console > "$ROOT/.dev/mariadb.log" 2>&1 &
  sleep 4
fi
exec /c/xampp/php/php.exe -d extension=gd -d extension=zip -d extension=sodium -d upload_max_filesize=8M -d post_max_size=64M -d max_file_uploads=60 \
  -S 127.0.0.1:8090 -t "$ROOT/server" "$ROOT/dev/router.php"
