<p align="center"><img src="icon.png" width="96" alt="Screen QR Scanner icon"></p>

<h1 align="center">Screen QR Scanner</h1>

<p align="center">Scan any QR code that's on your PC screen — and always get asked before a link opens.</p>

A small Windows app. See a QR code in a video, a stream, a Discord message, a PDF or a web page?
Click the floating scan button (or press **Ctrl+Shift+Q**): the screen freezes, every code gets a number,
and **Open** and **Copy** appear right on the code you point at.

![Screen QR Scanner: open or copy right on the code, history in day and night themes](docs/preview.png)

## Features

- **One click to scan.** A small floating button sits on the edge of your screen (drag it anywhere,
  right-click it for the menu), or press **Ctrl+Shift+Q** from anywhere. Scans all monitors at full resolution.
- **Act right on the code.** The screen freezes and each code gets a number. Point at a code and its
  buttons appear in its middle: **Open site** and **Copy** for links, **Copy password** for Wi-Fi,
  **Copy number** for barcodes. Nothing opens without your click.
- **Safety check above every link**: the site name, the full address, and a tag for:
  - insecure `http://` links
  - look-alike site names (special characters imitating another site)
  - links hiding a username/password part
- **Spots forged certificate links.** Links on the official Riyadh Municipality site
  (`alriyadh.gov.sa`) get a green **Official site** badge. A link that only imitates it (a similar name
  like `eservices-alriyadh.com`, letter swaps, the official page path on another site, or a fake "gov")
  gets a red **Forged link** warning, and the code turns red.
- **Drag to select an area** when a code is small or crowded; the codes it finds show up right there.
- **Reads more than QR**: Micro QR, Data Matrix, Aztec, and product barcodes (EAN, UPC, Code 128).
- **History** of your last 30 codes in the app window, with a picture of each code. Stays on your PC.
- **Arabic and English** (Arabic by default), **Day and Night themes**.
- **Starts with Windows**, quietly in the tray. Turn it off from the tray menu if you like.
- Runs fully offline: nothing is uploaded anywhere.

## Download

Get the latest version from the **[Releases page](https://github.com/Mzdhn/qr-screen-scan/releases/latest)**:

| File | What it is |
|---|---|
| `Screen-QR-Scanner-Setup-x.y.z.exe` | Installer: adds Start menu and desktop shortcuts, and an uninstaller. |
| `Screen-QR-Scanner-Portable-x.y.z.exe` | Portable: no install, just run it. |

> **"Windows protected your PC"?** The app isn't code-signed (certificates cost money), so SmartScreen may warn
> the first time. Click **More info → Run anyway**. The full source is right here if you'd rather build it yourself.

Once it's running, look for the floating scan button on the right edge of your screen, and the icon in your
system tray (you may need to click the **^** arrow next to the clock).

## Run from source

Requires [Node.js](https://nodejs.org/) 18 or newer.

```powershell
git clone https://github.com/Mzdhn/qr-screen-scan.git
cd qr-screen-scan
npm install
npm start
```

After the first `npm install`, you can also just double-click **`Start QR Scanner.vbs`** to launch it without a console window.

To build the Windows installer and portable exe yourself: `npm run dist` (output goes to `dist/`).

> If npm says Electron's install script was skipped, run `npm approve-scripts electron` and then `npm rebuild electron`.

## How it works

The app captures each screen with Electron's `desktopCapturer`, then decodes every code on it with
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (the ZXing C++ reader compiled to WebAssembly).
The frozen screenshot is shown full screen with each code marked, and links open in your default browser
only when you press **Open site**.

## License

[MIT](LICENSE). Bundled fonts: [Archivo Black](https://github.com/Omnibus-Type/ArchivoBlack),
[Inter](https://github.com/rsms/inter) and [Cairo](https://github.com/Gue3bara/Cairo), all under the
SIL Open Font License (see `fonts/`).
