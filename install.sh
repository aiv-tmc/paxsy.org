#!/bin/sh
# install.sh - one-line installer for the Paxsy compiler.
#
#   curl -fsSL https://paxsy.org/install.sh | sh
#
# Downloads the release tarball from paxsy.org, builds the compiler with the
# system C compiler and installs the binary, the Paxsy-written standard
# library and the Vim syntax files. The compiler emits x86-64 machine code
# in-process, so no assembler, linker or runtime archive is needed.
#
# Environment knobs:
#   INSTALL_PATH  directory for the binary           (default /usr/local/bin)
#   VERSION       release to fetch, e.g. 1.0.3       (default: the latest)
#   NO_VIM=1      skip the Vim syntax files
#   VIMFILES      Vim runtime directory              (default: the system
#                 vimfiles directory if present, otherwise ~/.vim)
#   RELEASES_URL  where releases are downloaded from (default
#                 https://paxsy.org/releases; useful for mirrors and tests)
#   SKIP_VERIFY=1 do not verify the SHA-256 checksum
#
# Everything runs inside main(), so a download cut off halfway never
# executes a partial script.

set -eu

main() {
    RELEASES_URL="${RELEASES_URL:-https://paxsy.org/releases}"
    VERSION="${VERSION:-}"
    INSTALL_PATH="${INSTALL_PATH:-/usr/local/bin}"
    INSTALL_PATH="${INSTALL_PATH%/}"

    if [ -t 2 ]; then G='\033[92m'; Y='\033[93m'; R='\033[91m'; N='\033[0m'; else G=''; Y=''; R=''; N=''; fi
    say()  { printf "${G}==>${N} %s\n" "$*"; }
    warn() { printf "${Y}==>${N} %s\n" "$*" >&2; }
    die()  { printf "${R}==>${N} %s\n" "$*" >&2; exit 1; }

    # ---- requirements --------------------------------------------------
    for tool in tar make find; do
        command -v "$tool" >/dev/null 2>&1 || die "$tool is required but was not found"
    done
    command -v "${CC:-cc}" >/dev/null 2>&1 || command -v gcc >/dev/null 2>&1 || command -v clang >/dev/null 2>&1 ||
        die "a C compiler is required (install gcc or clang)"

    if command -v curl >/dev/null 2>&1; then
        download() { curl -fsSL -o "$2" "$1"; }
    elif command -v wget >/dev/null 2>&1; then
        download() { wget -q -O "$2" "$1"; }
    else
        die "neither curl nor wget is available"
    fi

    case "$VERSION" in
        *[!0-9A-Za-z._-]*) die "VERSION may contain only letters, digits, dots, dashes and underscores" ;;
    esac

    # ---- privileges: ask for sudo only for destinations that need it ----
    writable() {
        d="$1"
        while [ ! -e "$d" ]; do d="$(dirname "$d")"; done
        [ -w "$d" ]
    }
    priv() {
        dir="$1"; shift
        if writable "$dir"; then
            "$@"
        elif command -v sudo >/dev/null 2>&1; then
            sudo "$@"
        else
            die "$dir is not writable and sudo is unavailable (set INSTALL_PATH to a directory you own)"
        fi
    }
    # put MODE SOURCE DESTINATION: install a file, replacing it atomically
    put() {
        priv "$(dirname "$3")" mkdir -p "$(dirname "$3")"
        priv "$(dirname "$3")" install -m "$1" "$2" "$3.new"
        priv "$(dirname "$3")" mv -f "$3.new" "$3"
    }

    # ---- download ----------------------------------------------------------
    if [ -n "$VERSION" ]; then NAME="paxsy-$VERSION.tar.gz"; else NAME="paxsy.tar.gz"; fi
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM

    say "downloading $RELEASES_URL/$NAME"
    download "$RELEASES_URL/$NAME" "$TMP/release.tar.gz" || die "download failed: $RELEASES_URL/$NAME"

    if [ "${SKIP_VERIFY:-0}" != "1" ]; then
        if download "$RELEASES_URL/$NAME.sha256" "$TMP/release.sha256" 2>/dev/null; then
            want="$(awk '{print $1; exit}' "$TMP/release.sha256")"
            if command -v sha256sum >/dev/null 2>&1; then have="$(sha256sum "$TMP/release.tar.gz" | awk '{print $1}')"
            elif command -v shasum >/dev/null 2>&1; then have="$(shasum -a 256 "$TMP/release.tar.gz" | awk '{print $1}')"
            else have=""; warn "no sha256sum or shasum found, skipping checksum verification"; fi
            if [ -n "$have" ]; then
                [ "$have" = "$want" ] || die "checksum mismatch: the download is corrupted or was tampered with"
                say "checksum verified"
            fi
        else
            warn "no checksum published for $NAME, skipping verification"
        fi
    fi

    mkdir "$TMP/src"
    tar -xzf "$TMP/release.tar.gz" -C "$TMP/src" || die "failed to unpack the release"
    set -- "$TMP"/src/*
    if [ "$#" -eq 1 ] && [ -d "$1" ]; then SRC="$1"; else SRC="$TMP/src"; fi
    [ -f "$SRC/Makefile" ] || die "the release has no Makefile"

    # ---- build -------------------------------------------------------------
    say "building"
    if ! make -C "$SRC" >"$TMP/build.log" 2>&1; then
        tail -n 25 "$TMP/build.log" >&2
        die "the build failed (last lines above)"
    fi
    [ -x "$SRC/paxsy" ] || die "the build did not produce the paxsy binary"

    # ---- install -----------------------------------------------------------
    say "installing paxsy to $INSTALL_PATH"
    put 755 "$SRC/paxsy" "$INSTALL_PATH/paxsy"

    # The compiler finds the standard library relative to its own path:
    # <prefix>/bin/paxsy -> <prefix>/lib/paxsy/std
    if [ -d "$SRC/lib/std" ]; then
        LIBDIR="$(dirname "$INSTALL_PATH")/lib/paxsy"
        say "installing the standard library to $LIBDIR/std"
        priv "$LIBDIR" mkdir -p "$LIBDIR"
        priv "$LIBDIR" rm -rf "$LIBDIR/std"
        priv "$LIBDIR" cp -R "$SRC/lib/std" "$LIBDIR/std"
    else
        warn "the release has no lib/std; the standard library was not installed"
    fi

    if [ "${NO_VIM:-0}" != "1" ]; then
        if [ -z "${VIMFILES:-}" ]; then
            if [ -d /usr/share/vim/vimfiles ]; then VIMFILES=/usr/share/vim/vimfiles
            elif command -v vim >/dev/null 2>&1; then VIMFILES="${HOME:-}/.vim"
            else VIMFILES=""; fi
        fi
        if [ -n "$VIMFILES" ] && [ -f "$SRC/editors/vim/syntax/px.vim" ] && [ -f "$SRC/editors/vim/ftdetect/px.vim" ]; then
            say "installing Vim syntax files to $VIMFILES"
            put 644 "$SRC/editors/vim/ftdetect/px.vim" "$VIMFILES/ftdetect/px.vim"
            put 644 "$SRC/editors/vim/syntax/px.vim" "$VIMFILES/syntax/px.vim"
        else
            say "Vim was not found, skipping the Vim syntax files (NO_VIM=1 hides this)"
        fi
    fi

    case ":$PATH:" in
        *":$INSTALL_PATH:"*) ;;
        *) warn "$INSTALL_PATH is not in your PATH. Add it with: export PATH=\"$INSTALL_PATH:\$PATH\"" ;;
    esac

    say "done"
    "$INSTALL_PATH/paxsy" --version || true
}

main "$@"
