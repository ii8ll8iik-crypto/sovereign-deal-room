#!/usr/bin/env bash
set -euo pipefail

JAR_PATH="${TLA2TOOLS_JAR:-/tmp/tla2tools.jar}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SPEC_PATH="${REPO_ROOT}/specs/SovereignDealRoom.tla"
CFG_PATH="${REPO_ROOT}/specs/SovereignDealRoom.cfg"
LOG_PATH="${REPO_ROOT}/specs/tlc-verification.log"

if ! command -v java >/dev/null 2>&1; then
  echo "ERROR: java is required to run TLC model checker." >&2
  exit 1
fi

if [ ! -f "${JAR_PATH}" ]; then
  echo "Downloading tla2tools.jar to ${JAR_PATH} (not committed to git)..."
  curl -fsSL -o "${JAR_PATH}" "https://github.com/tlaplus/tlaplus/releases/latest/download/tla2tools.jar"
fi

echo "Running TLC on ${SPEC_PATH} ..."
java -XX:+UseParallelGC -cp "${JAR_PATH}" tlc2.TLC \
  -workers auto \
  -cleanup \
  -metadir /tmp/tlc-meta \
  -config "${CFG_PATH}" \
  "${SPEC_PATH}" | tee "${LOG_PATH}"
