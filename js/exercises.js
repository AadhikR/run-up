// Common gym exercises, offered when adding to a day. equip: how the weight is usually loaded
// ('plates' = bar or plate-loaded, 'stack' = machine or cable stack, 'none' = dumbbells / bodyweight).
const RAW = {
  Chest: [
    ['Bench press', 'plates'], ['Incline bench press', 'plates'], ['Decline bench press', 'plates'],
    ['Dumbbell bench press', 'none'], ['Incline dumbbell press', 'none'], ['Chest press machine', 'stack'],
    ['Pec deck', 'stack'], ['Cable fly', 'stack'], ['Dumbbell fly', 'none'], ['Push-up', 'none'], ['Chest dip', 'none'],
  ],
  Back: [
    ['Deadlift', 'plates'], ['Barbell row', 'plates'], ['T-bar row', 'plates'], ['Lat pulldown', 'stack'],
    ['Seated cable row', 'stack'], ['Straight-arm pulldown', 'stack'], ['Face pull', 'stack'], ['Pull-up', 'none'],
    ['Chin-up', 'none'], ['Dumbbell row', 'none'], ['Back extension', 'none'],
  ],
  Shoulders: [
    ['Overhead press', 'plates'], ['Dumbbell shoulder press', 'none'], ['Shoulder press machine', 'stack'],
    ['Lateral raise', 'none'], ['Cable lateral raise', 'stack'], ['Front raise', 'none'], ['Rear delt fly', 'none'],
    ['Reverse pec deck', 'stack'], ['Upright row', 'plates'], ['Shrug', 'none'],
  ],
  Biceps: [
    ['Bicep curl', 'none'], ['Barbell curl', 'plates'], ['EZ-bar curl', 'plates'], ['Hammer curl', 'none'],
    ['Preacher curl', 'stack'], ['Cable curl', 'stack'], ['Incline dumbbell curl', 'none'], ['Concentration curl', 'none'],
  ],
  Triceps: [
    ['Tricep extension', 'none'], ['Tricep pushdown', 'stack'], ['Overhead cable tricep extension', 'stack'],
    ['Skull crusher', 'plates'], ['Close-grip bench press', 'plates'], ['Tricep dip', 'none'], ['Tricep kickback', 'none'],
  ],
  Legs: [
    ['Squat', 'plates'], ['Front squat', 'plates'], ['Leg press', 'plates'], ['Hack squat', 'plates'],
    ['Romanian deadlift', 'plates'], ['Hip thrust', 'plates'], ['Goblet squat', 'none'], ['Bulgarian split squat', 'none'],
    ['Lunge', 'none'], ['Leg extension', 'stack'], ['Leg curl', 'stack'], ['Calf raise', 'stack'],
    ['Seated calf raise', 'stack'], ['Hip abduction', 'stack'], ['Hip adduction', 'stack'], ['Glute kickback', 'stack'],
  ],
  Core: [
    ['Plank', 'none'], ['Crunch', 'none'], ['Cable crunch', 'stack'], ['Ab crunch machine', 'stack'],
    ['Hanging leg raise', 'none'], ['Ab wheel rollout', 'none'], ['Russian twist', 'none'],
  ],
};
export const CATALOG = Object.entries(RAW).flatMap(([group, list]) => list.map(([name, equip]) => ({ name, group, equip })));

// Every word typed must appear in the name or muscle group; "biceps" also finds "bicep".
export function matches(text, query) {
  const hay = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, -1))));
}
