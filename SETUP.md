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

## 2. Create your Strava API app (about 3 minutes)

1. Open https://www.strava.com/settings/api while logged in to Strava.
2. Fill in:
   - **Application Name:** Run Up
   - **Category:** Training
   - **Website:** your app address from step 1
   - **Authorization Callback Domain:** `<your-username>.github.io` (no `https://`, no `/run-up`)
3. Save. Keep this page open: you'll need the **Client ID** (a number) and **Client Secret**.
   Don't share the secret or post it anywhere. The app only stores it on your phone.

## 3. Install on the phone and connect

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
5. In Settings → Strava, paste the Client ID and Secret, then tap **Connect Strava** and approve.
   - If Strava opens in a browser and sends you back there instead of the app, copy that page's full
     address (it contains `code=`). Back in the app, open *Strava sent me back to a browser*, paste it and tap *Finish connecting*.
6. The first sync pulls all your past runs. After that, tap **Sync Strava** on the Running tab.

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
