#!/usr/bin/env bash
# MC# installer for Linux.
#
#   ./install.sh                  install (or update) the `mcs` command: the ready-made release, or in a git checkout
#                                 a build of its source
#   ./install.sh --uninstall      remove it
#   ./install.sh --help           all options
#
# Only Bash features are used. macOS: install.zsh. Windows: install.cmd.

REPO_URL="https://github.com/plertube2bd/mcs"
API_URL="https://api.github.com/repos/plertube2bd/mcs"
RELEASE_URL="${MCS_RELEASE_URL:-$REPO_URL/releases/latest/download}"      # MCS_RELEASE_URL: a mirror, or file:///… to try a package
MARKER="# added by the MC# installer"

# ------------------------------------------------------------------ messages (Korean when the locale is Korean)

LANG_KO=0
case "${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}" in ko*) LANG_KO=1 ;; esac
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
    B=$'\e[1m' G=$'\e[32m' Y=$'\e[33m' R=$'\e[31m' N=$'\e[0m'
else
    B="" G="" Y="" R="" N=""
fi

t() { if [ "$LANG_KO" = 1 ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
say()  { printf '    %s\n' "$(t "$1" "$2")"; }
ok()   { printf '  %s✔%s %s\n' "$G" "$N" "$(t "$1" "$2")"; }
warn() { printf '  %s!%s %s\n' "$Y" "$N" "$(t "$1" "$2")"; }
step() { printf '\n%s[%s] %s%s\n' "$B" "$1" "$(t "$2" "$3")" "$N"; }
die()  { printf '\n  %s✘ %s%s\n' "$R" "$(t "$1" "$2")" "$N" >&2; exit 1; }

# ask "question (en)" "question (ko)" y|n  → 0 = yes. Reads the terminal even in `curl … | bash`.
ask() {
    local def="$3" hint reply=""
    if [ "$def" = y ]; then hint="[Y/n]"; else hint="[y/N]"; fi
    if [ "$ASSUME_YES" = 1 ]; then return 0; fi
    if [ "$QUICK" = 1 ]; then [ "$def" = y ]; return; fi                   # a release installs without questions
    if ! { : </dev/tty; } 2>/dev/null; then return 1; fi          # nobody to ask: change nothing
    printf '  %s?%s %s %s ' "$B" "$N" "$(t "$1" "$2")" "$hint" >/dev/tty
    IFS= read -r reply </dev/tty || reply=""
    case "${reply:-$def}" in [yY]*|ㅇ*|예*|네*) return 0 ;; *) return 1 ;; esac
}

have() { command -v "$1" >/dev/null 2>&1; }

# single-quoted for any POSIX shell (printf %q would write $'\355…' in the C locale, which sh cannot read)
sq() { local q="'\\''"; printf "'%s'" "${1//\'/$q}"; }

fetch() {   # fetch URL FILE [Accept header]
    if have curl; then curl "${FETCH_SHOW[@]}" -fL --connect-timeout 10 -A mcs-installer -H "Accept: ${3:-*/*}" -o "$2" "$1"
    elif have wget; then wget -q -T 20 -U mcs-installer --header="Accept: ${3:-*/*}" -O "$2" "$1"
    else die "curl or wget is needed to download files." "파일을 내려받으려면 curl 또는 wget이 필요합니다."
    fi
}

usage() {
    if [ "$LANG_KO" = 1 ]; then cat <<EOF
MC# 설치 도구 (Linux)

  ./install.sh [옵션]

  -y, --yes             묻지 않고 모두 "예"
  --prefix 폴더         설치 위치 (기본: ~/.local → ~/.local/bin/mcs)
  --uninstall           제거
  --no-path             셸 설정 파일(PATH)을 건드리지 않음
  --no-vscode           VS Code 확장을 설치하지 않음
  --no-update-check     하루 한 번 업데이트 확인을 끔
  --prebuilt            git 저장소 안에서도 미리 빌드된 릴리스를 설치
  --build               릴리스 대신 소스에서 빌드 (.NET 8 SDK 필요)
  --from-github         GitHub main의 소스를 내려받아 빌드
  -h, --help            이 도움말
EOF
    else cat <<EOF
MC# installer (Linux)

  ./install.sh [options]

  -y, --yes             answer yes to every question
  --prefix DIR          where to install (default: ~/.local → ~/.local/bin/mcs)
  --uninstall           remove MC#
  --no-path             do not touch shell configuration (PATH)
  --no-vscode           do not install the VS Code extension
  --no-update-check     turn off the once-a-day update check
  --prebuilt            install the ready-made release, also inside a git checkout
  --build               build from source instead (needs the .NET 8 SDK)
  --from-github         download the source of GitHub main and build it
  -h, --help            this help
EOF
    fi
}

