# Sway

*Transfer through motion.*

Pick a photo on your iPhone. Flick your wrist. A soft blue orb wakes up in the corner of your Windows desktop, and the photo opens in your viewer. The file travels over your own Wi-Fi.

<!-- DEMO_VIDEO: Replace this comment with [Watch the flick-to-desktop demo](YOUR_VIDEO_URL). -->

## What happens between the flick and the photo?

1. **The phone catches the flick.** Tap **Arm flick** to listen for motion. The browser checks acceleration, rotation, and direction across several samples. One deliberate flick disarms the gesture and signals the paired laptop.
2. **The orb reacts before the bytes arrive.** While the phone fingerprints the file in small chunks, the Windows overlay responds to the gesture. Once the HTTPS upload starts, the orb's motion follows the speed and progress measured by the receiver.
3. **Windows checks the landing.** The receiver streams the upload to a temporary file and calculates its own SHA-256 digest. If the two digests match, Sway moves the file into **Received**. For supported photos and videos, it checks the file type and opens the default viewer.

The phone side runs in Safari. On Windows, a Node.js receiver handles the bytes and a draggable WPF overlay draws the orb. You can send documents with the same flick, tap **Send manually**, or pull a file back from the laptop.

## Pair your phone

1. Open `dist/Sway/Sway.exe`. Keep the executable with the rest of the package.
2. On first setup, transfer the public certificate `sway-root.cer` to your iPhone. Install the profile, then enable it in **Settings > General > About > Certificate Trust Settings**. Keep private keys on the PC.
3. Right-click **Sway** in the Windows notification area and select **Pair a phone**. Scan the QR with the iPhone Camera, open the link, and approve the pairing request on Windows.

The QR expires after five minutes. The approved browser can reconnect at the same address for 30 days. **Forget this laptop** clears its access. Pairing another browser replaces the previous one.

## Send and receive

**iPhone to Windows.** Choose a file, tap **Arm flick**, allow motion access, and flick sideways once. Keep the page open until it confirms delivery. **Send manually** works with motion turned off. Find the file under **Received files** in the tray menu.

**Windows to iPhone.** Open **Outgoing files** from the tray menu and copy a file there. On the phone, tap **Refresh** under **From Windows**, then tap the filename to download it.

The desktop orb can be dragged out of the way. During a transfer it shows the filename, speed, and time remaining. Supported photos and videos open in the default Windows viewer after verification. Turn off **Open verified photos and videos** in the tray menu if you prefer to open them yourself.

## Connection and storage

Both devices need to reach each other on the same private network. If the phone cannot connect, check the laptop's Wi-Fi address and its Windows private-network firewall settings. The HTTPS certificate is tied to that address and the server certificate lasts 90 days.

A standalone installation keeps its certificate and transfer folders under `%LOCALAPPDATA%\Sway`. Upgrades reuse the existing profile and trusted certificate. When run from this project's build folder, the app reuses the project's existing configuration if present.

The receiver accepts one upload at a time, up to 16 GiB. It checks the SHA-256 digest before moving the temporary file into Received. A unique prefix keeps uploads with the same filename separate. Interrupted uploads restart from the beginning.

## Development

Use Windows x64, Node.js 24, and OpenSSL (included with Git for Windows). For a fresh checkout, substitute the PC's private Wi-Fi address below.

```powershell
.\setup.ps1 -Address 192.168.1.42
npm test
.\start.ps1
```

If this checkout already has a working certificate in `.local`, skip setup. Quit the tray app before starting the development receiver. In development mode, the QR and pairing prompt appear in the terminal.

Run `.\build-desktop.ps1` to build the portable Windows folder using .NET Framework 4.x. [Transfer internals](LEARNING.md) covers streaming, verification, and browser downloads.
