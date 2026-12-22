#!/usr/bin/env bash
# Exercise physical WAL recovery using only disposable clusters.
set -euo pipefail
: "${PG_BIN:?Set PG_BIN to PostgreSQL bin}"
root=$(mktemp -d /tmp/r09-restore-XXXXXXXX)
port=55437
pg="$PG_BIN/pg_ctl"
active=
cleanup(){
 if [[ -n "$active" ]]; then "$pg" -D "$active" -m fast -w stop; fi
 rm -rf -- "$root"
}
trap cleanup EXIT
mkdir "$root/wal"
"$PG_BIN/initdb" -D "$root/primary" -U postgres -A trust -E UTF8 --locale=C
cat >> "$root/primary/postgresql.conf" <<EOF
archive_mode = on
archive_command = 'test ! -f $root/wal/%f && cp %p $root/wal/%f'
wal_level = replica
unix_socket_directories = ''
listen_addresses = '127.0.0.1'
port = $port
EOF
start(){
 "$pg" -D "$1" -l "$root/server.log" -w start
 active=$1
}
stop(){
 "$pg" -D "$active" -m fast -w stop
 active=
}
export R09_POSTGRES="postgres://postgres@127.0.0.1:$port/postgres"
start "$root/primary"
bun db/storage/recovery.e2e.ts
stop
cp -a "$root/primary" "$root/snapshot"
start "$root/primary"
bun -e '
 const db = new Bun.SQL(process.env.R09_POSTGRES);
 await db.unsafe("CREATE TABLE restore_test (id int PRIMARY KEY)");
 await db.unsafe("INSERT INTO restore_test VALUES (1)");
 await db.unsafe("SELECT pg_create_restore_point($$r09_verified$$)");
 await db.unsafe("INSERT INTO restore_test VALUES (2)");
 await db.unsafe("SELECT pg_switch_wal()");
 await db.close()'
stop
cat >> "$root/snapshot/postgresql.conf" <<EOF
archive_mode = off
restore_command = 'cp $root/wal/%f %p'
recovery_target_name = 'r09_verified'
recovery_target_action = 'promote'
EOF
touch "$root/snapshot/recovery.signal"
start "$root/snapshot"
bun -e '
 const db=new Bun.SQL(process.env.R09_POSTGRES);
 const rows=await db.unsafe("SELECT id FROM restore_test ORDER BY id");
 if(rows.length!==1 || rows[0].id!==1) throw Error("WAL target mismatch");
 await db.close();
 console.log("PostgreSQL named recovery point restored exactly one committed row")'