# ------------------------------------------------------------------ .NET

# Sets DOTNET to a dotnet with an SDK 8 or newer.
find_dotnet() {
    local c
    for c in "$HOME/.dotnet/dotnet" "$(command -v dotnet 2>/dev/null || true)" /usr/share/dotnet/dotnet /usr/lib/dotnet/dotnet; do
        [ -n "$c" ] && [ -x "$c" ] || continue
        if "$c" --list-sdks 2>/dev/null | grep -E '^([89]|[1-9][0-9]+)\.' >/dev/null; then DOTNET="$c"; return 0; fi
    done
    return 1
}

dotnet_hint() {
    say "Install the .NET 8 SDK with one of these, then run this installer again:" "다음 중 하나로 .NET 8 SDK를 설치한 뒤 다시 실행해 주세요:"
    if have pacman; then say "  sudo pacman -S dotnet-sdk-8.0" "  sudo pacman -S dotnet-sdk-8.0"
    elif have apt-get; then say "  sudo apt-get install dotnet-sdk-8.0" "  sudo apt-get install dotnet-sdk-8.0"
    elif have dnf; then say "  sudo dnf install dotnet-sdk-8.0" "  sudo dnf install dotnet-sdk-8.0"
    elif have zypper; then say "  sudo zypper install dotnet-sdk-8.0" "  sudo zypper install dotnet-sdk-8.0"
    fi
    say "  https://dotnet.microsoft.com/download/dotnet/8.0" "  https://dotnet.microsoft.com/download/dotnet/8.0"
}

ensure_dotnet() {
    if find_dotnet; then ok ".NET SDK $("$DOTNET" --version 2>/dev/null) ($DOTNET)" ".NET SDK $("$DOTNET" --version 2>/dev/null) ($DOTNET)"; return; fi
    warn "The .NET 8 SDK was not found. MC# needs it to build and run." ".NET 8 SDK가 없습니다. MC#을 빌드하고 실행하려면 필요합니다."
    say "It can be installed into ~/.dotnet with Microsoft's official script (about 200 MB, no sudo)." "Microsoft 공식 스크립트로 ~/.dotnet 에 설치할 수 있습니다 (약 200 MB, sudo 불필요)."
    if ask "Install it now?" "지금 설치할까요?" y; then
        fetch https://dot.net/v1/dotnet-install.sh "$TMP/dotnet-install.sh" || die "Download failed. Check your internet connection." "내려받기에 실패했습니다. 인터넷 연결을 확인해 주세요."
        bash "$TMP/dotnet-install.sh" --channel 8.0 --install-dir "$HOME/.dotnet" || { dotnet_hint; die ".NET installation failed." ".NET 설치에 실패했습니다."; }
        find_dotnet || { dotnet_hint; die ".NET was installed but does not run (missing system libraries such as libicu?)." ".NET을 설치했지만 실행되지 않습니다 (libicu 같은 시스템 라이브러리가 없을 수 있습니다)."; }
        ok ".NET SDK installed" ".NET SDK 설치 완료"
    else
        dotnet_hint
        die "Stopped: .NET is required." "중단: .NET이 필요합니다."
    fi
}

check_python() {
    if have python3; then ok "Python 3 (for \`mcs run\`)" "Python 3 (\`mcs run\`에 사용)"; return; fi
    warn "Python 3 was not found. Building works; only \`mcs run\` (the simulator) needs it." "Python 3이 없습니다. 빌드는 되고, \`mcs run\`(시뮬레이터)에만 필요합니다."
    if have pacman; then say "later: sudo pacman -S python" "나중에 설치: sudo pacman -S python"
    elif have apt-get; then say "later: sudo apt-get install python3" "나중에 설치: sudo apt-get install python3"
    elif have dnf; then say "later: sudo dnf install python3" "나중에 설치: sudo dnf install python3"
    fi
}

# ------------------------------------------------------------------ release (ready-made, with its own .NET and Python)

sha256() {
    if have sha256sum; then sha256sum "$1" | cut -d' ' -f1
    elif have shasum; then shasum -a 256 "$1" | cut -d' ' -f1
    elif have openssl; then openssl dgst -sha256 -r "$1" | cut -d' ' -f1
    fi
}

