#!/bin/zsh
# AUTONUITY Mentor: keeps the Anthropic API key in this Mac's login Keychain, never in a file (docs/39).
# The founder runs this in Terminal. The key is typed at the Keychain's own hidden prompt: it is never shown, never
# written to the website folder, never copied into a build or a review export, and Claude never sees it.
#
#   tools/mentor_key.sh set      store or replace the key (you are asked for it twice, hidden)
#   tools/mentor_key.sh status   say whether a key is stored (never prints it)
#   tools/mentor_key.sh remove   delete the stored key: Mentor stops calling Claude on this Mac
#
# The local Academy server (tools/academy_server.mjs) reads it at start-up; restart the preview after a change.
# On Cloudflare the same key is a secret (wrangler secret put ANTHROPIC_API_KEY), set only with the founder's approval.
set -eu
SERVICE="autonuity-mentor-anthropic"
case "${1:-status}" in
  set)
    echo "Paste the Anthropic API key when asked (it starts with sk-ant-). Nothing is shown as you type."
    security add-generic-password -U -s "$SERVICE" -a "$USER" -l "AUTONUITY Mentor: Anthropic API key" -w
    echo "Stored in your login Keychain as \"$SERVICE\". Restart the AUTONUITY preview so Mentor picks it up."
    ;;
  status)
    if security find-generic-password -s "$SERVICE" -a "$USER" >/dev/null 2>&1; then
      echo "A Mentor key is stored in your login Keychain (\"$SERVICE\")."
    else
      echo "No Mentor key is stored. Mentor stays unavailable on this Mac until you run: tools/mentor_key.sh set"
    fi
    ;;
  remove)
    security delete-generic-password -s "$SERVICE" -a "$USER" >/dev/null 2>&1 && echo "Removed. Restart the preview: Mentor will no longer call Claude." || echo "No Mentor key was stored."
    ;;
  *)
    echo "Use: tools/mentor_key.sh set | status | remove" >&2
    exit 1
    ;;
esac
