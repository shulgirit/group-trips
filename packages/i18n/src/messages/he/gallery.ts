/** Gallery add-on: the trip's shared album (apps/mobile/src/components/gallery). */
const gallery = {
  title: "תמונות",
  add: "הוספת תמונות",
  uploading: "מעלה {done} מתוך {total}…",
  empty: "עוד אין תמונות. הוסיפו את הראשונות!",
  emptyReadOnly: "עוד אין תמונות.",
  organizersOnly: "רק המארגנים מוסיפים תמונות לטיול הזה",
  byDay: "לפי יום",
  byPlace: "לפי מקום",
  otherPlaces: "בלי מקום",
  count: { one: "תמונה אחת", two: "2 תמונות", other: "{count} תמונות" },
  share: "שיתוף או שמירה",
  delete: "מחיקת התמונה",
  deleteTitle: "למחוק את התמונה?",
  deleteText: "היא תימחק לכולם בטיול.",
  cancel: "ביטול",
  previous: "התמונה הקודמת",
  next: "התמונה הבאה",
  failed: "משהו השתבש. נסו שוב",
  byWhom: "צולם על ידי {name}",
  /** The server's photo caps (packages/backend/convex/lib/photos.ts) */
  limitDaily: "הגעתם למספר התמונות שאפשר להעלות היום ({max}). אפשר להמשיך מחר",
  limitTrip: "בטיול הזה כבר יש {max} תמונות, המקסימום. כדי להוסיף, מחקו כמה תמונות",
};

export default gallery;
