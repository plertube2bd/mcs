@echo off
rem MC# installer for Windows.
rem
rem   install.cmd                 install (or update) the "mcs" command: the ready-made release, or in a git
rem                               checkout a build of its source
rem   install.cmd --uninstall     remove it
rem   install.cmd --help          all options
rem
rem This file is kept ASCII with CRLF line endings: cmd.exe misreads anything else.
rem Linux: install.sh. macOS: install.zsh.

setlocal EnableExtensions DisableDelayedExpansion
rem UTF-8, so that paths written to install.info survive; the old code page is restored on exit
set "OLDCP="
for /f "tokens=2 delims=:." %%C in ('chcp 2^>nul') do set "OLDCP=%%C"
chcp 65001 >nul 2>&1

set "REPO_URL=https://github.com/plertube2bd/mcs"
set "API_URL=https://api.github.com/repos/plertube2bd/mcs"
rem MCS_RELEASE_URL: a mirror, or file:///... to try a package
if not defined MCS_RELEASE_URL set "MCS_RELEASE_URL=%REPO_URL%/releases/latest/download"
set "HERE=%~dp0"
rem Windows' own: the tar of Git Bash or MSYS2 cannot unpack a ZIP
set "CURL=%SystemRoot%\System32\curl.exe"
set "TAR=%SystemRoot%\System32\tar.exe"
set "PREFIX=%LOCALAPPDATA%\mcs"
set "MODE=install"
set "YES=0"
set "NOPATH=0"
set "NOVSCODE=0"
set "AUTOCHECK="
set "FROMGITHUB=0"
set "WAY="
set "QUICK=0"
set "RELEASE="
set "COMMIT="
set "RESULT=1"
set "TMPD="

rem Started by double-click? Then keep the window open at the end.
set "DOUBLE=0"
echo %cmdcmdline% | "%SystemRoot%\System32\findstr.exe" /i /c:"%~nx0" >nul 2>&1 && set "DOUBLE=1"

:parse
if "%~1"=="" goto parsed
if /i "%~1"=="-y" set "YES=1" & goto next
if /i "%~1"=="--yes" set "YES=1" & goto next
if /i "%~1"=="--uninstall" set "MODE=uninstall" & goto next
if /i "%~1"=="--no-path" set "NOPATH=1" & goto next
if /i "%~1"=="--no-vscode" set "NOVSCODE=1" & goto next
if /i "%~1"=="--no-update-check" set "AUTOCHECK=0" & goto next
if /i "%~1"=="--prebuilt" set "WAY=release" & goto next
if /i "%~1"=="--build" set "WAY=build" & goto next
if /i "%~1"=="--from-github" set "FROMGITHUB=1" & set "WAY=build" & goto next
if /i "%~1"=="-h" goto usage
if /i "%~1"=="--help" goto usage
if /i "%~1"=="/?" goto usage
if /i "%~1"=="--prefix" goto prefix
echo   [x] Unknown option: %1
goto usage_error
:prefix
if "%~2"=="" echo   [x] --prefix needs a folder.& goto usage_error
set "PREFIX=%~f2"
shift
:next
shift
goto parse
:parsed

set "LIB=%PREFIX%\lib"
set "BINDIR=%PREFIX%\bin"

echo.
echo MC# installer for Windows
set "TMPD=%TEMP%\mcs-install-%RANDOM%%RANDOM%"
mkdir "%TMPD%" || goto fail

if "%MODE%"=="uninstall" goto uninstall

echo     Install folder: "%PREFIX%"   (no administrator rights needed)

if not exist "%LIB%" goto lib_free
if exist "%LIB%\mcs.dll" goto lib_free
echo   [x] "%LIB%" exists but is not an MC# installation; it was left alone. Use --prefix.
goto fail
:lib_free

rem A git checkout is for working on MC#: build it. Everyone else gets the release.
if defined WAY goto way_known
set "WAY=release"
if exist "%HERE%src\Mcs.Compiler\Mcs.Compiler.csproj" if exist "%HERE%.git" set "WAY=build"
:way_known
if "%WAY%"=="build" goto build_way

