import type he from "../he/gallery";

const gallery: typeof he = {
  title: "Fotos",
  add: "Añadir fotos",
  uploading: "Subiendo {done} de {total}…",
  empty: "Aún no hay fotos. ¡Añadid las primeras!",
  emptyReadOnly: "Aún no hay fotos.",
  organizersOnly: "Solo los organizadores añaden fotos a este viaje",
  byDay: "Por día",
  byPlace: "Por lugar",
  otherPlaces: "Sin lugar",
  count: { one: "1 foto", two: "2 fotos", other: "{count} fotos" },
  share: "Compartir o guardar",
  delete: "Borrar foto",
  deleteTitle: "¿Borrar esta foto?",
  deleteText: "Se borra para todos en el viaje.",
  cancel: "Cancelar",
  previous: "Foto anterior",
  next: "Foto siguiente",
  failed: "Algo salió mal. Inténtalo de nuevo",
  byWhom: "Hecha por {name}",
  limitDaily: "Llegaste al límite de fotos de hoy ({max}). Podrás añadir más mañana",
  limitTrip: "Este viaje ya tiene {max} fotos, el máximo. Borra algunas para añadir más",
};

export default gallery;
