# Printers & barcode scanners (AliExpress / Kingsway / Melcom)

TaadiPOS works with the cheap **ESC/POS thermal printers** and **barcode guns** sold everywhere in Ghana. No special drivers are needed on Android.

**Always use Google Chrome** (or Edge on Windows). Direct printer connections don't work in Firefox or on iPhone Safari. On iPhone, use browser printing with an AirPrint-capable printer.

---

## Recommended starter kits

| Shop | Device | Printer | Scanner | Approx. cost (AliExpress → Ghana) |
|---|---|---|---|---|
| Kiosk / small provisions | Android phone or 8" tablet | 58mm **Bluetooth** portable (Goojprt PT-210, MTP-II, Xprinter XP-P300) | Bluetooth or 2.4G wireless gun | ₵450 – ₵800 |
| Busy shop / pharmacy | 10" Android tablet on a stand | 58mm or 80mm **USB** (Xprinter XP-58IIH / XP-80C) + OTG cable | USB wired gun | ₵700 – ₵1,300 |
| Mini-mart / supermarket | Windows laptop or mini-PC | 80mm USB with **auto-cutter** + RJ11 cash drawer | USB omnidirectional desk scanner | ₵1,500 – ₵3,000 |

**Battery tip for power cuts:** a tablet plus a Bluetooth portable printer runs a full day on battery. Most portable printers charge over USB from a power bank.

---

## Connecting a printer

Open **Settings → Printer & scanner** and choose one option:

### A. Bluetooth (direct): best for Android phones and tablets
1. Turn the printer on.
2. Tap **Connect printer** and pick it from the list. It's usually named `MTP-II`, `PT-210`, `BlueTooth Printer` or `Printer001`.
3. Tap **Print test page**.
4. Chrome remembers the printer. If it disconnects, tap Connect again.
> If your printer **doesn't appear**, it is probably an older "Classic Bluetooth" (SPP) model. Use option **E (RawBT)** instead.

### B. USB cable (direct): Android tablets via OTG, Chromebooks
1. Plug the printer in. On Android, use a USB-OTG adapter.
2. Tap **Connect printer** → choose it → **Allow**.
> **On Windows**, the printer's own driver blocks direct USB. Use **A**, **C** or **D** instead.

### C. COM / Serial port: Windows with "virtual COM" printers
Some printers (including paired Bluetooth printers on Windows) show up as `COM3`, `COM5` and so on. Choose **COM / Serial port** → Connect → pick the port. Most use speed 9600, which TaadiPOS handles automatically.

### D. Windows / browser print: works everywhere
1. Install the printer's Windows driver. It's on the mini-CD or the AliExpress product page. Search "Xprinter driver" or "POS-58 driver".
2. In Windows printer settings, set **paper size** to 58mm or 80mm (e.g. "72mm x 3276mm" for 80mm, "48mm x 3276mm" for 58mm), and make it the **default printer**.
3. In Chrome's print window, untick **Headers and footers** and set Margins to **None** once. Chrome remembers these settings.
4. **Silent printing (optional, for busy tills):** add `--kiosk-printing` to the Chrome shortcut target, e.g.
   `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing https://YOUR-TAADIPOS-URL/app`.
   Receipts then print instantly with no dialog.

### E. RawBT app (Android, older Bluetooth printers)
1. Install **RawBT ESC/POS** from the Play Store (free).
2. In RawBT, pair and select your printer, and set the paper width.
3. In TaadiPOS, choose **RawBT app**. Each receipt is sent straight to RawBT.

### Options
- **Print receipt automatically after each sale**: saves a tap.
- **Open cash drawer on cash sales**: for drawers plugged into the printer's RJ11 "DK" port. Needs A, B or C.
- **Copies**: e.g. 2 copies, one for the shop's records.
- **Paper width** (58 or 80mm) is set in **Settings → Shop & receipt**.

Receipts print **"GHS"** instead of "₵", because most cheap printers can't print the cedi symbol.

---

## Barcode scanners

Every USB, 2.4G-dongle and Bluetooth scanner works out of the box. They "type" the barcode like a keyboard and press Enter.

1. Plug in the dongle or cable, or pair the Bluetooth scanner in Android or Windows settings. Most use **HID mode**; scan the "HID" or "Keyboard" setup barcode in the manual if needed.
2. Go to **Settings → Printer & scanner → Barcode scanner** and scan anything. You should see "Scanner works!".
3. On the **Sell** screen you can scan at any time, even without clicking the search box. The product is added instantly with a beep.
4. Unknown barcode? You'll hear an error beep. A manager can add the product from **Products → Add product**: click the barcode box and scan.

**Setup barcodes to check in the scanner's manual (if scanning misbehaves):**
- *Add Enter / CR suffix*: **must be ON** (the factory default).
- *Keyboard language*: **US English**. Wrong language settings swap digits and symbols.
- For Bluetooth scanners on Android, if the on-screen keyboard disappears, that's normal.

