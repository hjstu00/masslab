#!/bin/bash
# Mac 창 없는 실행기 앱 2개를 만든다(02_MASSLAB 폴더에 'MASSLAB 실행 (Mac).app', 'MASSLAB 종료 (Mac).app').
# 원본: 이 폴더의 start.applescript, stop.applescript. 다른 Mac 에서 앱이 안 열리면(OneDrive 가 실행 권한을 지운 경우 등) 다시 돌린다.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
out="$(cd "$here/../../.." && pwd)"
osacompile -o "$out/MASSLAB 실행 (Mac).app" "$here/start.applescript"
osacompile -o "$out/MASSLAB 종료 (Mac).app" "$here/stop.applescript"
echo "만듦: $out/MASSLAB 실행 (Mac).app, MASSLAB 종료 (Mac).app"
