# Provenance des sons enregistrés

Tous les fichiers de ce dossier sont placés dans le domaine public par leurs auteurs, sous licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Aucune attribution n'est exigée ; on cite tout de même chaque auteur. La licence a été vérifiée sur la page de chaque son le 5 décembre 2026.

| Fichier         | Rôle dans Pengou           | Son d'origine                                                                    | Auteur                      |
| --------------- | -------------------------- | -------------------------------------------------------------------------------- | --------------------------- |
| `lobby.mp3`     | Ambiance du lobby (boucle) | [Winter Wind](https://opengameart.org/node/114089), version courte               | wipics (OpenGameArt)        |
| `incorrect.mp3` | Mauvaise réponse           | [Splash](https://freesound.org/s/398032/)                                        | swordofkings128 (Freesound) |
| `tap.mp3`       | Validation d'une réponse   | `drop_002` du pack [Interface Sounds](https://kenney.nl/assets/interface-sounds) | Kenney                      |
| `join.mp3`      | Arrivée d'un joueur        | [Penguin Squeak](https://freesound.org/s/705839/)                                | Breviceps (Freesound)       |

## Retouches

`lobby.mp3` ne garde que les 22,8 premières secondes de l'original, qui finit par un fondu de sortie. Ses 2 dernières secondes sont fondues, à puissance constante, dans son début, pour boucler sans raccord audible : il dure 20,8 s. Il reste en stéréo.

Les trois sons courts sont passés en mono. Le silence de début et de fin a été retiré, avec un fondu de sortie de 15 ms.

Chaque fichier est normalisé à -1 dBFS en crête et encodé en MP3 à 96 kb/s. Le volume de lecture se règle dans `../samples.ts` (champ `gain`), pas dans les fichiers.