rem ------------------------------------------------------------------ release (ready-made, with its own .NET and Python)
echo.
echo [1/4] Downloading MC#
set "STEP_PATH=[3/4]"
set "STEP_CODE=[4/4]"
rem Windows on ARM runs the x64 build
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%ARCH%"=="x86" echo   [!] There is no ready-made MC# for 32-bit Windows.& goto release_failed
if not exist "%CURL%" goto release_failed
if not exist "%TAR%" goto release_failed
echo     About 60 MB; .NET and Python are included.
call :release_asset mcs-win32-x64.zip
if errorlevel 2 goto fail
if errorlevel 1 echo   [!] The release could not be downloaded.& goto release_failed
mkdir "%TMPD%\unpacked"
"%TAR%" -xf "%TMPD%\mcs-win32-x64.zip" -C "%TMPD%\unpacked"
if errorlevel 1 echo   [x] The downloaded archive could not be unpacked.& goto fail
"%TMPD%\unpacked\mcs\mcs.exe" --version >nul 2>&1
rem not "if errorlevel 1": the exit codes of crashes are negative
if not "%errorlevel%"=="0" echo   [!] The ready-made MC# does not run on this system.& goto release_failed
for /f "usebackq tokens=1,* delims==" %%A in ("%TMPD%\unpacked\mcs\build.info") do (
    if "%%A"=="commit" set "COMMIT=%%B"
    if "%%A"=="release" set "RELEASE=%%B"
)
set "UPDATE=download install.cmd from %REPO_URL%/releases/latest and run it"
echo   [ok] Downloaded and checked: MC# %RELEASE:v=%
rem From here on the defaults are taken without asking, except for the daily request to GitHub: that stays off
rem unless an earlier installation (or --yes) allowed it.
set "QUICK=1"
if defined AUTOCHECK goto release_check_known
if exist "%LIB%\install.info" for /f "usebackq tokens=1,* delims==" %%A in ("%LIB%\install.info") do if "%%A"=="auto" set "AUTOCHECK=%%B"
if "%YES%"=="1" set "AUTOCHECK=1"
:release_check_known
if not "%AUTOCHECK%"=="1" set "AUTOCHECK=0"
echo.
echo [2/4] Installing
if not exist "%PREFIX%" mkdir "%PREFIX%"
if exist "%LIB%.new" rmdir /s /q "%LIB%.new"
rem not move: that cannot take a folder to another drive
xcopy "%TMPD%\unpacked\mcs" "%LIB%.new\" /e /i /q /h /y >nul || goto fail
goto place
:release_failed
echo   [!] Building from source instead.

:build_way
set "STEP_PATH=[5/6]"
set "STEP_CODE=[6/6]"

rem ------------------------------------------------------------------ 1. requirements
echo.
echo [1/6] Checking requirements
call :find_dotnet
if defined DOTNET goto dotnet_ok
echo   [!] The .NET 8 SDK was not found. MC# needs it to build and run.
where winget >nul 2>&1 || goto dotnet_manual
call :ask "Install it now with winget? (Microsoft's package manager; Windows may ask for permission)" y
if errorlevel 1 goto dotnet_manual
winget install --id Microsoft.DotNet.SDK.8 --exact --accept-source-agreements --accept-package-agreements
call :find_dotnet
if defined DOTNET goto dotnet_ok
:dotnet_manual
echo       Install the .NET 8 SDK, then run this installer again:
echo         https://dotnet.microsoft.com/download/dotnet/8.0
goto fail
:dotnet_ok
echo   [ok] .NET SDK: "%DOTNET%"
call :find_python
if defined PYTHON goto python_ok
echo   [!] Python 3 was not found. Building works; only "mcs run" (the simulator) needs it.
echo       later: winget install Python.Python.3.12
goto python_done
:python_ok
echo   [ok] Python 3 (for "mcs run")
:python_done

