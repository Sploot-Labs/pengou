/** Nombre de propositions par page sur le grand écran : cinq textes de 200 caractères tiennent à
 * 1080p sans défilement, ce que huit ne permettaient pas (personne ne fait défiler un projecteur). */
export const QNA_PAGE_SIZE = 5

/** Durée d'affichage d'une page pendant le vote, avant de passer à la suivante. */
export const QNA_PAGE_ROTATION_MS = 8000

/** Nombre de pages pour `total` lignes (0 si la liste est vide). */
export function pageCount(total: number, pageSize: number = QNA_PAGE_SIZE): number {
  return total > 0 ? Math.ceil(total / pageSize) : 0
}

/** Page (à partir de 0) qui contient la ligne `cursor`. */
export function pageForCursor(cursor: number, pageSize: number = QNA_PAGE_SIZE): number {
  return cursor > 0 ? Math.floor(cursor / pageSize) : 0
}

/** Ramène une page dans l'intervalle valide d'une liste de `total` lignes (jamais de page vide). */
export function clampPage(page: number, total: number, pageSize: number = QNA_PAGE_SIZE): number {
  const pages = pageCount(total, pageSize)
  if (pages === 0) return 0
  return Math.min(Math.max(0, page), pages - 1)
}
