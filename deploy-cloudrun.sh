#!/usr/bin/env bash
set -euo pipefail

# One-command Multi-Tenant Cloud Run Deployment for Meridian Retirement Planner
# Usage:
#   1. Copy .env.example -> .env and fill in your Firebase Web App credentials
#   2. Run: PROJECT_ID=your-gcp-project REGION=us-east1 ./deploy-cloudrun.sh

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID to your Google Cloud project ID}"
REGION="${REGION:-us-east1}"
SERVICE="${SERVICE:-meridian-retirement-planner}"

echo "1/4 Running deterministic engine test suite..."
node tests/verify_engine.mjs

echo "2/4 Building Vite production bundle..."
npm install
npm run build

echo "3/4 Pruning devDependencies for slim Cloud Run upload..."
rm -rf node_modules
npm install --omit=dev

echo "4/4 Deploying ${SERVICE} to Cloud Run (${PROJECT_ID} / ${REGION})..."
gcloud run deploy "${SERVICE}" \
  --source=. \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --allow-unauthenticated \
  --quiet

echo "Done! Remember to add your Cloud Run URL to Firebase Auth -> Authorized Domains and deploy firestore.rules."