rem ------------------------------------------------------------------ 2. source
echo.
echo [2/6] Getting the source
if "%FROMGITHUB%"=="1" goto download
if not exist "%HERE%src\Mcs.Compiler\Mcs.Compiler.csproj" goto download
set "SRC=%HERE:~0,-1%"
if not exist "%SRC%\.git" goto source_nogit
where git >nul 2>&1 || goto source_nogit
git -C "%SRC%" rev-parse HEAD > "%TMPD%\sha" 2>nul && set /p COMMIT=<"%TMPD%\sha"
set UPDATE=git -C "%SRC%" pull, then run "%SRC%\install.cmd" --build
goto source_ok
:source_nogit
if exist "%SRC%\VERSION_COMMIT" set /p COMMIT=<"%SRC%\VERSION_COMMIT"
set "UPDATE=download %REPO_URL% again and run install.cmd --build"
:source_ok
echo   [ok] Source: "%SRC%"
goto source_done

:download
if not exist "%CURL%" goto no_tools
if not exist "%TAR%" goto no_tools
echo     Downloading the latest MC# from GitHub...
set "REF=main"
"%CURL%" -fsSL --connect-timeout 10 -A mcs-installer -H "Accept: application/vnd.github.sha" -o "%TMPD%\sha" "%API_URL%/commits/main" 2>nul && set /p COMMIT=<"%TMPD%\sha"
if defined COMMIT set "REF=%COMMIT%"
"%CURL%" -fsSL --connect-timeout 10 -A mcs-installer -o "%TMPD%\mcs.zip" "%REPO_URL%/archive/%REF%.zip"
if errorlevel 1 echo   [x] Download failed. Check your internet connection.& goto fail
mkdir "%TMPD%\src"
"%TAR%" -xf "%TMPD%\mcs.zip" -C "%TMPD%\src"
if errorlevel 1 echo   [x] The downloaded archive could not be unpacked.& goto fail
set "SRC="
for /d %%D in ("%TMPD%\src\mcs-*") do set "SRC=%%D"
if not defined SRC echo   [x] The downloaded archive has an unexpected layout.& goto fail
set "UPDATE=download install.cmd from %REPO_URL% and run it with --from-github"
echo   [ok] Downloaded
goto source_done
:no_tools
echo   [x] curl.exe and tar.exe are needed (Windows 10 1803 or newer).
echo       Or download %REPO_URL% as a ZIP, unpack it and run install.cmd inside.
goto fail
:source_done
rem keep only a real commit ID (VERSION_COMMIT of a plain copy holds a placeholder)
if defined COMMIT for /f "delims=0123456789abcdefABCDEF" %%X in ("%COMMIT%") do set "COMMIT="

rem ------------------------------------------------------------------ 3. update check
echo.
echo [3/6] Update check
if defined COMMIT goto check_known
set "AUTOCHECK=0"
echo   [!] The version of this source is unknown, so updates cannot be checked.
goto check_done
:check_known
if defined AUTOCHECK goto check_done
echo     mcs can look once a day whether GitHub main has changed.
echo     Only the commit ID is sent, and nothing happens without internet.
set "AUTOCHECK=1"
call :ask "Turn the daily check on?" y
if errorlevel 1 set "AUTOCHECK=0"
:check_done
if "%AUTOCHECK%"=="1" echo   [ok] Daily update check: on
if "%AUTOCHECK%"=="0" echo   [ok] Daily update check: off ("mcs update-check" checks by hand)

rem ------------------------------------------------------------------ 4. build
echo.
echo [4/6] Building and installing
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
set "DOTNET_NOLOGO=1"
echo     This takes about a minute the first time (NuGet packages are downloaded).
if exist "%LIB%.new" rmdir /s /q "%LIB%.new"
"%DOTNET%" publish "%SRC%\src\Mcs.Compiler" -c Release -o "%LIB%.new" -v q -nologo > "%TMPD%\build.log" 2>&1
if errorlevel 1 goto build_failed

