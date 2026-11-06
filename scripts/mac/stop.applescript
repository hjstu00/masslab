-- MASSLAB 종료 (Mac): 'MASSLAB 실행 (Mac)' 으로 띄운 웹 + 계산 워커를 끈다.
-- 고친 뒤에는 앱을 다시 만든다: bash app/scripts/mac/build.sh
on run
	set appDir to (do shell script "dirname " & quoted form of POSIX path of (path to me)) & "/app"
	try
		do shell script "cd " & quoted form of appDir & " && /bin/zsh -lc 'node scripts/runtime.mjs stop'"
		set msg to "MASSLAB 을 껐습니다."
	on error errText number n
		if n is 3 then
			set msg to "실행 중인 MASSLAB 이 없습니다."
		else
			set msg to "끄지 못했습니다: " & errText
		end if
	end try
	activate
	display dialog msg buttons {"확인"} default button 1 with title "MASSLAB" giving up after 3
end run
