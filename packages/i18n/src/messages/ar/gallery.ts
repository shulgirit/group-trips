import type he from "../he/gallery";

const gallery: typeof he = {
  title: "الصور",
  add: "إضافة صور",
  uploading: "جارٍ رفع {done} من {total}…",
  empty: "لا توجد صور بعد. أضيفوا أولى الصور!",
  emptyReadOnly: "لا توجد صور بعد.",
  organizersOnly: "المنظّمون فقط يضيفون صورًا إلى هذه الرحلة",
  byDay: "حسب اليوم",
  byPlace: "حسب المكان",
  otherPlaces: "بلا مكان",
  count: { one: "صورة واحدة", two: "صورتان", other: "{count} صور" },
  share: "مشاركة أو حفظ",
  delete: "حذف الصورة",
  deleteTitle: "حذف هذه الصورة؟",
  deleteText: "ستُحذف لدى جميع المشاركين في الرحلة.",
  cancel: "إلغاء",
  previous: "الصورة السابقة",
  next: "الصورة التالية",
  failed: "حدث خطأ ما. حاولوا مرة أخرى",
  byWhom: "التقطها {name}",
  limitDaily: "وصلتم إلى الحد اليومي لرفع الصور ({max}). يمكنكم إضافة المزيد غدًا",
  limitTrip: "في هذه الرحلة {max} صورة بالفعل، وهو الحد الأقصى. احذفوا بعض الصور لإضافة المزيد",
};

export default gallery;