:place
> "%LIB%.new\install.info" echo commit=%COMMIT%
if defined RELEASE >> "%LIB%.new\install.info" echo release=%RELEASE%
setlocal EnableDelayedExpansion
>> "!LIB!.new\install.info" echo update=!UPDATE!
endlocal
>> "%LIB%.new\install.info" echo auto=%AUTOCHECK%
if exist "%LIB%\vscode.txt" copy /y "%LIB%\vscode.txt" "%LIB%.new\" >nul
if exist "%LIB%" rmdir /s /q "%LIB%"
if exist "%LIB%" echo   [x] The old version is in use. Close programs running mcs (VS Code?) and try again.& goto fail
move "%LIB%.new" "%LIB%" >nul || goto fail
if not exist "%BINDIR%" mkdir "%BINDIR%" || goto fail

if not defined RELEASE goto launcher_dotnet
> "%BINDIR%\mcs.cmd" echo @echo off
>> "%BINDIR%\mcs.cmd" echo rem MC# compiler launcher, written by install.cmd
>> "%BINDIR%\mcs.cmd" echo "%%~dp0..\lib\mcs.exe" %%*
goto launcher_done
:launcher_dotnet
rem Write the launcher with environment variables where possible: user names may not be ASCII.
set "DOTNET_LINE=%DOTNET%"
if /i "%DOTNET%"=="%USERPROFILE%\.dotnet\dotnet.exe" set "DOTNET_LINE=%%USERPROFILE%%\.dotnet\dotnet.exe"
> "%BINDIR%\mcs.cmd" echo @echo off
>> "%BINDIR%\mcs.cmd" echo rem MC# compiler launcher, written by install.cmd
>> "%BINDIR%\mcs.cmd" echo setlocal
>> "%BINDIR%\mcs.cmd" echo set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
setlocal EnableDelayedExpansion
>> "!BINDIR!\mcs.cmd" echo "!DOTNET_LINE!" "%%~dp0..\lib\mcs.dll" %%*
endlocal
:launcher_done
echo   [ok] Installed: "%BINDIR%\mcs.cmd"

> "%TMPD%\hello.mcs" echo public static void Main() { m.Console.WriteLine("ok"); }
set "MCS_NO_UPDATE_CHECK=1"
call "%BINDIR%\mcs.cmd" "%TMPD%\hello.mcs" -o "%TMPD%\hello" > "%TMPD%\verify.log" 2>&1
if not "%errorlevel%"=="0" goto verify_failed
set "MCS_NO_UPDATE_CHECK="
echo   [ok] A test program compiles
if defined RELEASE echo     Updates: "mcs update-check" looks for a newer release; running this installer again installs it.

rem ------------------------------------------------------------------ 5. PATH
echo.
echo %STEP_PATH% PATH
set "MCS_BIN=%BINDIR%"
if "%NOPATH%"=="1" goto path_manual
call :ask "Add the mcs folder to your user PATH?" y
if errorlevel 1 goto path_manual
rem Not setx: it cuts PATH at 1024 characters. The registry value is edited without expanding %%VARS%%.
powershell -NoProfile -Command "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true); $p=[string]$k.GetValue('Path','','DoNotExpandEnvironmentNames'); $d=$env:MCS_BIN; if(($p -split ';') -notcontains $d){ $k.SetValue('Path', ($p.TrimEnd(';')+';'+$d).TrimStart(';'), 'ExpandString'); [Environment]::SetEnvironmentVariable('MCS_PATH_CHANGED','1','User'); [Environment]::SetEnvironmentVariable('MCS_PATH_CHANGED',$null,'User') }"
if errorlevel 1 goto path_manual
echo   [ok] PATH updated. Open a NEW terminal to use "mcs".
goto path_done
:path_manual
echo       Add this folder to PATH yourself: "%BINDIR%"
:path_done

