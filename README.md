# Kiraya — rent tracking & collection

A self-hosted app to track and collect rent from tenants. The server runs in Docker on Unraid. Owners and tenants use the **Kiraya Android app**, which has the server address built in, so nobody types it or sees it. It does not link to any other app.

## What it does

**For the owner**
- Buildings and units (rooms, flats, shops), showing which units are vacant
- Tenants with rent, due day, a rent increase (e.g. 10% every 11 months), water and maintenance charges, security deposit, agreement dates and old dues
- **Rent in advance**: each month's bill is due *before* that month, e.g. December rent is due on 25 November. Kiraya makes the bill a few days before it falls due (7 by default). The due day can be set per tenant, and Settings can switch to "due in the month" instead. A tenant's first bill is never due before they move in, and the first month is charged only for the days lived (pro-rata)
- **Electricity sub-meter**: enter all meter readings on one screen. Because rent is in advance, each bill charges the electricity used in the month before (e.g. the January bill has December's units)
- **Late fees**: none, a fixed amount, a % of rent, or a charge per day late, with grace days and a maximum
- **Record payments**: cash, UPI, bank, cheque, or adjusted from deposit, with PDF receipts
- **UPI**: every bill PDF has a UPI QR code for the exact amount due
- **Reminders**: one tap opens WhatsApp or SMS with the amount due, your UPI ID and the app link already filled in
- **Payments to confirm**: when a tenant says they paid by UPI and enters the UTR number, you check your bank app and tap Confirm or Reject
- **Repair requests**: tenants raise them with a photo, you reply, mark them “working on it” or fixed, and add the repair cost as an expense
- **Staff & salaries**: guards, sweepers, a manager, a caretaker and others, each with a monthly salary and pay day. Pay salary, advance or bonus; every payment is also added to expenses. The home screen lists salaries still to pay
- **Staff logins**: give any staff member their own login (mobile number and a 6-digit PIN), and tick what they may do: rent collection, tenants, repairs, salaries, expenses. Payments they collect show "collected by" with their name. Only the owner can change settings, see reports, delete entries or manage backups
- **Google Drive backup**: an automatic backup every night or weekly, of all data plus repair photos, to a *Kiraya Backups* folder in your Drive. It keeps the last 30 backups (you can change this), and you can restore any backup with one tap
- **Gate & visitors**, like the neighbourhood apps:
  - **Guards:** a staff login with the *Gate* permission. They log walk-ins with one tap (delivery from Swiggy, Zomato, Amazon and others; guest; cab; service/maid; other), with photo, flat, people and vehicle number. They mark exits, keep parcels at the gate, and see who is inside now
  - **Tenant approval:** the tenant gets a "Someone is at the gate" prompt with the photo, and taps Allow, Deny or Keep at gate. The guard's screen updates by itself. Settings decides who needs approval: guests only (default), everyone, or nobody
  - **Passes in advance:** tenants (and the owner) make a gate pass, one visit or regular (maid, cook, milkman, driver, with weekdays and times), and share the 6-digit code on WhatsApp. The guard types in the code, Kiraya checks it's valid right now, and the visitor goes in. One-time passes can't be reused
  - **Visitor log:** a log by day for the owner and guards, and visit history for each tenant
- **Community** (a Community tab for tenants; owner and staff open these under More):
  - **Notice board:** pin notices, add a photo, and see who has read each one
  - **Polls:** single or multiple choice, anonymous if you like, with an optional closing time and live results
  - **Community board:** lost & found, for sale or free, recommendations and chat, with replies
- **SOS:** a red SOS button for tenants and staff (medical, fire, theft, lift stuck, other). Owner and staff phones sound an alarm with the name, flat and phone number. The first responder taps "I'm going" and the person who raised it is told
- **Daily help:** maids, cooks, drivers, milkmen and others get one permanent 6-digit code for every flat they work in (the same mobile number means the same person). The guard marks them in and out; the tenant is notified when they come in and sees a monthly attendance calendar
- **Parking:** slots for cars and bikes assigned to flats. Tenants keep their vehicle number up to date, and the guard can **find a vehicle** by part of its number (residents, staff and recent visitors)
- **Hall & amenity booking:** add the banquet hall, terrace, guest room and so on, with opening hours, maximum hours, a charge per booking or per hour, rules, and optional owner approval. Tenants see which slots are free, double bookings are blocked, and the charge goes onto the tenant's rent account automatically (it is removed if the booking is cancelled). You can also add one-off **extra charges** to any tenant
- **Push notifications (optional, free with Firebase):** alerts reach phones even when the app is closed. Covered: someone at the gate (Allow / Deny), guard updates, SOS (alarm sound, also on the lock screen), payments sent and confirmed, new bills, repair updates, notices, polls, booking requests and decisions, daily help arriving, and rent reminders. Setup: create a Firebase project, add an Android app `app.kiraya.rent`, put `google-services.json` into the GitHub secret `GOOGLE_SERVICES_JSON` and rebuild the app, then paste the service-account key in **More → Push notifications**. Notifications never contain the server address
- **Several owners in one building**: the main owner (building admin) adds **unit owners** for flats or shops that belong to other people, and assigns their units:
  - **Their login:** each unit owner gets their own login (mobile number and a 6-digit PIN) and sees **only their units**: their tenants, bills, payments, deposits, repairs, expenses and reports. The server enforces this everywhere
  - **Their UPI:** their tenants' bills, QR codes, reminders and the tenant app use **that owner's UPI ID and name**, and payment and repair notifications go to that owner
  - **The main owner:** keeps the gate, staff, settings, building features and every unit's figures, and reports can be split by owner
- **Vacant units & photos**: each empty unit has a photo gallery (cover photo, captions, full-screen viewer, multiple photos at once from the gallery or camera) and listing details (type, area, floor, furnishing, available from, features, preferred tenants, description). **Share** sends a ready WhatsApp message, and **Brochure PDF** makes a "TO LET" sheet with the photos and contact to forward. Unit owners manage their own units. Tenants can see the To-let list only when it is switched on in Settings. There is deliberately no public web page, so the server address stays private
- **In-app updates (Android)**: the app checks once a day (or on **Check for updates** under More / Account) for a newer build on the *Kiraya Android app* GitHub release, downloads it and opens Android's installer. The first time, Android asks to allow installs from Kiraya. Updates install over the old app only when every build is signed with the same key (the `KEYSTORE_*` secrets)
- **Works offline (Android app and browser)**: every screen opened is saved on the phone. If the internet or the server is down, the app still opens and shows the last saved data, with an "Offline — showing saved data from …" strip. Changes are refused with a clear message until the server is reachable again. Saved data is wiped on log out or when someone else logs in
- **Show to tenants switches** (Settings): each building feature (visitors & gate passes, notice board, polls, community board, hall booking, daily help, parking, SOS) can be kept for the owner and staff only. **All are off at first.** While a feature is off, tenants don't see it, the server refuses it for them, they get no notifications for it, and guards let visitors in without waiting for tenant approval. Rent, bills, payments, deposit, repairs and the tenant's profile are always shown
- **Profiles & verification** for tenants and staff:
  - **Profile:** a photo plus personal details (father's/husband's name, date of birth, permanent address, occupation and workplace, vehicle number, emergency contact, family members), with a completeness meter
  - **Documents:** Aadhaar, PAN, voter ID, driving licence, passport, police verification form, rent agreement and others, each as front/back photos (straight from the camera) or a PDF
  - **Checking:** mark each document OK or rejected with a reason the person sees, and mark the profile verified. Police verification is tracked separately (not done / submitted / verified, with reference number and date)
  - **Profile PDF:** a one-page sheet with the photo, useful for police verification
  - **Tenants:** fill in their own profile and upload their own documents from the app; the owner then verifies them
  - **Home screen:** lists everyone still waiting for verification
  - **Who sees ID documents:** only the owner, the person themselves, and staff with the Tenants permission. Other staff see document numbers masked (e.g. ••••9012)
- **Expenses** (repairs, property tax, electricity bills…) and **reports** (month-by-month collected vs spent, by building and by category)
- **Security deposit**: shows the deposit agreed, received, **still to collect**, refunded and held, and works out the amount still to collect automatically. Use **Receive deposit** for part-payments, each with a receipt; tenants can also pay the remaining deposit by UPI. Deposits still to collect appear on the home screen, on rent bills and in reminders. Deposit money is kept separate from rent
- Move-out with deposit refund and deductions, ledger per tenant, CSV exports, full backup download
- Alerts on the home screen for overdue tenants, readings still to enter, agreements ending within a month, and vacant units
- **Rent agreement maker** (tenant → Agreement tab): fills in everything from the tenant's profile, unit and rent details. Choose the state law: **Rajasthan Rent Control Act 2001** (as amended in 2017), a state with the **Model Tenancy Act 2021**, or general (Transfer of Property Act 1882). It produces about 22 numbered clauses covering:
  - term, rent, advance payment and receipts
  - security deposit with refund time, and yearly increase
  - electricity, water and maintenance
  - late fee, repairs by each side, and essential services not to be cut off
  - use of the premises, no subletting, guests, pets and parking
  - the owner's right to inspect, lock-in and notice, and what happens if the tenant stays over
  - grounds for ending the agreement, handing back with the furniture list
  - stamp duty and registration, police verification, filing with the Rent Authority
  - disputes, the place of jurisdiction, and the whole agreement
  - **Legal checks** warn about terms a court may not uphold, for example:
    - a term over 11 months (must be registered)
    - a deposit above what the law allows
    - a yearly increase above 5% under the Rajasthan Act
    - a missing UPI or bank account, or missing witnesses
  - **Language: English or Hindi (हिंदी)**. The Hindi agreement (किरायानामा) has the same clauses in legal Hindi, amounts in Hindi words (e.g. पाँच हज़ार रुपये मात्र) and a Devanagari PDF
  - **GST clause** (on by default for shops and offices): the tenant may show the premises in their GST registration for the tenancy only. The clause says:
    - all GST tax, returns, interest, penalties, notices and recovery are the tenant's alone, and the owner and the property are not liable
    - the tenant can't let any attachment or charge fall on the property; if one does, the tenant clears it within 15 days and pays the owner back (it can be taken from the deposit)
    - rent does not include GST: an owner registered for GST charges it on the invoice; with an unregistered owner, the tenant pays it under reverse charge where it applies
    - the tenant must give their GSTIN, report any GST notice, and cancel the registration or remove this address within 30 days of leaving, or the deposit is held
  - Adds a separate **GST consent letter (NOC)** page for the GST portal, limited to address proof
  - **Draft first, then finalise.** A new agreement is saved as a **draft**. You can reopen it (✏️ Edit), change any detail or clause, and preview the PDF, which carries a DRAFT mark. **Finalise** locks it, removes the mark, updates the tenant's agreement dates, and only then lets the tenant see it. To correct or renew a final agreement, use **Copy to new draft**
- **Upload an agreement made outside Kiraya** (tenant → Agreement → 📎 Upload agreement): upload its PDF, or photos of every page, which are joined into one PDF. Add the dates and a note (e.g. notarised, e-stamp number). You choose whether the tenant can see it, and the tenant's agreement dates can be updated from it. Uploaded files are opened only through Kiraya, by the owner, staff with the Tenants permission, the unit's owner, and the tenant if shared
  - Every clause can be edited before saving. The PDF has stamp-paper space, parties with S/o / W/o, the recitals, Schedule I (premises) and Schedule II (furniture and fittings), and signature and witness blocks. Every page shows "Page x of y" and a space for initials. The tenant can download it from their app
- **Move-in / move-out inspection**: room-by-room checklist plus the unit's furniture, each item with its condition (new, good, fair, poor, damaged or missing), notes and photos. The move-out report shows each item beside its move-in condition and photos. Deductions are added up and suggested when you move the tenant out. The tenant accepts the report in their app. PDF report
- **Furniture & fittings** per unit (🪑 on each unit in Buildings & units): quick-add common items, value, condition, photo. It goes into the agreement and the inspections
- **Vendor directory** (More → Vendors): plumber, electrician, painter and others, with rating, rates, jobs done and money paid. Give a repair request to a vendor: they get the details on WhatsApp and the tenant is told who is coming
- **Maintenance calendar** (More → Maintenance calendar): one-tap common jobs such as tank cleaning, lift/DG servicing, fire extinguishers, pest control, property tax and insurance. Each job repeats weekly, monthly, quarterly, half-yearly, yearly or every N days. Kiraya reminds you before a job is due, shows it on the home screen, and **Done** logs the cost (added to expenses) and sets the next date
- **Hindi / हिंदी**: switch on the login screen or in More / Account. The setting is kept per phone. PDFs stay in English
- **App lock** (Android app, More / Account): fingerprint, face or the phone's own PIN when the app opens, and again after 30 seconds in the background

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

## Notice period

- Tenants tap **📦 Give notice to leave** in their Account and pick their leaving date. The owner is notified, including when it is shorter than the notice period (Settings → Notice to leave, 30 days by default).
- The owner can also record or cancel a notice from the tenant's Details tab.
- Under-notice tenants show on the home screen ("Leaving soon") and in Buildings & units.
- Their unit is listed in Vacant units, and on the website, as available from the day after they leave.
- No bills are made for months after the leaving date. The owner is reminded the day before and on the day to do the move-out inspection, take the meter reading and settle the deposit.

## Your branding

Settings → **Your branding**: upload your logo and pick a colour. They appear on the app (top bar, login screen, buttons and the phone's status bar), on bills, receipts and To-let brochures, and on the property website.

## Self check-in for new tenants

Add the tenant (name, mobile, unit, rent) and send the PIN on WhatsApp. The message asks them to check in, and **📲 Send check-in invite** on their page sends it again with a new PIN.

When they log in, the app takes them through five steps:
1. Their details.
2. Family, parent or guardian, and emergency contact.
3. A photo (camera or gallery).
4. ID card front and back (camera or file).
5. Your **house rules** to accept (written in Settings → New tenant check-in).

You get a notification to verify them, and their page shows "✅ Checked in". This all happens inside the app, so your server address is never shown.

## Property website (optional, off by default)

Settings → **Property website** → On. Your site is at `/homes` on your Kiraya address.
- It lists units marked "Show in listings" that are vacant, or whose tenant is leaving, with photos, rent, deposit, area, facilities and a map.
- Visitors can **Call / WhatsApp**, **Enquire**, **Book a visit** (date and time), or **Reserve** by paying a token by UPI and entering the UTR (set the token amount in Settings).
- Everything arrives in **More → Enquiries** with a push notification. There you can call or WhatsApp them, change the status (contacted, visit booked, visited, token paid → the unit shows **Reserved** for the hold period, became tenant, closed), and **Make tenant** with their name and mobile filled in.
- Calls and walk-ins can be added by hand.
- The pages are plain HTML with a sitemap, so Google can find them. Turning the website on makes your server address public.

## Electricity (sub-meters)

Each bill charges the electricity of the **last full month**, so the meter reading can be on the bill before it is due:
- With rent in advance, the January rent bill (due in late December) carries November's units.
- With monthly rent, the January bill (due in early January) carries December's units.

Read the meters at the start of each month and enter them in **Bills → Meter readings** (the home screen reminds you). If the bill is already made, the units and amount are added to it straight away. If not, the reading is kept and added when the bill is made. A reading can also be changed by tapping a bill.

## Combined units

To rent neighbouring units as one (for example Shop 1 + Shop 2 as one big shop), open More → Buildings & units and tap **🔗 Combine** on the building.
1. Tick two or more **vacant** units with the same owner. Rent and deposit start as their total; you can change them.
2. Kiraya makes one combined unit. It has one tenant, one rent, one bill, one meter reading and one agreement. The agreement's Schedule I says which units were joined.
3. The units' furniture and photos move to the combined unit, and the parts can no longer be rented on their own.
4. **Split** turns it back into separate units, with each unit's furniture and photos returned, once nobody rents it. Past tenants keep the combined name in their history.

## One tenant, several units

When the same person rents more than one unit, open them in Tenants → **Details** → **+ Add another unit** (or **Link an existing tenancy** if you had added them separately before).
- Each unit keeps its own rent, bills, meter readings, deposit and inspections, so nothing is mixed up.
- The person keeps **one login, one profile and one set of ID documents** for all their units. Verifying them once covers every unit.
- In their app a **Your units** switch at the top shows each unit with what is due on it.
- **One rent agreement can cover all the units**: the agreement maker ticks all of them, shows the total rent with a per-unit split, adds up the deposits, lists every unit in Schedule I and every unit's furniture in Schedule II, and the agreement shows under each unit. Units owned by a different unit owner need their own agreement.
- Moving out of one unit keeps the login working for the others; **Unlink** separates a unit again.

## ID documents: take a photo or upload

Adding an ID (Aadhaar, PAN, police verification and more) has two buttons for each side: **📷 Take photo** opens the camera straight away in the Android app, and **📁 Gallery / PDF** picks a photo or PDF. A preview shows before uploading. The profile photo also has **Take photo** and **Choose photo**.

## Forgot PIN / password (email recovery)

Anyone can tap **Forgot PIN / password?** on the login screen, enter their mobile number and get a 6-digit code by email (valid 15 minutes, at most 3 codes an hour, 5 tries). They then set a new PIN or password and are logged in, and every other phone they were logged in on is logged out. A "your PIN was changed" email is also sent.

- The code goes to the email in the person's profile: tenants and staff can add it under **Edit details**, unit owners have theirs set by the main owner, and the main owner sets theirs in **Settings → Email**. People with no email saved see a reminder in their Account screen.
- **Set up sending once** in Settings → Email. With Gmail:
  1. Turn on 2-Step Verification in your Google account.
  2. Open myaccount.google.com/apppasswords and make an app password named "Kiraya".
  3. Paste it into Settings → Email and tap **Save & send test email**.
  Other email services work with their SMTP server and port.
- **Main owner locked out with no email set up:** in the Kiraya data folder (`appdata/kiraya` on Unraid), create `reset-owner-password.txt` containing the new password (at least 6 characters), then restart the container. The file is deleted after use.
- The owner can still give any tenant a new PIN from the tenant's page.

## First start
1. Install the Kiraya app, open it and create the owner account, including your UPI ID.
2. **More → Buildings & units**: add your building, then its rooms, flats or shops.
3. **Tenants → + Add tenant**: Kiraya shows a 4-digit PIN. Tap **Send on WhatsApp** to send the tenant the app download link and their login details.
4. **More → Settings**: check the due day, electricity rate per unit and late fee.
5. Each month, enter the meter readings (Bills → Meter readings), then send reminders (More → Send reminders).

## Google Drive backup setup (one time, about 5 minutes)
1. On a computer, open console.cloud.google.com and create a project named **Kiraya**.
2. Enable **Google Drive API**.
3. Go to **Google Auth Platform → Branding**: set the app name to Kiraya, add your email, and choose audience **External**. Then go to **Audience → Publish app**. If you skip publishing, Google signs Kiraya out every 7 days.
4. Go to **Clients → Create client**, choose type **TVs and Limited Input devices**, and copy the Client ID and Client secret.
5. In Kiraya, open **More → Google Drive backup**, paste both keys, and tap **Connect Google Drive**. Then open google.com/device, enter the code Kiraya shows, and allow access.

Kiraya only gets access to files it creates itself (`drive.file` access), and this sign-in never uses or shows the server address. **Restore** downloads the chosen backup, restarts Kiraya and swaps the data in. The data from before the restore is kept as `before-restore-….db` in the app data folder. For the restart to happen, the container must have a restart policy: the template and the compose file both set `unless-stopped`.

## Data & backup
Everything is kept in `/mnt/user/appdata/kiraya` (database `kiraya.db` plus repair photos in `uploads/`). To download a copy (.zip), use **More → Download full backup**. To restore, stop the container, replace `kiraya.db` with the backup file, and start the container again.

A daily job runs at 06:05 (in the TZ set above). It makes bills that are coming due (if auto-billing is on) and adds late fees to unpaid bills. The Google Drive backup runs at 02:30.

## Run without Docker
```bash
npm install
npm start        # http://localhost:8098, data in ./data
```
