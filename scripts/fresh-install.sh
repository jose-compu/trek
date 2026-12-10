#!/usr/bin/env bash
# Fresh install of the Trek CLI on a clean Linux or macOS machine.
#
# Ends with a working `trek --version`. Needs only: bash, curl (or wget), tar, gzip,
# and git (source mode without --source). If Node.js >= 22.19 is not on PATH, an official
# Node.js build is downloaded (sha256-verified) into the install prefix. Nothing is
# installed system-wide and no sudo is used.
#
# Source mode (default): clone the repo at --ref, `npm ci`, build, pack the four
# workspaces, and install the tarballs into <prefix>/cli.
#   curl -fsSL https://raw.githubusercontent.com/jose-compu/trek/release-1-0-rc1/scripts/fresh-install.sh | bash
#   ./scripts/fresh-install.sh --source .          # install this checkout
#
# Binary mode: download the GitHub release archive for this platform instead.
#   ./scripts/fresh-install.sh --binary v1.0.0-rc.22
#
# Options:
#   --ref <ref>           Git branch/tag to clone (default: release-1-0-rc1)
#   --repo <url>          Git URL (default: https://github.com/jose-compu/trek.git)
#   --source <dir>        Use an existing checkout instead of cloning (copied, not modified)
#   --binary <tag>        Install the release archive for <tag> instead of building
#   --prefix <dir>        Install root (default: $HOME/.trek/install)
#   --bin-dir <dir>       Where the `trek` launcher goes (default: $HOME/.local/bin)
#   --node-version <v>    Node.js to download when needed (default: 22.20.0)

set -euo pipefail

REPO="https://github.com/jose-compu/trek.git"
RELEASES="https://github.com/jose-compu/trek/releases/download"
REF="release-1-0-rc1"
SOURCE=""
BINARY_TAG=""
PREFIX="${HOME}/.trek/install"
BIN_DIR="${HOME}/.local/bin"
NODE_VERSION="22.20.0"
NODE_MIN_MAJOR=22
NODE_MIN_MINOR=19

log() { printf '==> %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
	case "$1" in
		--ref) REF="${2:?--ref needs a value}"; shift 2 ;;
		--repo) REPO="${2:?--repo needs a value}"; shift 2 ;;
		--source) SOURCE="${2:?--source needs a value}"; shift 2 ;;
		--binary) BINARY_TAG="${2:?--binary needs a value}"; shift 2 ;;
		--prefix) PREFIX="${2:?--prefix needs a value}"; shift 2 ;;
		--bin-dir) BIN_DIR="${2:?--bin-dir needs a value}"; shift 2 ;;
		--node-version) NODE_VERSION="${2:?--node-version needs a value}"; shift 2 ;;
		-h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
		*) die "unknown option: $1 (see --help)" ;;
	esac
done

download() { # url dest
	if command -v curl >/dev/null 2>&1; then
		curl -fsSL --retry 3 -o "$2" "$1"
	elif command -v wget >/dev/null 2>&1; then
		wget -q -O "$2" "$1"
	else
		die "curl or wget is required"
	fi
}

sha256_of() {
	if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
	elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
	else die "sha256sum or shasum is required"
	fi
}

detect_platform() { # prints "<os> <arch>" using Node.js naming
	local os arch
	case "$(uname -s)" in
		Linux) os=linux ;;
		Darwin) os=darwin ;;
		*) die "unsupported OS: $(uname -s) (use the Windows zip from the GitHub release)" ;;
	esac
	case "$(uname -m)" in
		x86_64|amd64) arch=x64 ;;
		arm64|aarch64) arch=arm64 ;;
		*) die "unsupported CPU: $(uname -m)" ;;
	esac
	printf '%s %s\n' "$os" "$arch"
}

read -r OS ARCH < <(detect_platform)
command -v tar >/dev/null 2>&1 || die "tar is required"
mkdir -p "$PREFIX" "$BIN_DIR"
PREFIX="$(cd "$PREFIX" && pwd)"
BIN_DIR="$(cd "$BIN_DIR" && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/trek-fresh-install.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

write_launcher() { # launcher body lines...
	local launcher="$BIN_DIR/trek"
	printf '#!/bin/sh\n%s\n' "$1" > "$launcher"
	chmod +x "$launcher"
}

verify() { # expected-version
	log "Checking trek --version"
	local got
	# Non-interactive runs print --version on stderr; capture both streams.
	got="$("$BIN_DIR/trek" --version 2>&1 </dev/null | tail -n 1)"
	printf 'trek --version: %s\n' "$got"
	if [[ -n "$1" && "$got" != "$1" ]]; then
		die "expected trek $1, got '$got'"
	fi
	case ":$PATH:" in
		*":$BIN_DIR:"*) ;;
		*) log "Add $BIN_DIR to PATH, e.g.: export PATH=\"$BIN_DIR:\$PATH\"" ;;
	esac
	log "Trek installed: $BIN_DIR/trek"
}