# release_asset NAME → $TMP/NAME, checked against SHA256SUMS. 1 = could not be downloaded.
release_asset() {
    local want
    if [ ! -f "$TMP/SHA256SUMS" ]; then fetch "$RELEASE_URL/SHA256SUMS" "$TMP/SHA256SUMS" 2>/dev/null || { rm -f "$TMP/SHA256SUMS"; return 1; }; fi
    want="$(awk -v n="$1" '$2 == n { print $1 }' "$TMP/SHA256SUMS")"
    [ -n "$want" ] || return 1
    if [ -t 2 ]; then FETCH_SHOW=(--progress-bar); fi
    fetch "$RELEASE_URL/$1" "$TMP/$1" || { FETCH_SHOW=(-sS); return 1; }
    FETCH_SHOW=(-sS)
    if [ "$(sha256 "$TMP/$1")" != "$want" ]; then
        die "$1 does not match its checksum, so nothing of it was installed. Try again in a few minutes." "$1 의 체크섬이 맞지 않아 설치하지 않았습니다. 몇 분 뒤 다시 시도해 주세요."
    fi
}

# Unpacks the release to $TMP/publish and sets COMMIT, RELEASE and UPDATE_HINT. 1 = not available here: build instead.
get_release() {
    local target
    case "$(uname -m)" in
        x86_64|amd64) target=linux-x64 ;;
        aarch64|arm64) target=linux-arm64 ;;
        *) warn "There is no ready-made MC# for $(uname -m)." "$(uname -m) 용으로 미리 빌드된 MC#이 없습니다."; return 1 ;;
    esac
    say "Downloading MC# for $target (about 60 MB; .NET and Python are included)…" "$target 용 MC#을 내려받는 중 (약 60 MB, .NET과 Python 포함)…"
    if ! release_asset "mcs-$target.tar.gz"; then warn "The release could not be downloaded." "릴리스를 내려받지 못했습니다."; return 1; fi
    mkdir "$TMP/unpacked"
    tar -xzf "$TMP/mcs-$target.tar.gz" -C "$TMP/unpacked" || die "The downloaded archive could not be unpacked." "내려받은 압축 파일을 풀 수 없습니다."
    if ! MCS_NO_UPDATE_CHECK=1 "$TMP/unpacked/mcs/mcs" --version >/dev/null 2>&1; then
        warn "The ready-made MC# does not run on this system." "미리 빌드된 MC#이 이 시스템에서 실행되지 않습니다."; return 1
    fi
    mv "$TMP/unpacked/mcs" "$TMP/publish"
    COMMIT="$(sed -n 's/^commit=//p' "$TMP/publish/build.info")"
    RELEASE="$(sed -n 's/^release=//p' "$TMP/publish/build.info")"
    UPDATE_HINT="curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash"
    ok "Downloaded and checked: MC# ${RELEASE#v}" "내려받기와 확인 완료: MC# ${RELEASE#v}"
}

# ------------------------------------------------------------------ source

# Sets HERE to the source folder this script is in (empty when there is none).
find_here() {
    local self="${BASH_SOURCE[0]:-}" here=""
    if [ -n "$self" ] && [ -f "$self" ]; then here="$(cd "$(dirname "$self")" && pwd)"; fi
    if [ -n "$here" ] && [ ! -f "$here/src/Mcs.Compiler/Mcs.Compiler.csproj" ]; then
        if [ -f "$here/../src/Mcs.Compiler/Mcs.Compiler.csproj" ]; then here="$(cd "$here/.." && pwd)"; fi
    fi

    if [ -n "$here" ] && [ -f "$here/src/Mcs.Compiler/Mcs.Compiler.csproj" ]; then HERE="$here"; fi
}

