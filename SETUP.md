# Run Up: getting it on your phone

The app is a set of static files. Your data lives only on your phone, with no server or database.
You need to do three things, once.

## 1. Put the app on GitHub Pages (free, about 10 minutes)

A phone can only install a web app from an `https://` address. GitHub Pages gives you one.
The repository has to be **public** on a free account, which is why none of your personal data
is in these files. Your weigh-ins and birthday are in `run-up-my-data.json`, which sits outside this
folder. Don't upload that file.

1. Sign in at https://github.com and click **New repository** (the **+** at the top right).
2. Name it `run-up`, set it to **Public**, and click **Create repository**.
3. On the empty repo page, click **uploading an existing file**.
4. Open the `raj-fitness` folder in File Explorer, select **everything inside it** (`index.html`, `sw.js`,
   `manifest.webmanifest`, `SETUP.md` and the `css`, `js` and `icons` folders), and drag it onto the page.
   Drag the contents, not the folder itself, so `index.html` ends up at the top level.
5. Click **Commit changes**.
6. Go to **Settings → Pages**. Under *Build and deployment*, set Source to **Deploy from a branch**,
   choose branch **main** and folder **/ (root)**, then click **Save**.
7. After a minute or two, the page shows your address: `https://<your-username>.github.io/run-up/`.

**To update later:** open the repo, click **Add file → Upload files**, drag in the changed files and commit.

Hosting only serves the app's files. Your weights, runs and workouts never leave your phone.

## 2. Request your Strava archive (2 minutes, then wait)

Strava's API needs a paid subscription, so Run Up imports Strava's own files instead.

1. On strava.com (on a computer, or Safari with *Request Desktop Website*), go to **Settings → My Account →
   Download or Delete Your Account → Get Started → Request Your Archive**.
2. Strava emails you a download link, usually within a few hours. Download the zip and put it in
   iCloud Drive, or AirDrop it to the phone.

## 3. Install on the phone and import

1. Open your app address on the phone:
   - **iPhone:** use Safari, tap Share → *Add to Home Screen*.
   - **Android:** use Chrome, tap ⋮ → *Install app* (or *Add to Home screen*).
2. Open **Run Up from the home-screen icon** (not the browser tab). This matters on iPhone, because
   the home-screen app keeps its data separately from Safari.
3. **Bring in your past weigh-ins.** Put `run-up-my-data.json` (from your PC's Downloads folder) in iCloud Drive,
   or AirDrop it to the phone and save it to Files. In the app, tap the gear → **Restore from file** and pick it.
   This loads your 127 weigh-ins and your birthday. Do this **before** logging anything new, because restoring
   replaces what's in the app.
4. In Settings, add your **height** and **goal weight**, and save.
5. On the **Running** tab, tap **Import → Choose files** and pick the archive zip. That loads every past run,
   with routes, splits, heart rate and Strava's calories.
6. **After each new run:** in Safari, open the run on strava.com, then tap **⋯ → Export GPX → Download**. If you don't see the ⋯ menu, tap *aA → Request Desktop Website*.
   Then in Run Up, tap **Import** and pick the file. Importing the same run again updates it; it never duplicates.

## Good habits

- **Back up now and then:** Settings → *Save backup file*, then keep it in Files, Drive or iCloud.
  If you clear Safari or Chrome data, or change phones, *Restore from file* brings everything back.
- Weigh in 3–4 mornings a week, before eating, so the trend and weekly averages stay meaningful.

## What the numbers are based on

| What | Method |
|---|---|
| Resting burn | Mifflin-St Jeor equation (height, weight, age 19, male) × your activity level |
| Run calories | Strava's figure when it has one, otherwise ACSM running equation. "Eat back" removes the resting calories you'd burn anyway (≈ 1 kcal per kg per km) |
| Lean-gain target | 0.25–0.5 % of body weight per week, ≈ 7,700 kcal per kg |
| Protein | 1.6–2.2 g per kg per day (Morton et al., 2018) |
| Weight trend | Least-squares line over the last 4 weeks of weigh-ins |
| Race estimates | Riegel formula and Daniels VDOT from your best recent run of 3 km or more |
| Running load | Last 7 days vs your 4-week weekly average; keep it roughly 0.8–1.3 |
| Gym | First weight you set = baseline; every increase is logged with its date; Epley 1-rep max |