# ---------------------------------------------------------------- binary mode
if [[ -n "$BINARY_TAG" ]]; then
	asset="trek-${OS}-${ARCH}.tar.gz"
	log "Downloading $asset from release $BINARY_TAG"
	download "$RELEASES/$BINARY_TAG/$asset" "$WORK/$asset"
	rm -rf "$PREFIX/binary"
	mkdir -p "$PREFIX/binary"
	tar -xzf "$WORK/$asset" -C "$PREFIX/binary"
	[[ -x "$PREFIX/binary/trek/trek" ]] || die "archive did not contain trek/trek"
	write_launcher "exec \"$PREFIX/binary/trek/trek\" \"\$@\""
	verify "${BINARY_TAG#v}"
	exit 0
fi

# ---------------------------------------------------------------- Node.js
node_ok() { # node-binary
	local version major minor
	version="$("$1" -p 'process.versions.node' 2>/dev/null)" || return 1
	major="${version%%.*}"
	minor="${version#*.}"; minor="${minor%%.*}"
	(( major > NODE_MIN_MAJOR || (major == NODE_MIN_MAJOR && minor >= NODE_MIN_MINOR) ))
}

NODE_DIR=""
if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && node_ok "$(command -v node)"; then
	NODE_BIN="$(dirname "$(command -v node)")"
	log "Using Node.js $(node -p 'process.versions.node') from $NODE_BIN"
else
	NODE_DIR="$PREFIX/node"
	if [[ ! -x "$NODE_DIR/bin/node" ]] || ! node_ok "$NODE_DIR/bin/node"; then
		dist="node-v${NODE_VERSION}-${OS}-${ARCH}"
		log "Downloading Node.js v$NODE_VERSION ($OS-$ARCH)"
		download "https://nodejs.org/dist/v${NODE_VERSION}/${dist}.tar.gz" "$WORK/${dist}.tar.gz"
		download "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" "$WORK/SHASUMS256.txt"
		expected="$(awk -v f="${dist}.tar.gz" '$2 == f { print $1 }' "$WORK/SHASUMS256.txt")"
		[[ -n "$expected" ]] || die "no checksum for ${dist}.tar.gz"
		[[ "$(sha256_of "$WORK/${dist}.tar.gz")" == "$expected" ]] || die "Node.js checksum mismatch"
		rm -rf "$NODE_DIR"
		mkdir -p "$NODE_DIR"
		tar -xzf "$WORK/${dist}.tar.gz" -C "$NODE_DIR" --strip-components 1
	fi
	NODE_BIN="$NODE_DIR/bin"
	log "Using Node.js $("$NODE_BIN/node" -p 'process.versions.node') from $NODE_BIN"
fi
export PATH="$NODE_BIN:$PATH"

# ---------------------------------------------------------------- source
SRC="$WORK/src"
if [[ -n "$SOURCE" ]]; then
	[[ -f "$SOURCE/package.json" ]] || die "--source $SOURCE has no package.json"
	log "Copying $SOURCE (without node_modules, dist, .git)"
	mkdir -p "$SRC"
	(cd "$SOURCE" && tar -cf - --exclude=node_modules --exclude=dist --exclude=.git .) | tar -xf - -C "$SRC"
else
	command -v git >/dev/null 2>&1 || die "git is required (or pass --source / --binary)"
	log "Cloning $REPO at $REF"
	git clone --quiet --depth 1 --branch "$REF" "$REPO" "$SRC"
fi

log "Installing build dependencies (npm ci --ignore-scripts)"
(cd "$SRC" && npm ci --ignore-scripts --no-audit --no-fund)
log "Building"
(cd "$SRC" && npm run build >"$WORK/build.log" 2>&1) || { tail -n 50 "$WORK/build.log" >&2; die "build failed"; }

# ---------------------------------------------------------------- pack + install
log "Packing workspaces"
deps=""
for dir in packages/ai packages/tui packages/agent packages/coding-agent; do
	name="$(cd "$SRC/$dir" && node -p 'require("./package.json").name')"
	file="$(cd "$SRC/$dir" && npm pack --silent --pack-destination "$WORK")"
	deps="${deps:+$deps,}\"$name\":\"file:$WORK/$file\""
done
EXPECTED_VERSION="$(cd "$SRC/packages/coding-agent" && node -p 'require("./package.json").version')"

log "Installing Trek $EXPECTED_VERSION into $PREFIX/cli"
rm -rf "$PREFIX/cli"
mkdir -p "$PREFIX/cli"
# overrides keep @trek/* inter-package deps on the local tarballs (they are not on npm).
printf '{"private":true,"dependencies":{%s},"overrides":{%s}}\n' "$deps" "$deps" > "$PREFIX/cli/package.json"
(cd "$PREFIX/cli" && npm install --omit=dev --ignore-scripts --no-audit --no-fund)

write_launcher "exec \"$NODE_BIN/node\" \"$PREFIX/cli/node_modules/@trek/coding-agent/dist/cli.js\" \"\$@\""
verify "$EXPECTED_VERSION"
