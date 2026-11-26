# Audit produit — Révise

**Date : 25 novembre 2026**  
**Objectif :** faire évoluer le prototype actuel vers un produit de révision réellement utile, fiable et différencié.

## Incrément frontend — version 1.2.0

- **Dashboard étudiant** : matière et cours étudiés, progression hebdomadaire, tâches du jour, cours récents et prochaines révisions.
- **Bibliothèque de cours** : ajout, édition, recherche et filtre par matière ; descriptions et dates d’apprentissage ; PDF stockés côté navigateur dans IndexedDB, sans transfert serveur.
- **Planning quotidien** : tâches avec heures de début et fin, avancement modifiable, sélecteur de jour et navigation hebdomadaire.
- **Professeur de démonstration** : fil de conversation, suggestions et réponses déterministes côté navigateur. Les réponses signalent leurs limites ; aucune API d’IA n’est appelée.
- **Profil étudiant** : nom, filière, niveau, établissement et objectif modifiables localement.
- **Navigation simplifiée** : les cinq espaces demandés sont prioritaires ; matières, examens et flashcards restent accessibles dans les outils secondaires afin de préserver le travail déjà réalisé.
- **Limites** : la lecture du contenu des PDF, l’IA réelle, le backend, l’authentification et la synchronisation multi-appareils ne sont pas inclus dans ce prototype frontend.

## Incrément livré — version 1.1.0

- **Répétition espacée FSRS-7** : évaluations « Encore / Difficile / Bien / Facile », prochaines échéances calculées, aperçu avant réponse, historique de rappel et taux de rappel récent. Le moteur et ses notices de licence sont embarqués localement pour rester compatibles avec le mode hors ligne.
- **Plan par examen** : date, matière, chapitres et disponibilité quotidienne ; création de séances d’apprentissage et rappels J+1/J+3/J+7 ; réorganisation manuelle qui conserve les séances déjà terminées.
- **Migration v1 → v2** : les tâches, matières, paquets et cartes déjà stockés restent disponibles. Les anciens statuts « maîtrisée » ne sont pas convertis en succès de rappel, car l’ancien format ne conservait aucune preuve de mémorisation.
- **Limites actuelles** : Révise reste mono-appareil et local. Le plan d’examen est une heuristique simple et se réorganise sur demande, pas automatiquement. L’import de cours, la génération sourcée, les examens blancs, les comptes et la synchronisation serveur restent à construire.

## Diagnostic sans détour

Révise est aujourd’hui une **bonne base d’interface et de gestion locale**. La version actuelle propose un tableau de bord, des tâches, un planning hebdomadaire, des matières, des paquets de flashcards, un minuteur, une recherche et des sauvegardes JSON. Les données restent dans le navigateur, avec IndexedDB et une copie locale, et le shell est installable/hors ligne.

Mais la promesse d’apprentissage reste incomplète :

- Une flashcard passe entre « à revoir » et « maîtrisée » sans date d’échéance, historique de rappel ni algorithme qui décide quand la revoir.
- Le planning est une liste manuelle. Il ne demande pas les dates d’examen, la charge des chapitres ou le temps disponible, et ne réorganise pas une semaine ratée.
- L’étudiant doit écrire lui-même ses tâches et ses cartes. Il ne peut pas partir de ses cours, PDF, diapositives, photos ou notes.
- Il n’y a pas de vraie séance de quiz, de simulation d’examen, d’explication guidée ni d’analyse des notions fragiles.
- Il n’y a ni compte, ni synchronisation entre appareils, ni bibliothèque partageable. Le serveur fourni sert les fichiers web ; il ne fournit pas d’API ou de stockage cloud.
- Les statistiques mesurent surtout des compteurs. Elles ne démontrent pas que l’étudiant retient mieux ou qu’il est prêt pour une épreuve.

**Conclusion :** l’application sait aider à *s’organiser*, mais pas encore à *apprendre de façon mesurable*. Pour l’instant, ce n’est pas un SaaS multi-utilisateur ; c’est un prototype mono-utilisateur local.

## Ce que les produits de référence enseignent

