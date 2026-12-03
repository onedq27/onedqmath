#!/bin/bash
# Runs load.mjs against the hosted project. Asks for the admin's email and password
# (the password is not shown and is not stored anywhere). Arguments go to load.mjs:
#   bash tools/importer/load-hosted.sh --only=23,24
cd "$(dirname "$0")/../.." || exit 1
KEY=$(gh variable get VITE_SUPABASE_ANON_KEY) || { echo "Could not read the site key with gh."; exit 1; }
URL=$(gh variable get VITE_SUPABASE_URL) || exit 1
read -r -p "Email: " EMAIL
read -r -s -p "Password: " PASSWORD
echo
SUPABASE_URL="$URL" SUPABASE_ANON_KEY="$KEY" ADMIN_EMAIL="$EMAIL" ADMIN_PASSWORD="$PASSWORD" node tools/importer/load.mjs "$@"
