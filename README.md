# Run Up

A fitness tracker for your phone that brings running, gym training and body weight together in one place. It's a web app you add to your home screen. It works offline, needs no account, and keeps every bit of your data on your own phone.

**Try it:** [aadhikr.github.io/run-up](https://aadhikr.github.io/run-up/). On iPhone, open it in Safari, tap Share, then **Add to Home Screen**.

<p>
  <img src="screenshots/1-home.png" width="220" alt="Home screen with body weight, goal progress, this week's activity and insights">
  <img src="screenshots/2-running.png" width="220" alt="Running tab with weekly distance chart and 5K, 10K and half marathon times ranked by age">
  <img src="screenshots/6-gym.png" width="220" alt="Gym tab with the week's schedule and today's workout">
  <img src="screenshots/9-weight.png" width="220" alt="Weight tab with a 7-day average trend line and goal">
</p>

## What it does

**Home** gives you the week at a glance: your weight and how close you are to your goal, which days you trained, and short insights worked out from your own data.

**Running**
- Import your full Strava history from Strava's data export, or add runs by hand.
- 5K, 10K and half marathon times are ranked against runners of your age and sex, using Running Level standards.
- Pace analysis covers your trend over time, fitness change, how much of your running is easy, pacing within runs, the cost of hills, and pace by distance.
- Personal training paces (easy, marathon, threshold, interval, repetition) come from your VDOT, using Daniels' Running Formula.
- Each run shows a route map, km splits, how it compares with your other runs, and the calories to eat back.

**Gym**
- A weekly schedule (Push, Pull, Legs or rest days) shows on the calendar and repeats every week.
- Each day can have its own sets, rep range, rest time and note, and a whole plan can be loaded from a file.
- Each date gets its own record. Change a single day, copy a workout to another date, or mark a rest day.
- A searchable list of 70 common exercises, or make your own.
- Weight entry that matches the equipment: tap the pin on a machine stack, the plates on a barbell, or type a dumbbell weight.
- Your first weight is the baseline. Every increase is recorded as progress.

**Weight**
- Log weigh-ins, or paste in a list of old ones.
- Days you miss are filled in from the weigh-ins either side, and the 7-day average line smooths out daily noise.
- See weekly averages, your 4-week trend, and how much more or less to eat to stay on pace for your goal.

<p>
  <img src="screenshots/3-pace.png" width="220" alt="Pace chart with trend line and pace insights">
  <img src="screenshots/4-training-paces.png" width="220" alt="Training paces table and pace by distance">
  <img src="screenshots/5-run-detail.png" width="220" alt="Single run with comparison notes, calories, route map and splits">
</p>
<p>
  <img src="screenshots/7-schedule.png" width="220" alt="Weekly gym schedule with named days and rest days">
  <img src="screenshots/8-exercise-search.png" width="220" alt="Exercise picker filtered by the search 'curl'">
  <img src="screenshots/0-welcome.png" width="220" alt="First-run setup choosing what to track">
  <img src="screenshots/10-guide.png" width="220" alt="Welcome guide explaining the Gym tab">
</p>

New users pick which of Running, Gym and Weight they want to track, then a short guide walks through each tab.

## How it's built

- Plain HTML, CSS and JavaScript modules, with no framework and no build step.
- Installable and offline thanks to a web app manifest and a service worker.
- Data is stored in IndexedDB on the device, with backup and restore through a JSON file.
- Charts are hand-drawn SVG. Route maps use Leaflet with OpenStreetMap tiles.
- The Strava import reads the export zip right in the browser, including GPX routes and splits.
- Hosted on GitHub Pages.

The screenshots use made-up demo data.
