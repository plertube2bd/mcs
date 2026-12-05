@echo off
rem MC# installer for Windows.
rem
rem   install.cmd                 install (or update) the "mcs" command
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
set "HERE=%~dp0"
set "PREFIX=%LOCALAPPDATA%\mcs"
set "MODE=install"
set "YES=0"
set "NOPATH=0"
set "AUTOCHECK="
set "FROMGITHUB=0"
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
if /i "%~1"=="--no-update-check" set "AUTOCHECK=0" & goto next
if /i "%~1"=="--from-github" set "FROMGITHUB=1" & goto next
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

rem ------------------------------------------------------------------ 1. requirements
echo.
echo [1/5] Checking requirements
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
echo [2/5] Getting the source
set "COMMIT="
if "%FROMGITHUB%"=="1" goto download
if not exist "%HERE%src\Mcs.Compiler\Mcs.Compiler.csproj" goto download
set "SRC=%HERE:~0,-1%"
if not exist "%SRC%\.git" goto source_nogit
where git >nul 2>&1 || goto source_nogit
git -C "%SRC%" rev-parse HEAD > "%TMPD%\sha" 2>nul && set /p COMMIT=<"%TMPD%\sha"
set UPDATE=git -C "%SRC%" pull, then run "%SRC%\install.cmd"
goto source_ok
:source_nogit
if exist "%SRC%\VERSION_COMMIT" set /p COMMIT=<"%SRC%\VERSION_COMMIT"
set "UPDATE=download %REPO_URL% again and run install.cmd"
:source_ok
echo   [ok] Source: "%SRC%"
goto source_done

:download
where curl >nul 2>&1 || goto no_tools
where tar >nul 2>&1 || goto no_tools
echo     Downloading the latest MC# from GitHub...
set "REF=main"
curl -fsSL --connect-timeout 10 -A mcs-installer -H "Accept: application/vnd.github.sha" -o "%TMPD%\sha" "%API_URL%/commits/main" 2>nul && set /p COMMIT=<"%TMPD%\sha"
if defined COMMIT set "REF=%COMMIT%"
curl -fsSL --connect-timeout 10 -A mcs-installer -o "%TMPD%\mcs.zip" "%REPO_URL%/archive/%REF%.zip"
if errorlevel 1 echo   [x] Download failed. Check your internet connection.& goto fail
mkdir "%TMPD%\src"
tar -xf "%TMPD%\mcs.zip" -C "%TMPD%\src"
if errorlevel 1 echo   [x] The downloaded archive could not be unpacked.& goto fail
set "SRC="
for /d %%D in ("%TMPD%\src\mcs-*") do set "SRC=%%D"
if not defined SRC echo   [x] The downloaded archive has an unexpected layout.& goto fail
set "UPDATE=download install.cmd from %REPO_URL% and run it"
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
echo [3/5] Update check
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
echo [4/5] Building and installing
if not exist "%LIB%" goto lib_free
if exist "%LIB%\mcs.dll" goto lib_free
echo   [x] "%LIB%" exists but is not an MC# installation; it was left alone. Use --prefix.
goto fail
:lib_free
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
set "DOTNET_NOLOGO=1"
echo     This takes about a minute the first time (NuGet packages are downloaded).
if exist "%LIB%.new" rmdir /s /q "%LIB%.new"
"%DOTNET%" publish "%SRC%\src\Mcs.Compiler" -c Release -o "%LIB%.new" -v q -nologo > "%TMPD%\build.log" 2>&1
if errorlevel 1 goto build_failed
> "%LIB%.new\install.info" echo commit=%COMMIT%
setlocal EnableDelayedExpansion
>> "!LIB!.new\install.info" echo update=!UPDATE!
endlocal
>> "%LIB%.new\install.info" echo auto=%AUTOCHECK%
if exist "%LIB%" rmdir /s /q "%LIB%"
if exist "%LIB%" echo   [x] The old version is in use. Close programs running mcs (VS Code?) and try again.& goto fail
move "%LIB%.new" "%LIB%" >nul || goto fail
if not exist "%BINDIR%" mkdir "%BINDIR%" || goto fail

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
echo   [ok] Installed: "%BINDIR%\mcs.cmd"

> "%TMPD%\hello.mcs" echo public static void Main() { m.Console.WriteLine("ok"); }
set "MCS_NO_UPDATE_CHECK=1"
call "%BINDIR%\mcs.cmd" "%TMPD%\hello.mcs" -o "%TMPD%\hello" > "%TMPD%\verify.log" 2>&1
if errorlevel 1 goto verify_failed
set "MCS_NO_UPDATE_CHECK="
echo   [ok] A test program compiles

rem ------------------------------------------------------------------ 5. PATH
echo.
echo [5/5] PATH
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

rem call :ask "question" y   -> errorlevel 0 = yes, 1 = no
:ask
if "%YES%"=="1" exit /b 0
set "REPLY=%~2"
set /p "REPLY=  [?] %~1 [Y/n] "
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
echo   --no-update-check     turn off the once-a-day update check
echo   --from-github         install GitHub main instead of the source next to this script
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