rem ------------------------------------------------------------------ 6. VS Code extension
rem Optional: whatever goes wrong here, MC# itself stays installed.
echo.
echo %STEP_CODE% VS Code extension
if "%NOVSCODE%"=="1" echo       Skipped (--no-vscode).& goto vscode_done
call :find_editor code "%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd" "%ProgramFiles%\Microsoft VS Code\bin\code.cmd"
set "ED1=%EDITOR%"
call :find_editor code-insiders "%LOCALAPPDATA%\Programs\Microsoft VS Code Insiders\bin\code-insiders.cmd" "%ProgramFiles%\Microsoft VS Code Insiders\bin\code-insiders.cmd"
set "ED2=%EDITOR%"
call :find_editor codium "%LOCALAPPDATA%\Programs\VSCodium\bin\codium.cmd" "%ProgramFiles%\VSCodium\bin\codium.cmd"
set "ED3=%EDITOR%"
if not defined ED1 if not defined ED2 if not defined ED3 echo       VS Code was not found: skipped.& goto vscode_done
if defined RELEASE goto vscode_add
if not defined PYTHON goto vscode_tools
where npm >nul 2>&1 || goto vscode_tools
:vscode_add
if defined ED1 call :add_extension "%ED1%"
if defined ED2 call :add_extension "%ED2%"
if defined ED3 call :add_extension "%ED3%"
goto vscode_done
:vscode_tools
echo   [!] Building the extension needs Python 3 and Node.js (npm): skipped.
echo       later: winget install Python.Python.3.12 OpenJS.NodeJS.LTS, then run this installer again
:vscode_done

echo.
echo Done!
echo     Try it in a new terminal:
echo       mcs run hello.mcs
echo     where hello.mcs contains:  public static void Main() { m.Console.WriteLine("hi"); }
echo     Tutorial: %REPO_URL%/blob/main/docs/tutorial/README.md
echo     Korean:   %REPO_URL%/blob/main/docs/ko/tutorial/README.md
echo     Remove:   install.cmd --uninstall
if not "%AUTOCHECK%"=="1" goto success
echo.
call "%BINDIR%\mcs.cmd" update-check
goto success

:build_failed
type "%TMPD%\build.log"
if exist "%LIB%.new" rmdir /s /q "%LIB%.new"
"%SystemRoot%\System32\findstr.exe" /c:"NU1301" /c:"Unable to load the service index" "%TMPD%\build.log" >nul && echo   [x] NuGet could not be reached: the first build needs internet.
echo   [x] The build failed (messages above). Your previous installation is unchanged.
goto fail
:verify_failed
type "%TMPD%\verify.log"
echo   [x] mcs was installed but a test compile failed.
goto fail

rem ------------------------------------------------------------------ uninstall
:uninstall
echo.
echo [1/1] Removing MC#
set "FOUND=0"
rem only the editors this installer put the extension into
if exist "%LIB%\vscode.txt" for /f "usebackq delims=" %%E in ("%LIB%\vscode.txt") do call :remove_extension "%%E"
if exist "%LIB%\mcs.dll" rmdir /s /q "%LIB%" & set "FOUND=1"
if exist "%BINDIR%\mcs.cmd" del /q "%BINDIR%\mcs.cmd" & set "FOUND=1"
if exist "%BINDIR%" rmdir "%BINDIR%" 2>nul
if exist "%LOCALAPPDATA%\mcs-update-check" del /q "%LOCALAPPDATA%\mcs-update-check"
if "%FOUND%"=="0" echo   [!] Nothing was installed under "%PREFIX%".
if "%FOUND%"=="1" echo   [ok] Removed.
set "MCS_BIN=%BINDIR%"
if "%NOPATH%"=="1" goto uninstall_done
if "%FOUND%"=="0" goto uninstall_done
call :ask "Remove the mcs folder from your user PATH?" y
if errorlevel 1 goto uninstall_done
powershell -NoProfile -Command "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true); $p=[string]$k.GetValue('Path','','DoNotExpandEnvironmentNames'); $d=$env:MCS_BIN; if(($p -split ';') -contains $d){ $k.SetValue('Path', (($p -split ';' | Where-Object { $_ -ne $d }) -join ';'), 'ExpandString') }"
:uninstall_done
echo     .NET and your projects were not touched.
goto success

rem ------------------------------------------------------------------ helpers