# Sets SRC (folder with the sources), COMMIT (may be empty) and UPDATE_HINT.
find_source() {
    COMMIT=""
    if [ "$FROM_GITHUB" = 0 ] && [ -n "$HERE" ]; then
        SRC="$HERE"
        if [ -e "$SRC/.git" ] && have git; then
            COMMIT="$(git -C "$SRC" rev-parse HEAD 2>/dev/null || true)"
            UPDATE_HINT="git -C $(sq "$SRC") pull && $(sq "$SRC/install.sh") --build"
        else
            COMMIT="$(head -n1 "$SRC/VERSION_COMMIT" 2>/dev/null || true)"
            UPDATE_HINT="download $REPO_URL again and run install.sh --build"
        fi
        ok "Source: $SRC" "소스: $SRC"
    else
        say "Downloading the latest MC# from GitHub…" "GitHub에서 최신 MC#을 내려받는 중…"
        local ref=main
        if fetch "$API_URL/commits/main" "$TMP/sha" application/vnd.github.sha 2>/dev/null; then COMMIT="$(head -n1 "$TMP/sha")"; fi
        case "$COMMIT" in *[!0-9a-f]*|"") COMMIT="" ;; *) ref="$COMMIT" ;; esac
        fetch "$REPO_URL/archive/$ref.tar.gz" "$TMP/mcs.tar.gz" || die "Download failed. Check your internet connection." "내려받기에 실패했습니다. 인터넷 연결을 확인해 주세요."
        mkdir "$TMP/src"
        tar -xzf "$TMP/mcs.tar.gz" -C "$TMP/src" --strip-components=1 || die "The downloaded archive could not be unpacked." "내려받은 압축 파일을 풀 수 없습니다."
        SRC="$TMP/src"
        UPDATE_HINT="curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash -s -- --from-github"
        ok "Downloaded${COMMIT:+ (${COMMIT:0:7})}" "내려받기 완료${COMMIT:+ (${COMMIT:0:7})}"
    fi
    case "$COMMIT" in *[!0-9a-f]*) COMMIT="" ;; esac           # an unfilled VERSION_COMMIT
}

# ------------------------------------------------------------------ VS Code extension

# the command line tools of VS Code and its variants, one per line
find_editors() {
    local name
    for name in code code-insiders codium; do command -v "$name" 2>/dev/null || true; done
}

# Optional: whatever goes wrong here, MC# itself stays installed.
vscode_extension() {
    local editors editor vsix="$TMP/mcs.vsix" log="$TMP/vscode.log"
    if [ "$NO_VSCODE" = 1 ]; then say "Skipped (--no-vscode)." "건너뜀 (--no-vscode)."; return 0; fi
    editors="$(find_editors)"
    if [ -z "$editors" ]; then say "VS Code was not found: skipped." "VS Code가 없어 건너뜁니다."; return 0; fi
    if [ -z "$RELEASE" ] && { ! have python3 || ! have npm; }; then
        warn "Building the extension needs Python 3 and Node.js (npm): skipped." "확장을 빌드하려면 Python 3과 Node.js(npm)가 필요해 건너뜁니다."
        say "later: install them and run this installer again" "나중에: 설치한 뒤 이 설치 도구를 다시 실행하세요"
        return 0
    fi
    while IFS= read -r editor <&3; do
        ask "Install the MC# extension (errors as you type, highlighting, text and item editors) into $editor?" "MC# 확장(입력 중 오류 표시, 문법 강조, 텍스트·아이템 편집기)을 $editor 에 설치할까요?" y || { community_extension "$editor"; continue; }
        if [ -n "$RELEASE" ] && [ ! -f "$vsix" ]; then
            if ! release_asset mcs-language.vsix; then
                warn "The extension could not be downloaded: skipped. MC# itself is installed." "확장을 내려받지 못해 건너뜁니다. MC# 자체는 설치되었습니다."
                return 0
            fi
            mv "$TMP/mcs-language.vsix" "$vsix"
        elif [ ! -f "$vsix" ]; then
            say "Building the extension (about a minute the first time)…" "확장 빌드 중 (처음에는 1분 정도)…"
            if ! python3 "$SRC/editors/vscode/install.py" --package --out "$vsix" >"$log" 2>&1 </dev/null; then
                tail -n 10 "$log" >&2
                warn "The extension could not be built: skipped. MC# itself is installed." "확장을 빌드하지 못해 건너뜁니다. MC# 자체는 설치되었습니다."
                return 0
            fi
        fi
        if "$editor" --install-extension "$vsix" --force >"$log" 2>&1 </dev/null; then
            grep -qxF -- "$editor" "$LIB/vscode.txt" 2>/dev/null || printf '%s\n' "$editor" >>"$LIB/vscode.txt"
            ok "Extension installed ($editor). Restart VS Code." "확장 설치 완료 ($editor). VS Code를 다시 시작해 주세요."
        else
            tail -n 10 "$log" >&2
            warn "$editor could not install the extension." "$editor 에 확장을 설치하지 못했습니다."
        fi
        community_extension "$editor"
    done 3<<<"$editors"
}

