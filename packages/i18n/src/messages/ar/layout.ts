import type { PartialMessages } from "../index";

const layout: PartialMessages["layout"] = {
  open: "فتح",
  reset: "إعادة ضبط",
  resetTitle: "إعادة ضبط تقدّم الجميع؟",
  resetText: "ستُحذف كل العلامات والإجابات في هذا الجزء. لا يمكن التراجع.",
  cancel: "إلغاء",
  failed: "حدث خطأ ما. حاولوا مرة أخرى",
  checklist: {
    progress: "{done} من {total}",
    mine: "قائمتي",
    family: "قائمة العائلة",
    trip: "قائمة الجميع",
  },
  progress: {
    percent: "اكتمل {percent}%",
    sections: "{done} من {total} مقاطع",
    tapToMark: "اضغطوا على مقطع لتعليمه كمكتمل",
    organizersMark: "المنظّمون يسجّلون التقدّم",
    badges: "الشارات",
  },
  quiz: {
    score: "{points} نقاط",
    correct: "صحيح!",
    wrong: "ليس تمامًا. الإجابة: {answer}",
    question: "السؤال {index} من {total}",
    done: "أنهيتم المسابقة!",
  },
  bingo: {
    title: "بينغو",
    lines: "{count} صفوف",
    bingo: "بينغو!",
    addPhoto: "إضافة صورة",
    withPhoto: "تعليم مع صورة",
    without: "تعليم بدون صورة",
    untick: "إلغاء التعليم",
    photoFailed: "لم تُرفع الصورة. حاولوا مرة أخرى",
  },
  leaderboard: {
    empty: "لا نقاط بعد. العبوا لتظهروا هنا",
    points: "{points} نقطة",
    you: "أنتم",
  },
  countdown: {
    done: "انطلقنا!",
  },
};

export default layout;