rem call :release_asset NAME   -> %TMPD%\NAME. errorlevel 1 = could not be downloaded, 2 = wrong checksum
:release_asset
if exist "%TMPD%\SHA256SUMS" goto sums_ready
"%CURL%" -fsSL --connect-timeout 10 -A mcs-installer -o "%TMPD%\SHA256SUMS" "%MCS_RELEASE_URL%/SHA256SUMS" 2>nul
if errorlevel 1 exit /b 1
:sums_ready
"%SystemRoot%\System32\findstr.exe" /l /c:"  %~1" "%TMPD%\SHA256SUMS" >nul
if errorlevel 1 exit /b 1
"%CURL%" -fL --progress-bar --connect-timeout 10 -A mcs-installer -o "%TMPD%\%~1" "%MCS_RELEASE_URL%/%~1"
if errorlevel 1 exit /b 1
set "MCS_NAME=%~1"
rem .NET classes instead of Get-FileHash: that is not found when this runs inside PowerShell 7
powershell -NoProfile -Command "$n=$env:MCS_NAME; $d=$env:TMPD+'\'; $b=[IO.File]::ReadAllBytes($d+$n); $h=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)).Replace('-',''); foreach($l in [IO.File]::ReadAllLines($d+'SHA256SUMS')){ if($l.EndsWith('  '+$n) -and $l.StartsWith($h+' ','OrdinalIgnoreCase')){ exit 0 } }; exit 1"
if not errorlevel 1 exit /b 0
echo   [x] %~1 does not match its checksum, so nothing of it was installed. Try again in a few minutes.
exit /b 2

rem Sets DOTNET to a dotnet.exe that has an SDK 8 or newer.
:find_dotnet
set "DOTNET="
call :try_dotnet "%USERPROFILE%\.dotnet\dotnet.exe"
call :try_dotnet "%ProgramFiles%\dotnet\dotnet.exe"
for /f "delims=" %%P in ('where dotnet 2^>nul') do call :try_dotnet "%%P"
exit /b 0
:try_dotnet
if defined DOTNET exit /b 0
if not exist "%~1" exit /b 0
"%~1" --list-sdks > "%TMPD%\sdks" 2>nul
rem each line starts with the SDK version: take its major number
for /f "usebackq tokens=1 delims=." %%V in ("%TMPD%\sdks") do if %%V GEQ 8 set "DOTNET=%~1"
exit /b 0

rem "python3" may be the Microsoft Store placeholder, so each candidate has to actually run.
:find_python
set "PYTHON="
py -3 -c "import sys" >nul 2>&1 && set "PYTHON=py -3" && exit /b 0
python -c "import sys; sys.exit(0 if sys.version_info[0]==3 else 1)" >nul 2>&1 && set "PYTHON=python" && exit /b 0
python3 -c "import sys" >nul 2>&1 && set "PYTHON=python3"
exit /b 0

rem call :find_editor name fallback1 fallback2   -> EDITOR is its .cmd, or undefined
:find_editor
set "EDITOR="
for /f "delims=" %%P in ('where %1.cmd 2^>nul') do if not defined EDITOR set "EDITOR=%%P"
if not defined EDITOR if exist "%~2" set "EDITOR=%~2"
if not defined EDITOR if exist "%~3" set "EDITOR=%~3"
exit /b 0

:add_extension
call :add_mcs_extension "%~1"
call :add_community "%~1"
exit /b 0

rem Optional and not ours: the community extension of commandberry (completion and hover for the Core API).
:add_community
call :ask "Also install 'MC# Library Support' by commandberry with %~nx1? A community extension, not part of MC#. It needs Microsoft's VS Code 1.150 or newer and also claims .mcs files." n
if errorlevel 1 exit /b 0
call "%~1" --install-extension commandberry.mcsharpsupport --force > "%TMPD%\vscode.log" 2>&1
if errorlevel 1 goto community_failed
echo   [ok] Installed commandberry.mcsharpsupport ("%~1"). It is not removed by --uninstall.
exit /b 0
:community_failed
type "%TMPD%\vscode.log"
echo   [!] It could not be installed: it is on Microsoft's marketplace only, not for VSCodium or Open VSX builds, and VS Code must be 1.150 or newer. Skipped.
exit /b 0