# Optional and not ours: the community extension of commandberry (completion and hover for the Core API).
community_extension() {
    local editor="$1" log="$TMP/vscode.log"
    ask "Also install 'MC# Library Support' by commandberry into $editor? (a community extension, not part of MC#: Core API completion and hover. It needs Microsoft's VS Code 1.150 or newer and also claims .mcs files)" "commandberry의 'MC# Library Support'도 $editor 에 설치할까요? (MC#과 무관한 커뮤니티 확장: Core API 자동 완성과 호버. Microsoft VS Code 1.150 이상이 필요하고 .mcs 파일도 자신의 언어로 등록합니다)" n || return 0
    if "$editor" --install-extension commandberry.mcsharpsupport --force >"$log" 2>&1 </dev/null; then
        ok "Installed commandberry.mcsharpsupport ($editor). It is not removed by --uninstall." "commandberry.mcsharpsupport 설치 완료 ($editor). --uninstall 로 제거되지 않습니다."
    else
        tail -n 3 "$log" >&2
        warn "$editor could not install it (it is on Microsoft's marketplace only: not for VSCodium or Open VSX builds, and VS Code must be 1.150+). Skipped." "$editor 에 설치하지 못해 건너뜁니다 (Microsoft 마켓플레이스에만 있어 VSCodium·Open VSX 빌드에서는 안 되고 VS Code 1.150 이상이어야 합니다)."
    fi
}

remove_extension() {
    local editor
    [ -f "$LIB/vscode.txt" ] || return 0                 # only what this installer put there
    while IFS= read -r editor <&3; do
        [ -x "$editor" ] || continue
        ask "Remove the MC# extension from $editor?" "$editor 에서 MC# 확장을 제거할까요?" y || continue
        if "$editor" --uninstall-extension mcs.mcs-language >/dev/null 2>&1 </dev/null; then ok "removed the extension from $editor" "$editor 에서 확장 제거"
        else warn "$editor could not remove the extension." "$editor 에서 확장을 제거하지 못했습니다."; fi
    done 3<"$LIB/vscode.txt"
}

# ------------------------------------------------------------------ install

# before anything is downloaded
check_target() {
    mkdir -p "$PREFIX/share" "$BINDIR" || die "Cannot write to $PREFIX. Choose another folder with --prefix." "$PREFIX 에 쓸 수 없습니다. --prefix 로 다른 폴더를 지정해 주세요."
    if [ -e "$LIB" ] && [ ! -f "$LIB/mcs.dll" ]; then
        die "$LIB exists but is not an MC# installation; it was left alone. Use --prefix." "$LIB 폴더가 있지만 MC# 설치본이 아니라서 건드리지 않았습니다. --prefix 를 사용해 주세요."
    fi
}

# Builds $SRC to $TMP/publish.
build() {
    export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
    say "This takes about a minute the first time (NuGet packages are downloaded)." "처음에는 1분 정도 걸립니다 (NuGet 패키지를 내려받습니다)."
    rm -rf "$TMP/publish"
    # built in the temporary folder: MSBuild fails on some output paths (an apostrophe in a user name)
    if ! "$DOTNET" publish "$SRC/src/Mcs.Compiler" -c Release -o "$TMP/publish" -v q -nologo >"$TMP/build.log" 2>&1; then
        tail -n 15 "$TMP/build.log" >&2
        if grep -Eq 'NU1301|Unable to load the service index' "$TMP/build.log"; then
            die "NuGet could not be reached: the first build needs internet." "NuGet에 접속할 수 없습니다. 첫 빌드에는 인터넷이 필요합니다."
        fi
        die "The build failed (messages above). Your previous installation is unchanged." "빌드에 실패했습니다 (위 메시지 참고). 기존 설치본은 그대로입니다."
    fi
}

