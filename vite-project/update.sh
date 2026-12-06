#!/usr/bin/env bash
# Installs an update zip from Claude: VETFLOW, and the clinic website if the zip has it.
#
#   bash update.sh                     uses vetflow-update.zip here or one folder up
#   bash update.sh some-update.zip     uses that zip

set -euo pipefail
cd "$(dirname "$0")"
VF="$(pwd)"
WEB="$(cd .. && pwd)/clinic-website"

green() { printf '\033[32m%s\033[0m\n' "$1"; }
yellow() { printf '\033[33m%s\033[0m\n' "$1"; }
red() { printf '\033[31m%s\033[0m\n' "$1"; }

# 1. Find the zip (here or one folder up)
ZIP="${1:-}"
if [ -z "$ZIP" ]; then
  ZIP="$(ls -t ./*.zip ../*.zip 2>/dev/null | head -n 1 || true)"
fi
if [ -z "$ZIP" ] || [ ! -f "$ZIP" ]; then
  red "No update zip found. Upload it into $(pwd) and run: bash update.sh"
  exit 1
fi
echo "Update: $ZIP"
LISTING="$(unzip -l "$ZIP")"
if ! grep -qE ' (src/|supabase/|README\.md)' <<< "$LISTING"; then
  red "This zip doesn't look like a VETFLOW update. Nothing was changed."
  exit 1
fi

# 2. Backup
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p .backups
grep -qxF '.backups/' .gitignore 2>/dev/null || echo '.backups/' >> .gitignore
tar -czf ".backups/before-$STAMP.tar.gz" --exclude=node_modules --exclude=.backups --exclude=dist --exclude='*.zip' --exclude=.git --exclude=clinic-website .
green "Backup saved."

# 3. Unzip VETFLOW
OLD_MIGRATIONS="$(ls supabase/migrations 2>/dev/null || true)"
OLD_PACKAGES="$(md5sum package.json 2>/dev/null || true)"
unzip -oq "$ZIP"
rm -f "$ZIP"

# Files this update removes
if [ -f .update-remove ]; then
  while IFS= read -r f; do [ -n "$f" ] && rm -rf -- "$f"; done < .update-remove
  rm -f .update-remove
fi
if [ "$(md5sum package.json 2>/dev/null || true)" != "$OLD_PACKAGES" ]; then npm install; fi
green "VETFLOW updated."

# 4. Clinic website (when the zip includes it)
if [ -d clinic-website ]; then
  mkdir -p "$WEB"
  cp -a clinic-website/. "$WEB/"
  rm -rf clinic-website
  cd "$WEB"
  if [ ! -f .env.local ]; then
    # Same Supabase project as VETFLOW
    grep -E '^VITE_SUPABASE_(URL|PUBLISHABLE_KEY|ANON_KEY)=' "$VF/.env.local" > .env.local 2>/dev/null || true
    echo
    read -r -p "Clinic slug for this website [bayside-animal-clinic-test]: " SLUG || true
    echo "VITE_CLINIC_SLUG=${SLUG:-bayside-animal-clinic-test}" >> .env.local
  fi
  echo "Installing website packages (about a minute)…"
  npm install --silent
  # Make the website's port public in Codespaces (ignored elsewhere)
  if [ -n "${CODESPACE_NAME:-}" ] && command -v gh >/dev/null; then
    gh codespace ports visibility 5174:public -c "$CODESPACE_NAME" >/dev/null 2>&1 || true
  fi
  cd "$VF"
  green "Clinic website ready in: $WEB"
fi

# 5. New SQL files
NEW=""
for f in $(ls supabase/migrations 2>/dev/null || true); do
  echo "$OLD_MIGRATIONS" | grep -qxF "$f" || NEW="$NEW $f"
done
echo
if [ -n "$NEW" ]; then
  yellow "Now run this in Supabase → SQL Editor (open the file, copy all, paste, Run):"
  for f in $NEW; do echo "   supabase/migrations/$f"; done
else
  echo "No new SQL to run in Supabase."
fi
echo
green "Done."
echo "Start VETFLOW:      npm run dev"
[ -d "$WEB" ] && echo "Start the website:  cd $WEB && npm run dev     (in a second terminal)"
