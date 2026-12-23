#!/usr/bin/env bash
# Print the PRODUCTION dotenv for one restaurant's Worker. food has no Vercel project,
# so the macOS Keychain is the only home for its production values:
#   secrets  → cf-food-<VAR>               for charles (the original deploy)
#              cf-food-<restaurant>-<VAR>  for every other restaurant
#              (security add-generic-password -a "$USER" -s cf-food-<restaurant>-<VAR> -w <value> -U)
#   config   → below, in git (nothing secret)
# NEVER run without redirecting stdout — it prints secrets.
#
#   scripts/cf-keychain-env.sh [restaurant] > "$TMPDIR/food-prod.env"     # default: charles
#   BRAND_NAME="Pizza Place" scripts/cf-keychain-env.sh pizza > ...        # non-charles brand name
set -euo pipefail
[[ -t 1 ]] && { echo "refusing to print secrets to a terminal — redirect stdout to a file" >&2; exit 1; }

RESTAURANT=${1:-${RESTAURANT:-charles}}
[[ "$RESTAURANT" =~ ^[a-z0-9-]+$ ]] || { echo "restaurant must be lowercase letters, digits or hyphens" >&2; exit 2; }

if [[ "$RESTAURANT" == "charles" ]]; then
  PREFIX="cf-food-"
  BRAND="Charles Burgers"
  ORIGINS="bu.databayt.org"
else
  PREFIX="cf-food-$RESTAURANT-"
  case "$RESTAURANT" in
    tcc) DEFAULT_BRAND="TCC — The Canadian Chef" ;;
    *) DEFAULT_BRAND="" ;;
  esac
  BRAND="${BRAND_NAME:-$DEFAULT_BRAND}"
  [[ -n "$BRAND" ]] || { echo "set BRAND_NAME=\"<display name>\" for a new restaurant" >&2; exit 2; }
  ORIGINS="$RESTAURANT.databayt.org"
fi
[[ "$RESTAURANT" == "charles" ]] && S3_PREFIX="charles-burgers/menu" || S3_PREFIX="$RESTAURANT/menu"
# Charles kept its original address; every other restaurant is <slug>.databayt.org.
[[ "$RESTAURANT" == "charles" ]] && HOST="bu.databayt.org" || HOST="$RESTAURANT.databayt.org"

cat <<CONFIG
NEXT_PUBLIC_APP_URL=https://$HOST
NEXTAUTH_URL=https://$HOST
AUTH_URL=https://$HOST
AUTH_TRUST_HOST=true
ALLOWED_ORIGINS=$ORIGINS
DATABASE_URL_ADAPTER=neon
NEXT_PUBLIC_BRAND_NAME=$BRAND
NEXT_PUBLIC_TIME_ZONE=${TIME_ZONE_NAME:-Africa/Kigali}
S3_PREFIX=$S3_PREFIX
REPORT_SERVICE_URL=https://report.databayt.org
REPORT_APP_ID=food
CONFIG

for VAR in DATABASE_URL DIRECT_URL AUTH_SECRET UPSTASH_REDIS_REST_URL UPSTASH_REDIS_REST_TOKEN AWS_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_S3_BUCKET NEXT_PUBLIC_CDN_DOMAIN CRON_SECRET EVOLUTION_URL EVOLUTION_API_KEY EVOLUTION_INSTANCE WHATSAPP_WEBHOOK_SECRET; do
  V=$(security find-generic-password -s "$PREFIX$VAR" -w 2>/dev/null || true)
  if [[ -n "$V" ]]; then printf "%s=%s\n" "$VAR" "$V"; fi
done

# "Report an issue": one key for every restaurant, kept under the report service's own name.
V=$(security find-generic-password -s report-app-key-food -w 2>/dev/null || true)
if [[ -n "$V" ]]; then printf "REPORT_APP_KEY=%s\n" "$V"; else echo "warning: no report-app-key-food in the Keychain; reports cannot be sent" >&2; fi