**No scanner? Use a camera.** Tap the **camera icon** on the Sell screen, or **Scan with camera** on Receive stock. It works with:
- **Laptop webcams** and **USB webcams** (Windows, Mac, Chromebook: Chrome, Edge or Firefox)
- **Android phones and tablets** (uses the phone's own fast barcode reader)
- **iPhones and iPads** (Safari or Chrome)

The first time, the browser asks to use the camera: click **Allow**. If you blocked it by mistake, click the camera icon in the address bar, choose Allow, and reload.

Webcam tips:
- Bright room. Hold the barcode **still**, inside the gold box, about a hand's length (15–25 cm) away.
- Laptop webcams can't focus very close: if it won't read, move the item **further away**, not closer.
- Tilt it slightly if a light reflects on shiny packets.
- **Small barcodes:** hold them in the **middle** of the box. TaadiPOS enlarges and sharpens the middle of the picture, so bars as thin as one pixel can still be read. On phones, tap **2×** (it starts at 2× already) instead of bringing the phone very close, and tap the picture to focus. Dark shop? Tap the **flashlight**.
- **Round tins and bottles** (Milo, tomato paste, sardines, drinks, cream tubes): the barcode bends away at the sides. TaadiPOS "unrolls" the curve in the picture, so most curved barcodes now read. For the best result, **turn the tin so the middle of the barcode faces the camera**, and hold it a little further back (a hand's length) instead of very close. Very close makes the curve worse. Phones: tap 2× to zoom from further away.
- If nothing reads for about 10 seconds, a yellow **Not reading?** box appears with these tips and one big button: **Still not? Read the numbers instead**.
- Still won't read? Tap **Barcode too small or bent? Read the numbers instead** and take a photo of the numbers under the bars (needs internet), or type them. A wrong number is refused automatically (the last digit is a check).
- The camera stays open, so you can show item after item. Holding the same item still won't add it twice; take it away and show it again to add another.
- If the laptop has two cameras (built-in + USB), use the **Switch camera** button; TaadiPOS remembers your choice.
- It works offline too: the barcode reader is saved on the device after the first use.

**Add products with the camera (easiest for new shops).** Products → **Add with camera**. Three big steps, with a friendly voice that says what to do (tap the speaker button to turn it off):
1. **Name**: show the front of the tin or packet and press **Take photo**. TaadiPOS reads the name for you (needs internet). You can also press the **microphone** and say the name, or type it.
2. **Barcode**: show the black lines. It moves on by itself when it reads them. No barcode? Press **No barcode on it** and TaadiPOS makes one you can print. It warns you if that barcode is already saved.
3. **Price**: type the selling price (and how many you have), then **Save product** → **Add another product**.

The photo reader allows 80 photos per shop per day (12 a day in the free demo). Typing and speaking always work. The normal product form also has a **Read** button next to the name and a camera button next to the barcode.

For a busy till a real scanner (GH₵150–300) is still faster, but the webcam is perfect for starting out or as a backup.

**Products without barcodes** (loose rice, kenkey, sachets): just tap them on the screen, or print your own barcode labels. Any 12–13 digit number works; tap "Generate one" when adding the product.

---

### Receiving a supplier delivery (scan to restock)

Owner panel → **Receive stock**, or the gold **Receive stock** button on Products.

1. Scan each item from the delivery. Every scan adds 1. Scan it again for 2, 3… or tap the number and type the amount (for example 24 for a carton).
2. A barcode the shop has never sold opens **Add product** with the barcode already filled in. Type the name and prices, save, and it joins the list.
3. No scanner? Use **Scan with phone camera** (Android Chrome), or type 2–3 letters in the search box.
4. If the supplier changed the price, tap the item and update the cost. The page warns if cost is above the selling price.
5. Press **Save delivery** and add a supplier or invoice note if you like. All the stock goes up at once, every product's history shows who received it, and you can print the list on the receipt printer.

The list is saved on the device while you work, so a power cut or a closed tab loses nothing.

## Troubleshooting

| Problem | Fix |
|---|---|
| Printer prints strange symbols | It isn't in ESC/POS mode, or the wrong option is chosen. Try option D (Windows) or E (RawBT). |
| Text is cut off on the right | Set the paper width to **58mm** in Settings → Shop & receipt. |
| Bluetooth printer not in the list | Turn it off and on. Make sure Location and Bluetooth are on (Android). Otherwise use RawBT. |
| "Access denied" on USB in Windows | Windows owns the printer. Use option D (driver) or C (COM). |
| Scanner types wrong characters | Set the scanner's keyboard language to US English using its manual. |
| Scanner adds product twice | Turn off the scanner's "prefix/suffix Tab" in its manual; keep only Enter. |
