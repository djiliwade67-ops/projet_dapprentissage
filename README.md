# Révise

Application web de révision en français, installable comme PWA et utilisable hors ligne après son premier chargement.

## Démarrer

Prérequis : Node.js 24 ou plus récent. Depuis ce dossier :

```sh
npm install
npm start
```

Ouvre ensuite [http://127.0.0.1:4173](http://127.0.0.1:4173). Pour le mode développement avec redémarrage automatique : `npm run dev`.

Il faut passer par le serveur local, et non ouvrir `index.html` directement : les modules JavaScript et le service worker ont besoin d’une origine HTTP.

## Fonctions

- Tableau de bord calculé à partir des tâches et sessions réellement enregistrées.
- Bibliothèque de cours : ajout, modification, recherche, matière, description, date d’apprentissage et pièces PDF conservées localement dans IndexedDB.
- Tâches créables, modifiables, planifiables, cochables et supprimables.
- Planning quotidien avec heures de début/fin, état d’avancement, sélection de date et vue hebdomadaire.
- Professeur Gemini 3.5 Flash-Lite avec historique de conversation, contexte des cours, examens, matières, tâches et flashcards ; un PDF de cours peut être sélectionné et transmis avec la question.
- Profil étudiant modifiable : filière, niveau, établissement et objectif académique.
- Matières et paquets de cartes avec création, modification et suppression.
- Flashcards avec répétition espacée FSRS-7, quatre évaluations de rappel, historique et prévision de la prochaine révision.
- Examens avec chapitres, compte à rebours, séances d’apprentissage et rappels espacés ; réorganisation sans effacer les séances terminées.
- Minuteur Pomodoro avec pause/reprise ; une session achevée met à jour le temps de révision.
- Recherche globale, échéances, profil, thème clair/sombre activable depuis la barre supérieure et objectifs personnalisables.
- Tableau « Mon activité » avec bilans sur 7 ou 30 jours, temps de concentration, rappels, tâches terminées, progression vers l’objectif hebdomadaire et résumé par matière.
- Export et import des données au format JSON.
- Mise en page mobile et cache hors ligne après installation du service worker.

Le moteur `ts-fsrs` est fourni localement dans `vendor/` pour le chargement hors ligne ; ses notices MIT et BSD sont incluses dans le même dossier.

Les données sont enregistrées localement dans IndexedDB, avec une copie de secours dans le stockage local du navigateur. Les PDF sont conservés dans une base IndexedDB locale séparée. La migration depuis les anciennes sauvegardes conserve tes matières, tâches et cartes. Les données de départ sont des exemples modifiables.

## Activer le professeur Gemini

1. Crée une clé Gemini dans [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Copie `.env.example` vers `.env`, puis remplace la valeur de `GEMINI_API_KEY` par ta clé.
3. Redémarre le serveur avec `npm start`.

La clé reste dans le serveur Node et n’est jamais envoyée au navigateur. Elle ne doit pas être ajoutée à GitHub. Le professeur utilise le modèle `gemini-3.5-flash-lite`, qui dispose d’un niveau gratuit avec des quotas limités ; Google peut utiliser les prompts et réponses de l’offre gratuite pour améliorer ses produits. L’interface demande un accord avant le premier envoi. Une question, l’historique récent et le contexte pédagogique sélectionné sont transmis à Google. Les informations du profil étudiant ne sont pas envoyées. En choisissant un cours dans le menu, son PDF local est joint à la question ; la limite est de 5 Mo. « Tout mon espace » envoie les cours, examens, planning et flashcards sans joindre de PDF.

Le serveur limite le professeur à 12 requêtes par minute et refuse les PDF de plus de 5 Mo. Cette version n’a pas encore de comptes étudiants : ne l’expose pas comme service public multi-utilisateur avant d’ajouter une authentification et des limites d’usage par compte.

## Déploiement et évolution

Le serveur fourni est un serveur statique léger pour le développement et la prévisualisation. Il envoie des en-têtes de sécurité de base. Pour rendre l’application accessible au réseau, définis `HOST=0.0.0.0` et configure un proxy HTTPS devant le serveur.

Cette livraison reste une application mono-utilisateur locale. Hormis les requêtes explicitement envoyées au professeur Gemini, les données restent dans le navigateur. Pour un SaaS multi-comptes, il reste à ajouter une authentification, une base de données, la synchronisation entre appareils, des sauvegardes opérées côté serveur et des règles de confidentialité.
