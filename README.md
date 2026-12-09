# Sayr PWA — Russian ↔ Uzbek

Sayr is an installable, offline-capable Progressive Web App for learning practical Russian and Uzbek vocabulary and expressions. The interface is in Uzbek Latin script.

## Included

- Russian → Uzbek and Uzbek → Russian practice directions.
- Flashcards with answer reveal, examples, notes and speech playback where the browser has a suitable voice.
- Multiple-choice quiz.
- Vocabulary library with search, topic filters, add/edit/delete.
- 200 starter travel, everyday conversation and useful-expression entries.
- Review scheduling: correct answers move a card through 1, 3, 7, 14, 30, 60 and 90-day intervals; incorrect answers bring it back after approximately 14 minutes.
- Study statistics and review history.
- CSV vocabulary import/export.
- Full JSON backup/restore, including every card's review counters, interval, next review date, learning streak, settings and the complete review log.
- IndexedDB local storage and service-worker caching for offline use after the first successful visit.

## Deploy with GitHub Pages

The app is a static website. It does not need a server, database account, paid hosting, or Apple Developer subscription.

1. Create a new public GitHub repository, for example `sayr-pwa`.
2. Unzip this archive on your computer.
3. Upload the **contents** of the `Sayr-PWA` folder to the repository root. `index.html`, `app.js`, `styles.css`, `manifest.webmanifest`, `sw.js`, `seed-data.json`, the CSV and `icons/` must be at the top level / in their shown folders. Do not upload only the ZIP file.
4. In GitHub, open the repository's **Settings → Pages**.
5. Under **Build and deployment**, choose **Deploy from a branch**.
6. Select branch **main** and folder **/(root)**, then click **Save**.
7. Wait for GitHub Pages to publish the site. The site address will look like `https://YOUR-USERNAME.github.io/sayr-pwa/`.
8. Open the published address once while online. This first visit loads the app shell and starter data and registers the offline service worker.

GitHub Pages serves the site over HTTPS, which is required for service workers and PWA offline support.

## Install on iPhone

1. Open the published GitHub Pages address in **Safari** (not an in-app browser).
2. Tap Safari's **Share** button.
3. Choose **Add to Home Screen**. Depending on iOS version, the option may be lower in the share sheet; scroll if needed.
4. Keep **Open as Web App** enabled if the option is shown, then tap **Add**.
5. Launch Sayr from the new Home Screen icon. After the first online load, the app shell and starter vocabulary are cached for offline use.

On desktop Chromium-based browsers, the browser may show an install control. On iPhone, use Safari's Share → Add to Home Screen flow.

## Moving to a new phone / backing up progress

On the old phone:

1. Open Sayr and go to **Zaxira**.
2. Choose **To‘liq zaxira nusxasini yuklab olish**.
3. Save the JSON file in iCloud Drive, Files, or another location accessible from the new phone. On iPhone, the Share sheet may open so you can choose **Save to Files**.

On the new phone:

1. Open the same published Sayr address and add it to the Home Screen.
2. Go to **Zaxira → Zaxira nusxasini tiklash**.
3. Select the JSON backup file.

The JSON backup contains the vocabulary (including custom words), review counters, correct/incorrect totals, intervals, due dates, streaks, app settings, and the complete study log. Restoring replaces the destination device's current Sayr data; export it first if you need to keep it.

**Important:** the app is local-first, not cloud-synced. Data is stored on the device in the browser's local database. A backup is needed to move progress to a new phone. Keep the backup file somewhere safe. Use the same published app address when restoring; changing the domain or repository URL creates a separate browser storage location.

## CSV format

The provided CSV is included both as `Sayr_Russian_Uzbek_Travel_and_Speaking_200.csv` and as the first-run data in `seed-data.json`. The app imports UTF-8 CSV files with `Russian` and `Uzbek` columns. Optional columns are `PartOfSpeech`, `WordForms`, `PronunciationRussian`, `PronunciationUzbek`, `ExampleRussian`, `ExampleUzbek`, `Notes` and `Category`.

CSV is for exchanging vocabulary. Use the JSON backup to preserve study progress and history.

## Development / versioning

This is a dependency-free static PWA; no Node.js build step is required. Update the `CACHE_NAME` in `sw.js` whenever you make a release so installed copies fetch the new app shell. Increment the `APP_VERSION` in `app.js` at the same time.

## Browser support note

The app uses IndexedDB for persistent local data and a service worker for offline caching. Speech playback depends on the voices provided by the device/browser; Uzbek voice availability varies. The app remains usable without speech playback.


## Version 1.1.0 — spaced repetition ratings

After revealing a flashcard answer, choose one of four ratings: **Again**, **Hard**, **Good**, or **Easy**. The selection schedules the next review and is saved with the card history. Again schedules a short relearning step (10 minutes); Hard uses a modest interval increase; Good uses a larger increase; Easy uses the longest interval. The full schedule and review log are included in JSON backup/restore.
