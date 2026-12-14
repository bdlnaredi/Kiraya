# Kiraya — rent tracking & collection

A self-hosted app to track and collect rent from tenants. The server runs in Docker on Unraid. Owners and tenants use the **Kiraya Android app**, which has the server address built in, so nobody types it or sees it. It does not link to any other app.

## What it does

**For the owner**
- Buildings and units (rooms, flats, shops), showing which units are vacant
- Tenants with rent, due day, a rent increase (e.g. 10% every 11 months), water and maintenance charges, security deposit, agreement dates and old dues
- **Monthly bills made automatically** on the 1st. The first month is charged only for the days lived (pro-rata)
- **Electricity sub-meter**: enter all meter readings for the month on one screen, and units × rate is added to each bill
- **Late fees**: none, a fixed amount, a % of rent, or a charge per day late, with grace days and a maximum
- **Record payments**: cash, UPI, bank, cheque, or adjusted from deposit, with PDF receipts
- **UPI**: every bill PDF has a UPI QR code for the exact amount due
- **Reminders**: one tap opens WhatsApp or SMS with the amount due, your UPI ID and the app link already filled in
- **Payments to confirm**: when a tenant says they paid by UPI and enters the UTR number, you check your bank app and tap Confirm or Reject
- **Repair requests**: tenants raise them with a photo, you reply, mark them “working on it” or fixed, and add the repair cost as an expense
- **Expenses** (repairs, property tax, electricity bills…) and **reports** (month-by-month collected vs spent, by building and by category)
- Move-out with deposit refund and deductions, ledger per tenant, CSV exports, full backup download
- Alerts on the home screen for overdue tenants, readings still to enter, agreements ending within a month, and vacant units

**For tenants** (they log in with their mobile number and a 4-digit PIN from you)
- See the amount due and the bill breakup
- Pay with one tap (opens GPay, PhonePe or Paytm) or by scanning the QR, then send the UTR number to you
- Download bills and receipts
- Raise repair requests with a photo and follow updates on them
- View their deposit and agreement details, and change their PIN

## Install on Unraid

### Option A — Docker Compose (Compose Manager plugin)
```yaml
services:
  kiraya:
    image: ghcr.io/bdlnaredi/kiraya:latest
    container_name: kiraya
    ports:
      - "8098:8098"
    volumes:
      - /mnt/user/appdata/kiraya:/data
    environment:
      - TZ=Asia/Kolkata
    restart: unless-stopped
```

### Option B — Unraid template
Copy `unraid/kiraya.xml` to `/boot/config/plugins/dockerMan/templates-user/my-kiraya.xml` on the Unraid flash drive. Then go to **Docker → Add Container** and pick **kiraya** from the template list.

The Docker image is built automatically by GitHub Actions each time code is pushed to `main`. To also publish it to Docker Hub, add the repository secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`.

## Make it reachable for tenants
Tenants open Kiraya from their own phones, so give the server a public address with your Cloudflare Tunnel: add a public hostname pointing to `http://<unraid-ip>:8098`.

## Android app
The Android app (in `android/`) is built by GitHub Actions and published on the **Kiraya Android app** release as `Kiraya.apk`. Settings → App link in Kiraya already points to that download link, so new tenants get it with their PIN.

The server address is **never stored in this repo** and is never shown in the app:
- It is read at build time from the repository secret `KIRAYA_URL` (or from `kiraya.url=` in a git-ignored `android/local.properties` file for laptop builds), and it is stored scrambled inside the APK.
- The app has no address bar. It uses its own “Can't reach Kiraya” page instead of WebView or tunnel error pages, which would show the address. Long-pressing links does nothing, and pop-up dialogs carry no page address.
- Bills, receipts, CSV exports and backups are downloaded inside the app, then opened in a PDF viewer or passed to WhatsApp or Drive as plain files.
- Messages to tenants (PIN and reminders) contain the app download link, never the server address.

Repository secrets needed for the build: `KIRAYA_URL`, `KEYSTORE_BASE64` (the signing key, base64 encoded) and `KEYSTORE_PASSWORD`. Every update must be signed with the same key so it installs over the old version.

## First start
1. Install the Kiraya app, open it and create the owner account, including your UPI ID.
2. **More → Buildings & units**: add your building, then its rooms, flats or shops.
3. **Tenants → + Add tenant**: Kiraya shows a 4-digit PIN. Tap **Send on WhatsApp** to send the tenant the app download link and their login details.
4. **More → Settings**: check the due day, electricity rate per unit and late fee.
5. Each month, enter the meter readings (Bills → Meter readings), then send reminders (More → Send reminders).

## Data & backup
Everything is kept in `/mnt/user/appdata/kiraya` (database `kiraya.db` plus repair photos in `uploads/`). To download a copy, use **More → Download full backup**. To restore, stop the container, replace `kiraya.db` with the backup file, and start the container again.

A daily job runs at 06:05 (in the TZ set above). It makes the month's bills (if auto-billing is on) and adds late fees to unpaid bills.

## Run without Docker
```bash
npm install
npm start        # http://localhost:8098, data in ./data
```