# Moves $TMP/publish into place and writes the launcher.
place() {
    rm -rf "$LIB.new"
    mv "$TMP/publish" "$LIB.new"
    {
        printf 'commit=%s\n' "$COMMIT"
        if [ -n "$RELEASE" ]; then printf 'release=%s\n' "$RELEASE"; fi
        printf 'update=%s\n' "$UPDATE_HINT"
        printf 'auto=%s\n' "$AUTO_CHECK"
    } >"$LIB.new/install.info"
    if [ -f "$LIB/vscode.txt" ]; then cp "$LIB/vscode.txt" "$LIB.new/"; fi
    rm -rf "$LIB"
    mv "$LIB.new" "$LIB"

    {
        printf '#!/bin/sh\n'
        printf '# MC# compiler launcher (written by install.sh)\n'
        if [ -n "$RELEASE" ]; then
            printf 'exec %s "$@"\n' "$(sq "$LIB/mcs")"
        else
            printf 'DOTNET=%s\n' "$(sq "$DOTNET")"
            printf '[ -x "$DOTNET" ] || DOTNET=dotnet\n'
            printf 'DOTNET_CLI_TELEMETRY_OPTOUT=1 exec "$DOTNET" %s "$@"\n' "$(sq "$LIB/mcs.dll")"
        fi
    } >"$BINDIR/mcs.new"
    chmod +x "$BINDIR/mcs.new"
    mv "$BINDIR/mcs.new" "$BINDIR/mcs"
    ok "Installed: $BINDIR/mcs" "설치 완료: $BINDIR/mcs"
}

verify() {
    printf 'public static void Main() { m.Console.WriteLine("ok"); }\n' >"$TMP/hello.mcs"
    if MCS_NO_UPDATE_CHECK=1 "$BINDIR/mcs" "$TMP/hello.mcs" -o "$TMP/hello" >"$TMP/verify.log" 2>&1; then
        ok "A test program compiles ($("$BINDIR/mcs" --version))" "시험 프로그램 컴파일 성공 ($("$BINDIR/mcs" --version))"
    else
        cat "$TMP/verify.log" >&2
        die "mcs was installed but a test compile failed." "mcs를 설치했지만 시험 컴파일에 실패했습니다."
    fi
}

fish_conf() { printf '%s' "${XDG_CONFIG_HOME:-$HOME/.config}/fish/conf.d/mcs.fish"; }
# single-quoted for fish: only \ and ' are special
fq() { local s="${1//\\/\\\\}" q="\\'"; printf "'%s'" "${s//\'/$q}"; }

setup_path() {
    case ":$PATH:" in *":$BINDIR:"*) ok "$BINDIR is already on PATH" "$BINDIR 는 이미 PATH에 있습니다"; return ;; esac
    local shell_name rc line
    shell_name="$(basename "${SHELL:-bash}")"
    warn "$BINDIR is not on your PATH yet, so typing \`mcs\` will not work." "$BINDIR 가 PATH에 없어 아직 \`mcs\` 명령을 쓸 수 없습니다."
    if [ "$shell_name" = fish ]; then
        # a file of our own in conf.d: fish_add_path silently saves nothing when the system sets fish_user_paths
        local conf; conf="$(fish_conf)"
        if [ "$NO_PATH" = 0 ] && ask "Add it to fish ($conf)?" "fish에 추가할까요 ($conf)?" y; then
            mkdir -p "$(dirname "$conf")"
            printf '%s\ncontains -- %s $PATH; or set -gx PATH %s $PATH\n' "$MARKER" "$(fq "$BINDIR")" "$(fq "$BINDIR")" >"$conf"
            ok "Added. Open a new terminal." "추가했습니다. 터미널을 새로 열어 주세요."
        else
            say "yourself: fish_add_path $(fq "$BINDIR")" "직접 하려면: fish_add_path $(fq "$BINDIR")"
        fi
        return
    fi
    case "$shell_name" in zsh) rc="${ZDOTDIR:-$HOME}/.zshrc" ;; bash) rc="$HOME/.bashrc" ;; *) rc="$HOME/.profile" ;; esac
    line="export PATH=$(sq "$BINDIR"):\"\$PATH\" $MARKER"
    if [ -f "$rc" ] && grep -qF "$line" "$rc"; then say "$rc already has it. Open a new terminal." "$rc 에 이미 있습니다. 터미널을 새로 열어 주세요."; return; fi
    if [ "$NO_PATH" = 0 ] && ask "Add it to $rc?" "$rc 에 추가할까요?" y; then
        printf '\n%s\n' "$line" >>"$rc"
        ok "Added. Open a new terminal (or run: source $rc)." "추가했습니다. 터미널을 새로 열거나 source $rc 를 실행해 주세요."
    else
        say "yourself: add to $rc → $line" "직접 하려면 $rc 에 추가: $line"
    fi
}

