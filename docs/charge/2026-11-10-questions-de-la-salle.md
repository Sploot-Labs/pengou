# Résultats du test de charge, questions de la salle, 10 novembre 2026

Ce document rend compte du scénario `qna640` : l'étape « Questions de la salle » jouée avec 640 joueurs dans une seule partie, avec la liste de propositions la plus longue autorisée envoyée à toute la salle. Les critères de verdict sont ceux de la campagne du 31 octobre 2026 (`2026-10-31-resultats.md`), sans changement de seuil.

## Scénario

Le quiz contient une seule question de type `qna` (mode direct, anonyme, saisie de 30 secondes, vote de 30 secondes). Les 640 joueurs arrivent à 25 par seconde. À l'ouverture de la saisie, chacun envoie une proposition unique de 200 caractères, au hasard entre 0,5 et 3 secondes après la réception de `qna:step`. L'animateur attend que les propositions soient arrivées, puis enchaîne `host:qnaCloseCollect`, `host:qnaKeepFirst` (la liste est ramenée à 40 propositions, `QNA_MAX_VOTE_ITEMS`), `host:qnaOpenVote`, attend les votes, puis `host:qnaCloseVote` et `host:next` jusqu'au podium. À la réception de la liste, chaque joueur vote pour trois propositions tirées au hasard, au bout de 0,5 à 3 secondes.

La diffusion mesurée est l'envoi unique de la liste (40 propositions de 200 caractères) à 640 joueurs, de l'instant de `host:qnaOpenVote` à la dernière réception de `qna:step` en étape `vote`. La latence de réponse couvre les envois de propositions et les votes.

Un point du brief ne tient pas tel quel : `QNA_MAX_TOTAL` vaut 500, donc sur 640 propositions envoyées, 140 sont refusées avec le motif « le nombre maximal de propositions est atteint ». C'est le comportement voulu de la salle. Le générateur compte ces refus à part (`propositionsRefuseesPlafond`) au lieu de les ranger dans `erreurs.reponseRefusee`, et le critère `toutesReponses` attend, par partie, le minimum entre les joueurs rejoints et 500 propositions acceptées, plus un vote par joueur rejoint, soit 1140 acquittements à 640 joueurs (et non 1280). Tout autre refus reste une erreur. La clé d'historique de ce scénario est `1x640@25:qna`, pour ne pas être comparée au palier à 640 joueurs sans cette étape.

## Configuration

Pile locale de `docker-compose.charge.yml`, projet `pengou-charge-qna`, commit 6541a41 avec les modifications du générateur non commitées. Poste : portable AMD Ryzen 9 4900HS (16 threads), 31,4 Go de RAM, Docker avec 16 CPU et 15,3 Go. Le générateur tourne sur le même poste.

Les limites des conteneurs diffèrent des campagnes précédentes : 4 CPU et 4096 Mo de mémoire et de mémoire plus swap (`PENGOU_CHARGE_MEM=4096m`, au lieu de 15360 m), parce que le poste n'avait qu'environ 8,5 Go libres et abritait d'autres conteneurs. Le RSS de l'application est resté sous 320 Mo, la limite n'a pas joué. Chaque passage repart d'une base neuve, attend `/health` puis 30 secondes.

## Résultats

Les deux passages sont `reussi`, avec les sept critères tenus, zéro déconnexion, zéro erreur, 640 joueurs rejoints sur 640, 500 propositions acceptées, 640 votes acceptés et une base cohérente (nombre de joueurs, ligne `qna_result` avec 500 propositions reçues et 640 votants).

Premier passage : réponse p95 5,9 ms, diffusion de la liste 189 ms, join p95 48 ms, lag serveur p99 max 77,3 ms (p95 des secondes 75,4 ms, aucune seconde au-dessus du seuil), RSS max 318,8 Mo, CPU app max 53 %, CPU base max 25 %, lag du générateur 22,3 ms.

Second passage : réponse p95 5,7 ms, diffusion de la liste 170 ms, join p95 58 ms, lag serveur p99 max 68,3 ms (p95 des secondes 67,5 ms, aucune seconde au-dessus du seuil), RSS max 297,6 Mo, CPU app max 64 %, CPU base max 26 %, lag du générateur 21,9 ms.

Les seuils sont respectés avec de la marge : lag serveur p99 sous 200 ms (maximum mesuré 77,3 ms), réponse p95 sous 300 ms (5,9 ms), diffusion p95 sous 1000 ms (189 ms). Le lag du générateur est resté sous 25 ms pour un seuil de validité de 100 ms, les mesures sont valides. Aucun plafond n'a été abaissé : `QNA_MAX_VOTE_ITEMS` reste à 40 et `QNA_MAX_TEXT_LENGTH` à 200.

Les JSON bruts sont dans `docs/charge/brut/2026-11-10-qna640-1.json` et `2026-11-10-qna640-2.json`, et les deux lignes de la campagne dans `docs/charge/historique.jsonl`.

## Limites de la mesure

Les biais de la campagne du 31 octobre restent valables : pas de réseau ni de TLS, générateur sur le même poste, conteneurs plus généreux qu'en production. Le scénario joue une seule partie : la saisie simultanée à 640 joueurs et un envoi unique de la liste, pas plusieurs salles en parallèle. Les textes sont uniques et de 200 caractères exactement, sans caractères multioctets. Le parcours dans un navigateur (grand écran, reconnexion, rapport, export) n'est pas couvert par ce test.
