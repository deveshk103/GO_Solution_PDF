# Solutions to PDF (Chrome / Brave Extension)

A lightweight, one-click Chromium browser extension that exports full test **Solutions** pages (including all 65+ questions, diagrams, and answer highlights) into a clean, printable PDF—bypassing nested scrollbars, fixed-height iframes, lazy-loaded images, and blank-page print bugs.


<!-- ## Why This Extension Exists

Many online test portals (such as GO Classes AIMTs) render the entire test interface inside a fixed-height scrollable container or embedded frame while keeping the same browser URL across different views. Because of this:
- Standard `Ctrl + P` printing clips after Page 1 or produces blank white pages.
- Full-page screenshot tools stop at the outer viewport or truncate tall pages (Chromium caps PNG height around ~16,384 px).
- External "URL-to-PDF" websites cannot access authenticated sessions or navigate past the course player shell.

This extension runs directly inside your already logged-in browser tab, automatically locates the active Solutions frame, scrolls to force-load all lazy question images, strips broken print-blocking CSS, and opens a clean tab ready for **Save as PDF**. -->

---

## Features
<img width="859" height="90" alt="image" src="https://github.com/user-attachments/assets/93f387bd-daf7-4b51-ac48-2dc211f7552a" />
<img width="273" height="275" alt="image" src="https://github.com/user-attachments/assets/37bc2b32-ca8a-4c12-bc3d-cad0a3db2dc7" />

- **1-Click Export:** No DevTools, no scripts to paste, and no local server required.
- **Full Question Capture:** Automatically scrolls the inner container to load all lazy-loaded question images (e.g., all 65 questions).
- **Preserves Answer Highlights:** Keeps green checkmarks, option labels, and background shading intact.
- **Zero Page Mutation:** Clones the content into a separate clean tab without breaking your active test portal.
- **Privacy First:** Runs 100% locally in your browser; no data or cookies are ever sent to external servers.

---

## Installation (From `.rar` Archive)

### 1. Download & Extract
1. Download the `.rar` archive from this GitHub repository (from the <img width="108" height="32" alt="image" src="https://github.com/user-attachments/assets/c8f4361a-21eb-4a5f-8fd0-e312c7770fb1" /> click on download zip.
).
2. Right-click the downloaded `.rar` file and extract it using **WinRAR**, **7-Zip**, or your OS archive extractor.
3. Open the extracted folder and verify that it contains these 4 files directly inside:
   - `manifest.json`
   - `background.js`
   - `print.html`
   - `print.js`

> **Important:** Keep this extracted folder in a permanent location on your computer (e.g., `Documents/solutions-pdf-ext`). If you delete or move the folder later, the extension will stop working.

### 2. Load Unpacked in Brave / Chrome / Edge
1. Open your browser and go to the extensions management page:
   - **Brave:** `brave://extensions/`
   - **Chrome:** `chrome://extensions/`
   - **Edge:** `edge://extensions/`
2. Toggle **Developer mode** ON (usually in the top-right corner).
3. Click **Load unpacked** (top-left).
4. Select the extracted folder containing `manifest.json`.
5. Click the **Extensions (puzzle piece)** icon in your browser toolbar and **Pin** **Solutions to PDF** so it stays visible for one-click access.

---

## Where to Navigate (Important!)

On portals like GO Classes, the browser URL stays the same (e.g., `.../courses/.../take`) across multiple screens. **Make sure you navigate all the way to the Solutions screen before clicking the extension**, otherwise you will only export the summary card or score report.

Follow this exact path:

1. **Test Start / Result Card** *(Do NOT click the extension here)*
   - You will see the test title (e.g., *GO AIMT - 1, GATE CS 2027*) and a **View result** button.
   - Click **View result**.

2. **Score Overview / Analytics Screen** *(Only click here if you specifically want the score report)*
   - You will see your Percentage, Score, Rank, Accuracy, and the donut chart.
   - Look toward the top-right corner and click **View Solution**.

3. **Solutions Screen** *(Click the extension HERE)*
   - You should now see **`< Solutions`** on the top-left, **`Question Navigation`** on the top-right, and **Question 1** with its options and answer highlights below.
   - Wait 2–3 seconds for the first question to finish loading.

---

## How to Use

1. Navigate to the **Solutions** screen as described above.
2. Click the pinned **Solutions to PDF** icon in your browser toolbar.
3. A small dark notification (`Collecting all questions & images...`) will appear in the top-right corner while the extension scrolls through the inner container to trigger all lazy-loaded images.
4. Once collection finishes, a new clean tab will automatically open, wait for all images to finish loading, and trigger the browser's **Print** dialog.
5. Configure your Print settings:
   - **Destination:** `Save as PDF`
   - **Pages:** `All`
   - **Margins:** `Default` or `Minimum`
   - **More settings → Options:** Check **Background graphics** *(essential for keeping green correct-answer highlights and shaded boxes)*.
6. Click **Save** and choose where to store your PDF.

*(Tip: If you accidentally close the Print dialog before saving, just click the blue **Save as PDF / Print** button in the top bar of the new tab.)*

---

## Troubleshooting

| Issue | Cause & Fix |
| :--- | :--- |
| **Extension exported the Overview/Score page instead of Solutions** | You clicked the icon while on the Analytics screen. Click **View Solution** first so `< Solutions` is visible, then click the extension icon again. |
| **Green answer highlights are missing in the PDF** | In the Print dialog, expand **More settings** and check **Background graphics**. |
| **Some question images didn't load** | Your internet connection may have been slow during the 15-second wait. Wait a few seconds on the newly opened tab until all images appear, then click **Save as PDF / Print** again. |
| **Nothing happens when clicking the icon** | Make sure you are on an `https://` page and that the page has finished loading. Refresh the tab (`F5`), navigate back to **Solutions**, and try again. |
| **Extension disappeared after restarting browser** | You likely deleted or moved the extracted `.rar` folder. Re-extract it to a permanent folder and load it unpacked again. |

---

## Project Structure

```text
solutions-pdf-ext/
├── manifest.json   # Extension configuration (Manifest V3)
├── background.js   # Detects the Solutions frame, scrolls & extracts clean HTML
├── print.html      # Clean printable layout wrapper
└── print.js        # Loads extracted content, awaits image decoding, triggers print
```

---

## Disclaimer

This tool is intended for personal study and offline revision of tests you already have legitimate access to. Please respect the copyright and terms of service of your course provider.
