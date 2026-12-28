# Printman Connect • pilot release

Printman Connect sends new, confirmed, paid web orders to one paired shop computer. It supports Windows x64 and a universal Mac build for Intel and Apple silicon. The website and agent must both be set up. No subscription to a cloud printing provider is required. Hosting and database usage still apply.

## Update the website first

1. Back up Supabase and use a staging project. Follow START-HERE.txt and README.txt for credentials, payment webhooks, private storage and the deletion scheduler.
2. Run the **entire updated setup.sql** in Supabase SQL Editor, including the new queue functions. Keep the automatic cleanup schedule in schedule.sql active. Check that the returned storage host is your standard HTTPS project at *.supabase.co. Custom storage domains need an explicit change to the agent allowlist.
3. Deploy the web project at the ZIP root to your HTTPS domain. Keep the service key and payment credentials on the server. Do not copy either into Connect. The connect directory contains desktop source only. Do not publish customer data, private configuration or signing keys.
4. Sign in as the shop owner. AutoPrint starts off. The old Ctrl/Command K shortcut and quick menu have been removed.

## Install on the shop computer

Use a dedicated, protected shop OS account. This is a pilot build without a verified publisher signature or Apple notarization. Windows or macOS may block launch. Use properly signed builds for customer distribution. Keep system software, PDF software and printer drivers current.

- **Windows x64** • Extract the Windows ZIP to a permanent folder on the computer. Install current [SumatraPDF](https://www.sumatrapdfreader.org/download-free-pdf-viewer) in its default location under Program Files or Local AppData. Launch Printman-Connect.exe. Windows PowerShell and Get-Printer must be available.
- **Mac** • Open the DMG and copy Printman Connect.app to Applications. Eject the disk, then open the app from Applications. It uses macOS lp and lpstat. Use macOS 12 or later.
- **Both** • First install a working physical printer in the OS and test a single page. The app opens a browser control panel at http://127.0.0.1:48762/ on that computer only. No inbound network port or remote control service is needed.

## Pair and enable

1. In the shop dashboard choose **Settings → Printman Connect → Pair computer**. Copy the private pairing link. Never send it to a customer. The code works once and expires after five minutes.
2. Paste the link in Connect on the shop PC or Mac and choose **Pair computer**. Verify the shop name. Replacing a computer revokes the old token and pauses automation.
3. Select an A4 black-and-white queue. Optionally select A4 colour and A3 black-and-white queues. A queue can be used for multiple roles if the driver supports them. Avoid virtual printers. Enable duplex only if all selected printers support it. The default ceiling is 50 printed pages including copies. Choose startup on login if desired and save.
4. Refresh Settings using **Check connection** after a few seconds. Choose **Enable AutoPrint**. The agent checks about every six seconds while running. Keep the computer awake, connected and signed in. The browser can close. Reopen the app for local settings. Printer discovery may take about 40 seconds to refresh.
5. Place a test order with a non-sensitive one-page PDF. Before payment, check there is no output. After receiving payment, verify exactly one copy, then manually mark Ready and Complete after checking and handing over the prints. Test the gateway in test mode, cash, UPI review, multiple pages, duplex, photos and selected page ranges on each driver before accepting live jobs.

## What prints

- Online gateway orders enter the queue after server capture verification. A typed UTR alone never starts a job. For direct UPI the owner must verify the bank credit and confirm receipt. For cash, confirm only after collecting money. The shop continues to handle physical delivery.
- The queue accepts newly paid orders still marked New with live uploads. Historical paid orders, already printed jobs, expired files and walk-in billing without uploads are excluded. Enabling AutoPrint does not backfill previous payments.
- The agent prepares the complete order before submission. The page limit includes all copies. A3 colour, A1/A2, binding, unsupported duplex, missing optional printers and excessive pages require manual attention. Driver support for orientation, colour, page ranges, copies, trays and duplex varies. Use dedicated printer presets and confirm sample output. If the main printer is unavailable, jobs wait until it returns or the upload expires.
- **Sent to printer** means the print command succeeded. The printer might still be offline, jammed or out of paper. Watch the system queue. For queued or preparing jobs, the owner can choose **Switch to manual** before dispatch. Pausing stops new automatic submissions. Existing pending jobs can resume when enabled. Pausing does not recall a job already sent to the OS.
- A claim can be renewed after two minutes only before dispatch. Once sending starts, the server will not automatically replay uncertain jobs. If interrupted, check the printer queue and actual output, including partial multi-document jobs. After five minutes a stalled dispatch exposes manual actions. Reprint only missing pages. No printer can guarantee exactly-once physical output under every failure.
- Automatic access ends at the earliest document expiry (15 minutes from upload) or delivery. The server scheduler removes expired uploads on its next successful run. An expired paid job needs customer follow-up. An order receipt does not guarantee output. If the customer has paid, avoid charging again.

## Privacy and maintenance

The agent uses short-lived signed download URLs and a device token. Pairing and device tokens are stored as hashes on the shop server. The computer stores its bearer token in the current user's settings.json in LocalAppData/Printman Connect on Windows or ~/Library/Application Support/Printman Connect on Mac. The token is not encrypted by the app. Protect that folder and do not share it. Keep the machine account private and exclude this folder from backups. Print jobs use temporary PDF files removed after submission or error, with retry on the next cycle or launch after a crash. Power loss or a file lock can delay removal. The OS spooler, printer storage and manually saved copies have separate retention policies. Check those before promising file deletion. Printman keeps order and sales records.

To remove the agent, disconnect in the shop dashboard, clear startup and save locally, stop Connect, then remove the application and local settings folder. For a lost computer disconnect immediately. A signed URL already issued may remain valid for up to 90 seconds within file expiry.

## Developer notes

The agent is written in Go with no third-party Go modules. Build from connect with Go 1.25 or a compatible maintained release. Use go test ./... on Linux for the mock spooler tests. The Mac build script uses macOS system packaging tools. Sign and notarize for commercial distribution with your own developer credentials. On Windows use the build command below and sign with your publisher certificate.

    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -H=windowsgui" -o Printman-Connect.exe .

Website tests use npm ci, npm test, and the jsdom harness as configured under .github/workflows. This release was tested with simulated payment, storage and print endpoints, plus embedded Postgres. It has not been tested on a physical printer or live payment account.
