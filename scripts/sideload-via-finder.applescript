-- 智办 AI · 通过访达（Finder）把插件清单复制到 Office 侧载目录。
-- macOS 会保护 Office 容器目录；访达有权限写入，而终端默认没有。
-- 用法：osascript scripts/sideload-via-finder.applescript /绝对路径/manifest.xml

on run argv
	if (count of argv) < 1 then error "缺少 manifest.xml 的路径"
	set manifestPath to item 1 of argv
	set manifestFile to (POSIX file manifestPath) as alias
	set homePath to POSIX path of (path to home folder)
	set appSpecs to {{"Word", "com.microsoft.Word"}, {"Excel", "com.microsoft.Excel"}, {"PowerPoint", "com.microsoft.Powerpoint"}}
	set okNames to {}
	set skipNames to {}
	set failedNames to {}

	tell application "Finder"
		repeat with spec in appSpecs
			set appName to item 1 of spec
			set containerName to item 2 of spec
			set containerPath to homePath & "Library/Containers/" & containerName & "/Data/Documents"
			set docsFolder to missing value
			try
				set docsFolder to (POSIX file containerPath) as alias
			on error
				set end of skipNames to appName
			end try
			if docsFolder is not missing value then
				try
					set wefPath to containerPath & "/wef"
					set wefFolder to missing value
					try
						set wefFolder to (POSIX file wefPath) as alias
					on error
						set wefFolder to make new folder at docsFolder with properties {name:"wef"}
					end try
					set copiedFile to duplicate manifestFile to wefFolder with replacing
					if (name of copiedFile) is not "ZhibanAI.manifest.xml" then
						set name of copiedFile to "ZhibanAI.manifest.xml"
					end if
					set end of okNames to appName
				on error errMsg
					set end of failedNames to appName & "：" & errMsg
				end try
			end if
		end repeat
	end tell

	set reportLines to {}
	if (count of okNames) > 0 then set end of reportLines to "✓ 已通过访达侧载：" & my joinList(okNames, "、")
	if (count of skipNames) > 0 then set end of reportLines to "• 已跳过（尚未安装或首次打开）：" & my joinList(skipNames, "、")
	if (count of failedNames) > 0 then set end of reportLines to "✗ 复制失败：" & my joinList(failedNames, "；")
	if (count of reportLines) is 0 then return "没有可侧载的 Office 应用。"
	return my joinList(reportLines, linefeed)
end run

on joinList(theItems, theDelimiter)
	set oldDelimiters to AppleScript's text item delimiters
	set AppleScript's text item delimiters to theDelimiter
	set joinedText to theItems as text
	set AppleScript's text item delimiters to oldDelimiters
	return joinedText
end joinList