:add_mcs_extension
call :ask "Install the MC# extension (errors as you type, text and item editors) with %~nx1?" y
if errorlevel 1 exit /b 0
if exist "%TMPD%\mcs.vsix" goto vsix_ready
if not defined RELEASE goto vsix_build
call :release_asset mcs-language.vsix
if errorlevel 1 echo   [!] The extension could not be downloaded: skipped. MC# itself is installed.& exit /b 0
move "%TMPD%\mcs-language.vsix" "%TMPD%\mcs.vsix" >nul
goto vsix_ready
:vsix_build
echo     Building the extension (about a minute the first time)...
%PYTHON% "%SRC%\editors\vscode\install.py" --package --out "%TMPD%\mcs.vsix" > "%TMPD%\vscode.log" 2>&1
if errorlevel 1 goto vsix_failed
:vsix_ready
rem `call`: code is a batch file, without it this installer would not continue
call "%~1" --install-extension "%TMPD%\mcs.vsix" --force > "%TMPD%\vscode.log" 2>&1
if errorlevel 1 goto vsix_failed
echo   [ok] Extension installed ("%~1"). Restart VS Code.
if exist "%LIB%\vscode.txt" for /f "usebackq delims=" %%L in ("%LIB%\vscode.txt") do if /i "%%L"=="%~1" exit /b 0
setlocal EnableDelayedExpansion
set "ENTRY=%~1"
>> "!LIB!\vscode.txt" echo !ENTRY!
endlocal
exit /b 0
:vsix_failed
type "%TMPD%\vscode.log"
echo   [!] The extension was not installed. MC# itself is installed.
exit /b 0

:remove_extension
if not exist "%~1" exit /b 0
call :ask "Remove the MC# extension with %~nx1?" y
if errorlevel 1 exit /b 0
call "%~1" --uninstall-extension mcs.mcs-language >nul 2>&1
if errorlevel 1 echo   [!] The extension could not be removed with "%~1".& exit /b 0
echo   [ok] Removed the extension ("%~1")
exit /b 0

rem call :ask "question" y   -> errorlevel 0 = yes, 1 = no
:ask
if "%YES%"=="1" exit /b 0
if "%QUICK%"=="1" if /i "%~2"=="y" exit /b 0
if "%QUICK%"=="1" exit /b 1
set "REPLY=%~2"
set "HINT=[Y/n]"
if /i "%~2"=="n" set "HINT=[y/N]"
set /p "REPLY=  [?] %~1 %HINT% "
if /i "%REPLY:~0,1%"=="y" exit /b 0
exit /b 1

:usage_error
call :print_usage
call :restore_cp
exit /b 2
:usage
call :print_usage
call :restore_cp
exit /b 0
:restore_cp
if defined OLDCP chcp %OLDCP: =% >nul 2>&1
exit /b 0
:print_usage
echo MC# installer (Windows)
echo.
echo   install.cmd [options]
echo.
echo   -y, --yes             answer yes to every question
echo   --prefix DIR          where to install (default: %%LOCALAPPDATA%%\mcs)
echo   --uninstall           remove MC#
echo   --no-path             do not change the user PATH
echo   --no-vscode           do not install the VS Code extension
echo   --no-update-check     turn off the once-a-day update check
echo   --prebuilt            install the ready-made release, also inside a git checkout
echo   --build               build from source instead (needs the .NET 8 SDK)
echo   --from-github         download the source of GitHub main and build it
echo   -h, --help            this help
exit /b 0

:success
set "RESULT=0"
goto finish
:fail
set "RESULT=1"
echo.
echo Installation did not finish.
:finish
if defined TMPD if exist "%TMPD%" rmdir /s /q "%TMPD%"
if "%DOUBLE%"=="1" if "%YES%"=="0" pause
call :restore_cp
exit /b %RESULT%
