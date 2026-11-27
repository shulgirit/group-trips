import type { PartialMessages } from "../index";

const layout: PartialMessages["layout"] = {
  open: "Abrir",
  reset: "Reiniciar",
  resetTitle: "¿Reiniciar el progreso de todos?",
  resetText: "Se borrarán todas las marcas y respuestas de esta parte. No se puede deshacer.",
  cancel: "Cancelar",
  failed: "Algo salió mal. Inténtalo de nuevo",
  checklist: {
    progress: "{done} de {total}",
    mine: "Mi lista",
    family: "Lista familiar",
    trip: "Lista de todos",
  },
  progress: {
    percent: "{percent}% completado",
    sections: "{done} de {total} tramos",
    tapToMark: "Toca un tramo para marcarlo como hecho",
    organizersMark: "Los organizadores marcan el progreso",
    badges: "Insignias",
  },
  quiz: {
    score: "{points} puntos",
    correct: "¡Correcto!",
    wrong: "Casi. La respuesta: {answer}",
    question: "Pregunta {index} de {total}",
    done: "¡Terminaste la trivia!",
  },
  bingo: {
    title: "Bingo",
    lines: "{count} líneas",
    bingo: "¡Bingo!",
    addPhoto: "Añadir una foto",
    withPhoto: "Marcar con foto",
    without: "Marcar sin foto",
    untick: "Desmarcar",
    photoFailed: "La foto no se subió. Inténtalo de nuevo",
  },
  leaderboard: {
    empty: "Aún no hay puntos. Juega para aparecer aquí",
    points: "{points} pts",
    you: "Tú",
  },
  countdown: {
    done: "¡Ya estamos en camino!",
  },
};

export default layout;
