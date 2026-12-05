#!/bin/bash
# Runs load.mjs against the hosted project. Arguments go to load.mjs:
#   bash tools/importer/load-hosted.sh --only=23,24
# The admin's email and password come from .env.admin in the project root if it exists
# (two lines, ADMIN_EMAIL=... and ADMIN_PASSWORD=..., taken literally, no quotes; git ignores
# the file), otherwise the script asks for them (the password is not shown and not stored).
cd "$(dirname "$0")/../.." || exit 1
KEY=$(gh variable get VITE_SUPABASE_ANON_KEY) || { echo "Could not read the site key with gh."; exit 1; }
URL=$(gh variable get VITE_SUPABASE_URL) || exit 1
EMAIL=""
PASSWORD=""
if [ -f .env.admin ]; then
  git check-ignore -q .env.admin || { echo ".env.admin is not ignored by git: refusing to use it."; exit 1; }
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    case "$line" in
      ADMIN_EMAIL=*) EMAIL=${line#ADMIN_EMAIL=} ;;
      ADMIN_PASSWORD=*) PASSWORD=${line#ADMIN_PASSWORD=} ;;
    esac
  done < .env.admin
  [ -n "$EMAIL" ] && [ -n "$PASSWORD" ] || { echo ".env.admin needs ADMIN_EMAIL=... and ADMIN_PASSWORD=..."; exit 1; }
else
  read -r -p "Email: " EMAIL
  read -r -s -p "Password: " PASSWORD
  echo
fi
SUPABASE_URL="$URL" SUPABASE_ANON_KEY="$KEY" ADMIN_EMAIL="$EMAIL" ADMIN_PASSWORD="$PASSWORD" node tools/importer/load.mjs "$@"
