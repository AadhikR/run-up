# Run Up: hosting your own copy

The app is a set of static files. All data lives on the phone, with no server or database.
To use the shared version, just open [aadhikr.github.io/run-up](https://aadhikr.github.io/run-up/).
Follow these steps only if you want to host your own copy.

## 1. Put the app on GitHub Pages (free, about 10 minutes)

A phone can only install a web app from an `https://` address. GitHub Pages gives you one.
The repository has to be **public** on a free account, so never put personal data in these files.
Your data stays in the app on your phone.

1. Sign in at https://github.com and click **New repository** (the **+** at the top right).
2. Name it `run-up`, set it to **Public**, and click **Create repository**.
3. On the empty repo page, click **uploading an existing file**.
4. Select **everything inside** the app folder (`index.html`, `sw.js`, `manifest.webmanifest` and the
   `css`, `js` and `icons` folders), and drag it onto the page. Drag the contents, not the folder itself,
   so `index.html` ends up at the top level.
5. Click **Commit changes**.
6. Go to **Settings → Pages**. Under *Build and deployment*, set Source to **Deploy from a branch**,
   choose branch **main** and folder **/ (root)**, then click **Save**.
7. After a minute or two, the page shows your address: `https://<your-username>.github.io/run-up/`.

Hosting only serves the app's files. Weights, runs and workouts never leave the phone.

## 2. Install on the phone

1. Open the app address on the phone:
   - **iPhone:** use Safari, tap Share → *Add to Home Screen*.
   - **Android:** use Chrome, tap ⋮ → *Install app* (or *Add to Home screen*).
2. Open **Run Up from the home-screen icon**, not the browser tab. On iPhone the home-screen app keeps
   its data separately from Safari.
3. Fill in the setup screen and pick what you want to track. The short guide that follows explains each tab.

## 3. Bring in your Strava runs (optional)

Strava's API needs a paid subscription, so Run Up imports Strava's own export files instead.

1. On strava.com (on a computer, or Safari with *Request Desktop Website*), go to **Settings → My Account →
   Download or Delete Your Account → Get Started → Request Your Archive**.
2. Strava emails a download link, usually within a few hours. Save the zip to Files.
3. In Run Up, on the **Running** tab, tap **Import → Choose files** and pick the zip. Runs already in the app are skipped.

Strava only lets you request the archive about once a week. For a newer run, open it on strava.com, tap
**⋯ → Export GPX → Download**, and import that file, or add the run by hand with **Add**.

## Good habits

- **Back up now and then:** Settings → *Save backup file*, then keep it in Files, Drive or iCloud.
  Removing the app from the home screen deletes its data. *Restore from file* adds a backup's data back without removing anything.
- Weigh in 3–4 mornings a week, before eating, so the trend and weekly averages stay meaningful.

## What the numbers are based on

| What | Method |
|---|---|
| Resting burn | Mifflin-St Jeor equation (your height, weight, age and sex) × your activity level |
| Run calories | ACSM running equation. "Eat back" removes the resting calories you'd burn anyway (≈ 1 kcal per kg per km) |
| Weight-change targets | 0.25–0.5 % of body weight per week, ≈ 7,700 kcal per kg |
| Protein | 1.6–2.2 g per kg per day (Morton et al., 2018) |
| Weight trend | Least-squares line over the last 4 weeks, with missed days filled in from the weigh-ins either side |
| Race estimates | Riegel formula and Daniels VDOT from your best recent run of 3 km or more |
| Running levels | Running Level standards by age and sex |
| Training paces | Daniels' Running Formula intensities from your VDOT |
| Running load | Last 7 days vs your 4-week weekly average; keep it roughly 0.8–1.3 |
| Gym | First weight you set = baseline; every increase is logged with its date; Epley 1-rep max |