uninstall() {
    step 1/1 "Removing MC#" "MC# 제거"
    local rc found=0
    if [ -f "$LIB/mcs.dll" ]; then remove_extension; rm -rf "$LIB"; found=1; ok "removed $LIB" "$LIB 삭제"; fi
    if [ -f "$BINDIR/mcs" ] && grep -qE 'mcs\.dll|written by install\.sh' "$BINDIR/mcs"; then rm -f "$BINDIR/mcs"; found=1; ok "removed $BINDIR/mcs" "$BINDIR/mcs 삭제"; fi
    rm -f "${XDG_DATA_HOME:-$HOME/.local/share}/mcs-update-check"
    for rc in "$HOME/.bashrc" "$HOME/.profile" "${ZDOTDIR:-$HOME}/.zshrc"; do
        # only our line for this prefix, and only on request
        if [ "$NO_PATH" = 0 ] && [ -f "$rc" ] && grep -F "$MARKER" "$rc" | grep -qF -- "$(sq "$BINDIR")"; then
            if ask "Remove the PATH line from $rc?" "$rc 의 PATH 줄을 지울까요?" y; then
                local needle; needle="$(sq "$BINDIR")"
                M="$MARKER" P="$needle" awk '!(index($0, ENVIRON["M"]) && index($0, ENVIRON["P"]))' "$rc" >"$TMP/rc" && cat "$TMP/rc" >"$rc"
                ok "cleaned $rc" "$rc 정리 완료"
            fi
        fi
    done
    local conf; conf="$(fish_conf)"
    if [ "$NO_PATH" = 0 ] && [ -f "$conf" ] && grep -qF -- "$(fq "$BINDIR")" "$conf"; then rm -f "$conf"; ok "removed $conf" "$conf 삭제"; fi
    if [ "$found" = 0 ]; then warn "Nothing was installed under $PREFIX." "$PREFIX 에 설치된 것이 없습니다."; fi
    say ".NET (~/.dotnet) and your projects were not touched." ".NET(~/.dotnet)과 프로젝트 파일은 건드리지 않았습니다."
}

