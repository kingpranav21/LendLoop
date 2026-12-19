# LendLoop operator runbook

This runbook is for local development and reviewer verification. It does not authorize production deployment.

## Daily local start

1. Start Docker Desktop.
2. Start n8n: `docker compose --env-file .env.n8n up -d`
3. If hosted Convex must reach local n8n, start the path filter and tunnel as described in the README.
4. Confirm `CONVEX_TO_N8N_WEBHOOK_URL` still matches the current tunnel URL.
5. Start Convex if needed: `npx convex dev`
6. Start the app: `npm run dev`

## Grant or revoke administrator

The user must already have signed in so Convex has a user row.

```sh
npx convex run operators:setRole '{"issuer":"<clerk-issuer>","subject":"<clerk-user-id>","operator":"<operator-label>","role":"admin"}'
```

Revoke with `"role":"user"`. Confirm the Admin control appears or disappears after the next backend check. Keep the operator label and the authenticated operator access record together.

## Mark a trusted lender

An administrator opens **Admin** and uses **Mark trusted**. Trusted lender is not the same as admin.

## Verify a request notification

1. Confirm both workflows are active: `docker compose --env-file .env.n8n exec -T n8n n8n list:workflow --active=true`
2. Create a request or change a loan status in the app.
3. Open **View activity**. Success is `sent`.
4. If the event stays `pending` or becomes `failed`, check the tunnel URL, secrets, published workflows, and n8n restart after import.

## Verify overdue reminders

Use an existing approved loan whose UTC end date is before today, or wait until an approved loan becomes overdue. Run the reminder workflow manually. A second run on the same UTC day should not create another reminder for that loan.

## Rotate signing keys

1. Generate a new independent base64 secret and key ID.
2. Put the new n8n-to-Convex values in Convex as the previous key pair, then switch n8n to the new current key.
3. Repeat in the other direction for Convex-to-n8n.
4. After both sides use the new keys and old nonces have expired, remove the previous key variables.
5. If a secret was exposed, rotate immediately and inspect logs. Do not paste secrets into Git, chat, or screenshots.

## Stop local services

```sh
docker compose --env-file .env.n8n stop
docker stop lendloop-quick-tunnel && docker rm lendloop-quick-tunnel
```

Do not delete the n8n volume unless you intend to reset the local n8n instance.
