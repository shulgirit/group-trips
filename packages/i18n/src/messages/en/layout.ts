import type he from "../he/layout";

const layout: typeof he = {
  open: "Open",
  reset: "Reset",
  resetTitle: "Reset everyone's progress?",
  resetText: "Every tick and answer in this part will be deleted. This can't be undone.",
  cancel: "Cancel",
  failed: "Something went wrong. Try again",
  checklist: {
    progress: "{done} of {total}",
    mine: "My list",
    family: "Family list",
    trip: "Everyone's list",
  },
  progress: {
    percent: "{percent}% complete",
    sections: "{done} of {total} sections",
    tapToMark: "Tap a section to mark it done",
    organizersMark: "Organizers mark the progress",
    badges: "Badges",
  },
  quiz: {
    score: "{points} points",
    correct: "Correct!",
    wrong: "Not quite. The answer: {answer}",
    question: "Question {index} of {total}",
    done: "You finished the quiz!",
  },
  bingo: {
    title: "Bingo",
    lines: "{count} lines",
    bingo: "Bingo!",
    addPhoto: "Add a photo",
    withPhoto: "Tick with a photo",
    without: "Tick without a photo",
    untick: "Untick",
    photoFailed: "The photo didn't upload. Try again",
  },
  leaderboard: {
    empty: "No points yet. Play to show up here",
    points: "{points} pts",
    you: "You",
  },
  countdown: {
    done: "We're on our way!",
  },
};

export default layout;