main() {
    set -Eeuo pipefail
    local mode=install
    ASSUME_YES=0 NO_PATH=0 NO_VSCODE=0 FROM_GITHUB=0 AUTO_CHECK="" WAY="" QUICK=0 RELEASE="" HERE="" COMMIT=""
    FETCH_SHOW=(-sS)
    PREFIX="${PREFIX:-$HOME/.local}"
    while [ $# -gt 0 ]; do
        case "$1" in
            -y|--yes) ASSUME_YES=1 ;;
            --prefix) [ $# -ge 2 ] || die "--prefix needs a folder." "--prefix 뒤에 폴더를 적어 주세요."; PREFIX="$2"; shift ;;
            --prefix=*) PREFIX="${1#--prefix=}" ;;
            --uninstall) mode=uninstall ;;
            --no-path) NO_PATH=1 ;;
            --no-vscode) NO_VSCODE=1 ;;
            --no-update-check) AUTO_CHECK=0 ;;
            --prebuilt) WAY=release ;;
            --build) WAY=build ;;
            --from-github) FROM_GITHUB=1 WAY=build ;;
            -h|--help) usage; return 0 ;;
            *) usage >&2; die "Unknown option: $1" "알 수 없는 옵션: $1" ;;
        esac
        shift
    done
    [ -n "${HOME:-}" ] || die "HOME is not set." "HOME 환경 변수가 없습니다."
    case "$PREFIX" in /*) ;; *) PREFIX="$PWD/$PREFIX" ;; esac
    LIB="$PREFIX/share/mcs" BINDIR="$PREFIX/bin"

    TMP="$(mktemp -d "${TMPDIR:-/tmp}/mcs-install.XXXXXX")"
    trap 'rm -rf "$TMP"' EXIT
    trap 'printf "\n  %s✘ %s (line %s: %s)%s\n" "$R" "$(t "Unexpected error" "예기치 않은 오류")" "$LINENO" "$BASH_COMMAND" "$N" >&2' ERR

    printf '%sMC# %s%s\n' "$B" "$(t "installer for Linux" "설치 도구 (Linux)")" "$N"
    if [ "$(uname -s)" = Darwin ]; then warn "On macOS use ./install.zsh instead." "macOS에서는 ./install.zsh 를 사용하세요."; exit 1; fi
    if [ "$mode" = uninstall ]; then uninstall; return 0; fi
    if [ "$(id -u)" = 0 ] && [ "$PREFIX" = "$HOME/.local" ]; then
        warn "Running as root installs MC# for root only. Without sudo is usually what you want." "root로 실행하면 root 계정에만 설치됩니다. 보통은 sudo 없이 실행합니다."
        ask "Continue anyway?" "그래도 계속할까요?" n || exit 1
    fi
    say "Install folder: $PREFIX   (nothing needs sudo)" "설치 위치: $PREFIX   (sudo가 필요 없습니다)"

    check_target
    find_here
    # a git checkout is for working on MC#: build it. Everyone else gets the release.
    if [ -z "$WAY" ]; then if [ -n "$HERE" ] && [ -e "$HERE/.git" ]; then WAY=build; else WAY=release; fi; fi
    if [ "$WAY" = release ]; then
        step 1/4 "Downloading MC#" "MC# 내려받기"
        if get_release; then
            QUICK=1
            # no question, so no daily request to GitHub unless an earlier installation (or --yes) allowed it
            if [ -z "$AUTO_CHECK" ]; then
                AUTO_CHECK="$(sed -n 's/^auto=//p' "$LIB/install.info" 2>/dev/null || true)"
                if [ "$ASSUME_YES" = 1 ]; then AUTO_CHECK=1; fi
            fi
            if [ "$AUTO_CHECK" != 1 ]; then AUTO_CHECK=0; fi
            step 2/4 "Installing" "설치"
            place
            verify
            say "Updates: \`mcs update-check\` looks for a newer release; running this installer again installs it." "업데이트: \`mcs update-check\`로 새 릴리스를 확인하고, 이 설치 도구를 다시 실행하면 설치됩니다."
            step 3/4 "PATH" "PATH 설정"
            setup_path
            step 4/4 "VS Code extension" "VS Code 확장"
            vscode_extension
        else
            RELEASE=""
            warn "Building from source instead." "대신 소스에서 빌드합니다."
            WAY=build
        fi
    fi
    if [ "$WAY" = build ]; then
        step 1/6 "Checking requirements" "필요한 프로그램 확인"
        ensure_dotnet
        check_python

        step 2/6 "Getting the source" "소스 준비"
        find_source

        step 3/6 "Update check" "업데이트 확인 설정"
        if [ -z "$COMMIT" ]; then
            AUTO_CHECK=0
            warn "The version of this source is unknown, so updates cannot be checked." "이 소스의 버전을 알 수 없어 업데이트를 확인할 수 없습니다."
        elif [ -z "$AUTO_CHECK" ]; then
            say "mcs can look once a day whether GitHub main has changed (only the commit ID is sent; skipped offline)." "mcs가 하루 한 번 GitHub main 변경 여부를 확인할 수 있습니다 (커밋 ID만 전송, 오프라인이면 건너뜀)."
            if ask "Turn the daily check on?" "하루 한 번 확인을 켤까요?" y; then AUTO_CHECK=1; else AUTO_CHECK=0; fi
        fi
        if [ "$AUTO_CHECK" = 1 ]; then ok "Daily update check: on" "매일 업데이트 확인: 켬"; else ok "Daily update check: off (\`mcs update-check\` checks by hand)" "매일 업데이트 확인: 끔 (\`mcs update-check\`로 직접 확인)"; fi

        step 4/6 "Building and installing" "빌드와 설치"
        build
        place
        verify

        step 5/6 "PATH" "PATH 설정"
        setup_path

        step 6/6 "VS Code extension" "VS Code 확장"
        vscode_extension
    fi

    printf '\n%s%s%s\n' "$G$B" "$(t "Done!" "설치가 끝났습니다!")" "$N"
    say "Try it:" "이렇게 써 보세요:"
    say "  echo 'public static void Main() { m.Console.WriteLine(\"hi\"); }' > hello.mcs" "  echo 'public static void Main() { m.Console.WriteLine(\"안녕\"); }' > hello.mcs"
    say "  mcs run hello.mcs" "  mcs run hello.mcs"
    say "Tutorial: $REPO_URL/blob/main/docs/tutorial/README.md" "튜토리얼: $REPO_URL/blob/main/docs/ko/tutorial/README.md"
    local remove="./install.sh --uninstall"
    if [ -z "$HERE" ]; then remove="curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash -s -- --uninstall"; fi
    say "Remove: $remove" "제거: $remove"
    if [ -n "$COMMIT" ] && [ "$AUTO_CHECK" = 1 ]; then
        printf '\n'
        "$BINDIR/mcs" update-check || true
    fi
}

# Everything above is only definitions, so a half-downloaded script does nothing.
main "$@"
