-- MASSLAB 실행 (창 없음, Mac): 웹 + 계산 워커를 터미널 없이 띄운다. 준비되면 실행기(runtime.mjs)가 브라우저를 연다.
-- 끄려면 같은 폴더의 'MASSLAB 종료 (Mac)'. 실행 기록은 ~/.local/share/masslab/masslab.log
-- 고친 뒤에는 앱을 다시 만든다: bash app/scripts/mac/build.sh
on run
	set here to do shell script "dirname " & quoted form of POSIX path of (path to me)
	set appDir to here & "/app"
	set dataDir to (POSIX path of (path to home folder)) & ".local/share/masslab"
	set logf to dataDir & "/masslab.log"
	set stopf to dataDir & "/masslab.stop"

	-- 이미 떠 있으면 브라우저만 연다
	if my isUp() then
		open location "http://127.0.0.1:3000"
		return
	end if
	-- 로그인 셸(zsh -l)로 부른다: 앱에서 부르면 PATH 가 짧아 node 를 못 찾는다
	try
		do shell script "/bin/zsh -lc 'command -v node'"
	on error
		activate
		display dialog "Node.js 24 를 먼저 설치하세요: https://nodejs.org" buttons {"확인"} default button 1 with icon caution with title "MASSLAB"
		return
	end try
	do shell script "mkdir -p " & quoted form of dataDir & " && rm -f " & quoted form of stopf

	-- 실행기를 이 앱과 떼어 띄운다(앱은 준비될 때까지만 지켜보고 끝난다).
	-- 'cd && nohup … &' 로 쓰면 셸이 둘을 묶은 subshell 을 띄워 이 앱의 출력 파이프를 붙잡고, do shell script 가 끝나지 않는다
	set pid to do shell script "cd " & quoted form of appDir & " || exit 1; nohup /bin/zsh -lc 'exec node scripts/runtime.mjs start' > " & quoted form of logf & " 2>&1 < /dev/null & echo $!"
	activate -- 다른 창 뒤에 뜨지 않게
	display dialog "MASSLAB 을 시작합니다. 준비되면 브라우저가 열립니다." & return & "처음 한 번은 설치 때문에 몇 분 걸립니다." & return & return & "끌 때는 'MASSLAB 종료 (Mac)' 를 누르세요." buttons {"확인"} default button 1 with title "MASSLAB" giving up after 4
	repeat
		if my isUp() then return
		try
			do shell script "kill -0 " & pid
		on error
			exit repeat
		end try
		delay 2
	end repeat
	-- 준비되기 전에 멈췄다. 종료 앱으로 끈 경우(masslab.stop)는 알리지 않는다
	if (do shell script "test -e " & quoted form of stopf & " && echo y || echo n") is "n" then
		activate
		set r to display dialog "MASSLAB 이 시작하지 못했습니다." & return & "실행 기록을 열까요?" & return & logf buttons {"닫기", "기록 열기"} default button 2 with icon caution with title "MASSLAB"
		if button returned of r is "기록 열기" then do shell script "open -e " & quoted form of logf
	end if
end run

on isUp()
	try
		return (do shell script "curl -s -o /dev/null -m 2 -w '%{http_code}' http://127.0.0.1:3000/login") is "200"
	on error
		return false
	end try
end isUp