| Produit | Parcours observé dans les sources officielles | Leçon pour Révise |
|---|---|---|
| [Anki](https://faqs.ankiweb.net/what-spaced-repetition-algorithm.html) | Répétition espacée avec FSRS, réglage d’un taux de rétention souhaité et prise en compte de l’historique des réponses. La synchronisation AnkiWeb permet de retrouver ses cartes sur plusieurs appareils. | La révision doit être planifiée par la mémoire et l’historique réel, pas seulement par une case « maîtrisée ». La synchronisation et les sauvegardes doivent protéger le travail accumulé. |
| [Quizlet](https://quizlet.com/features/ai-study-tools) | Création de flashcards, guides d’étude et tests depuis les notes ; parcours Learn adaptatif avec différents formats de questions et retour ciblé. | Réduire le temps entre « j’ai un cours » et « je m’entraîne ». Une réponse doit produire un retour utile, pas seulement un score. |
| [RemNote](https://www.remnote.com/learn) | Notes, PDF et cartes dans le même espace ; cartes produites à partir des documents et file de révision espacée. Son aide décrit également des files filtrées par cartes dues. | Relier chaque carte à la source du cours et rendre la révision quotidienne facile à démarrer. |
| [StudySmarter](https://www.studysmarter.co.uk/) | Le produit présente la création de cartes, résumés et plan autour d’une date d’examen, puis un plan qui peut se recalculer si une session est manquée. | Le planning doit être vivant et orienté examen, plutôt qu’un calendrier que l’étudiant doit constamment réparer lui-même. |

Ces sources décrivent les capacités mises en avant par les éditeurs ; elles ne prouvent pas à elles seules leur efficacité pédagogique pour chaque élève. **Mon inférence produit** : Révise a plus de chances de se distinguer en reliant quatre étapes sans rupture — cours de l’étudiant, plan réaliste, pratique active, preuve de mémorisation — qu’en ajoutant beaucoup de fonctions isolées. Cette hypothèse doit être validée avec des étudiants.

## La promesse à viser

> **« Ajoute ton cours et la date de ton examen. Révise sait quoi te faire travailler aujourd’hui, pourquoi cette notion revient, et où tu as encore des lacunes. »**

Le différenciateur ne devrait pas être « nous aussi, nous avons de l’IA ». Il devrait être :

1. **Un plan qui s’adapte à la vraie vie** : il répartit les chapitres, respecte le temps disponible et rééquilibre la charge lorsqu’une séance est manquée.
2. **Une IA vérifiable** : chaque résumé, question ou carte renvoie au passage du document qui l’a produit ; l’étudiant peut corriger le contenu avant de l’apprendre.
3. **Un indicateur de préparation honnête** : il distingue contenu couvert, rappels réussis, sujets fragiles et données encore trop faibles pour estimer la préparation.
4. **Un mode étudiant d’abord** : rapide sur téléphone, léger en données, utilisable hors ligne pour les séances déjà synchronisées, accessible et disponible en français avant l’expansion internationale.

## Priorités produit

### P0 — Le cœur qui justifie une utilisation quotidienne

1. **Construire une vraie file de révision espacée.** Ajouter `dueAt`, `lastReviewedAt`, un historique de réponses et des évaluations simples — par exemple « oublié », « difficile », « bien », « facile ». Utiliser un ordonnanceur reconnu comme FSRS plutôt qu’un intervalle inventé. Montrer combien de cartes sont dues et laisser régler la charge quotidienne. Ne jamais afficher une maîtrise durable à partir d’un seul clic.
2. **Créer un parcours d’examen.** À l’inscription, demander niveau d’étude, matières, dates d’examen, chapitres à couvrir et disponibilités par semaine. Générer un plan initial que l’étudiant peut modifier ; recalculer les tâches futures quand il manque une séance ou change ses disponibilités.
3. **Remplacer l’accueil par « Quoi réviser maintenant ? »** Une action principale lance une séance de 10–20 minutes : cartes dues, questions courtes et rappel des erreurs récentes. Pas besoin de choisir entre quatre écrans avant de commencer.
4. **Ajouter comptes et synchronisation serveur.** Authentification, base de données, sauvegardes, export et restauration, gestion des conflits multi-appareils et suppression du compte. Garder le mode hors ligne comme cache/synchronisation différée ; IndexedDB seul ne constitue pas une sauvegarde SaaS.
5. **Mesurer une progression digne de confiance.** Séparer tâches terminées, temps actif, taux de rappel et couverture de programme. Étiqueter une estimation de « préparation » comme incertaine tant que l’étudiant n’a pas assez pratiqué.

### P1 — Enlever le travail de préparation et améliorer la compréhension

6. **Importer les cours.** Accepter PDF, diapositives, texte collé et photos de notes ; extraire les chapitres et proposer des objectifs d’apprentissage.
7. **Générer des supports modifiables, avec sources.** Proposer résumé, cartes, questions à trous et QCM à partir des documents de l’étudiant. Afficher page/section source, marquer le résultat comme brouillon et demander une validation avant de l’ajouter à la file de révision.
8. **Ajouter un mode « explique-moi » qui enseigne.** Commencer par un indice ou une question socratique, puis expliquer la notion en s’appuyant sur le cours associé. Montrer la source et signaler lorsque le document ne permet pas de répondre.
9. **Ajouter des examens blancs.** Durée et types de questions personnalisables ; correction expliquée ; bilan par chapitre ; bouton « transformer mes erreurs en prochaine séance ».
10. **Donner une analyse utile, pas une collection de badges.** Montrer les notions oubliées plusieurs fois, les réponses trop lentes, les chapitres peu couverts et les dates de révision recommandées. Les séries et récompenses peuvent soutenir l’habitude, mais ne doivent pas punir les jours de repos.

### P2 — Créer un avantage de réseau

11. Partage contrôlé de paquets et sessions en petits groupes.
12. Bibliothèque de contenus avec source, niveau, matière, programme et signalement ; distinguer clairement le contenu d’étudiant du contenu vérifié.
13. Espace enseignant : importer un programme, partager des ressources, assigner un quiz et observer les difficultés d’une classe avec des données minimales.
14. Applications mobiles natives, rappels configurables et intégration calendrier, une fois le moteur et la synchronisation fiables.

## Parcours vedette : « Sprint Examen »

1. L’étudiant choisit une matière et une date d’épreuve.
2. Il ajoute un plan de cours ou ses notes ; Révise détecte les chapitres et montre les passages sources.
3. Il valide/corrige les cartes et questions proposées.
4. Révise répartit apprentissage, rappels espacés et examens blancs dans les créneaux disponibles.
5. Chaque jour, l’étudiant lance sa séance. Les réponses ajustent les prochaines révisions.
6. Si une séance est manquée, le plan se rééquilibre sans créer une montagne de tâches.
7. Avant l’épreuve, Révise montre les chapitres solides, fragiles et non étudiés, avec les preuves qui soutiennent cette lecture.

## Comment valider avant d’investir lourdement

- Observer 12–15 élèves/étudiants de niveaux différents en train de préparer une vraie épreuve. Leur demander de montrer leurs notes, leur plan actuel et le moment où ils abandonnent.
- Tester seulement le parcours vedette sur un seul segment initial — par exemple préparation d’examens scolaires ou universitaires — avant d’élargir à tous les âges et programmes.
- Mesurer : délai jusqu’à la première séance utile, création puis correction de supports, révisions faites à la date prévue, retour après 7 jours, et rappel différé à 7/30 jours.
- Comparer le rappel différé à un test de départ ou à un groupe témoin simple. Ne pas promettre « meilleures notes » sur la base d’un sondage interne.
- Vérifier la qualité des questions générées sur un corpus de cours variés : fidélité aux sources, erreurs factuelles, questions ambiguës et biais de langue/niveau.

## Ce qu’il ne faut pas faire tout de suite

- Construire un réseau social public avant que l’outil aide réellement un étudiant seul.
- Ajouter un chatbot général qui répond sans s’appuyer sur le cours.
- Afficher un score de réussite opaque ou promettre des notes garanties.
- Copier toutes les fonctions des concurrents : elles multiplient la surface à maintenir sans démontrer ce que les étudiants de Révise préfèrent.
- Enfermer les cartes ou les sauvegardes derrière un abonnement. L’IA coûteuse peut être limitée par crédits ; l’accès aux données et leur export doivent rester clairs.

## Sources officielles consultées

- Anki, [algorithmes de répétition espacée](https://faqs.ankiweb.net/what-spaced-repetition-algorithm.html) et [synchronisation AnkiWeb](https://docs.ankiweb.net/syncing.html).
- Quizlet, [outils d’étude IA](https://quizlet.com/features/ai-study-tools), [Learn adaptatif](https://quizlet.com/gb/features/learn) et [tests pratiques](https://help.quizlet.com/hc/en-ca/articles/25946589648013-Studying-with-Practice-Tests).
- RemNote, [espace d’apprentissage et répétition espacée](https://www.remnote.com/learn), [pratique des cartes dues](https://help.remnote.com/en/articles/6904503-practicing-specific-flashcards) et [annotation PDF](https://www.remnote.com/blog/how-to-annotate-a-pdf).
- StudySmarter, [création du plan autour d’un examen et synchronisation](https://www.studysmarter.co.uk/) et [ensembles de cours, partage et dates d’examen](https://www.studysmarter.co.uk/features/study-sets/).
