import type he from "../he/gallery";

const gallery: typeof he = {
  title: "Photos",
  add: "Add photos",
  uploading: "Uploading {done} of {total}…",
  empty: "No photos yet. Add the first ones!",
  emptyReadOnly: "No photos yet.",
  organizersOnly: "Only the organizers add photos to this trip",
  byDay: "By day",
  byPlace: "By place",
  otherPlaces: "No place",
  count: { one: "1 photo", two: "2 photos", other: "{count} photos" },
  share: "Share or save",
  delete: "Delete photo",
  deleteTitle: "Delete this photo?",
  deleteText: "It's deleted for everyone in the trip.",
  cancel: "Cancel",
  previous: "Previous photo",
  next: "Next photo",
  failed: "Something went wrong. Try again",
  byWhom: "Taken by {name}",
  limitDaily: "You've reached today's photo limit ({max}). You can add more tomorrow",
  limitTrip: "This trip already has {max} photos, the maximum. Delete some to add more",
};

export default gallery;
