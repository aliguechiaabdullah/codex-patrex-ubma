# UBMA · Patrex (R13 v2.0)

**Université Badji Mokhtar – Annaba · Gestion du Patrimoine, des Affectations Semestrielles, de l'Occupation et de la Maintenance des Salles**

Migration complète de Patrex vers le cahier des charges **CDC Hackathon R13 v2.0** (`CDC_Hackathon_R13_Patrimoine_et_occupation_des_salles_V2.0.pdf`, pages 1–17).

---

## Avis d'Intégrité & Périmètre des Données

1. **Contrat API Externe Provisoire (M6 / AP-01..AP-04)** : Le fichier OpenAPI partagé officiel des organisateurs (R2 / R6 / R13) n'étant pas présent dans le dépôt ou l'environnement local, tous les endpoints `/api/v1/*` et `/api/v1/openapi.json` sont explicitement marqués **`PROVISIONAL`** jusqu'à réception du contrat officiel.
2. **Référentiel UBMA vs Jeu de Développement** :
   - Les noms officiels de l'université et des 8 facultés (+ départements de la Faculté de Technologie) proviennent des pages publiques UBMA (`https://www.univ-annaba.dz/nos-facultes/` et `https://factec.univ-annaba.dz`), stockés hors ligne dans [ubma-reference.json](file:///C:/Users/AUVIGHA%20TECH/Desktop/codex-patrex-ubma/prisma/ubma-reference.json).
   - Les bâtiments, locaux, numéros R7, réservations, calendriers et comptes de test générés par [seed.ts](file:///C:/Users/AUVIGHA%20TECH/Desktop/codex-patrex-ubma/prisma/seed.ts) sont des fixtures synthétiques de développement clairement séparées du référentiel officiel.

---

## Évolutions Majeures R13 v2.0 (vs Règles Antérieures)

Consultez [r13-v2-gap-analysis.md](file:///C:/Users/AUVIGHA%20TECH/Desktop/codex-patrex-ubma/docs/r13-v2-gap-analysis.md) pour la matrice d'audit complète. En synthèse :

- **Gouvernance à 2 Niveaux (`RG-01`)** : Les facultés possèdent leurs locaux (`ownerScope = FACULTY`) et le Rectorat possède directement les salles centrales (`ownerScope = RECTORATE`, `facultyId = null`).
- **Affectations Semestrielles & Partage (`RG-02`, `M2 / W1`)** : L'affectation à un département est temporaire par semestre (`DRAFT` → `PUBLISHED`), copiable du semestre précédent, avec créneaux hebdomadaires partagés sur amphithéâtres (`SharedAllocationSlot`) et analyse d'impact avant publication par **N2**.
- **Routage Dynamique & Anti Auto-Validation (`RG-03`, `RG-09`)** :
  - `RECTORATE (N3)` valide les salles centrales ; `DEPT_HEAD (N1)` valide les salles/créneaux affectés ; `FACULTY_ROOM_MANAGER (A3)` valide les salles non affectées du pool facultaire.
  - Les étudiants (`STUDENT A1`) consultent le planning public anonyme (`/calendar`, `/public-calendar`) et signalent les pannes sans droit de réservation.
  - Aucun acteur (même N1/N2/N3) ne peut approuver ou arbitrer sa propre demande.
- **Découpage A3** : Rôles distincts `FACULTY_ROOM_MANAGER`, `MAINTENANCE_MANAGER` et `MAINTENANCE_AGENT` (remplaçant le rôle unique hérité `ATS_STAFF`).
- **Moteur Unifié (`RG-04..RG-10`)** : Horaires bâtiments Dim–Jeu `07:30–18:30` (Ven/Sam fermés, `Africa/Algiers`), jours fériés/vacances + dérogations N2 auditées, horaires Ramadan, compatibilité type salle/usage, capacité examen EMD `floor(0.5 × normale)`, priorité dynamique en session d'examens (`EXAM > REGULAR_CLASS`) + arbitrage inter-départements N2, et délai `24h–90j` pour demandes manuelles (exception clé API `R2/R6`).
- **Réservé vs Réel (`RG-11`, `CA-04`)** : Import présence R2 + auto-déclaration post-séance (`USED` / `NOT_USED` / `UNKNOWN`).
- **Maintenance SLA & Escalades (`RG-12..14`, `M5`)** : Tickets liés au mobilier R7 (`InventoryItem` + mouvements atomiques `RG-15`), flag bloquant/non-bloquant + webhook `AP-04`, alerte panne récurrente à la **3e panne en 30 jours**, SLA `24h/72h/7j`, et escalades N1/N2 via horloge démo.
- **Exports & Tableaux de Bord** : Documents `D-01..D-05` PDF/CSV et vues `TB-01..TB-04` (incluant réconciliation des 8 facultés + salles centrales).

---

## Démarrage Rapide & Commandes

```bash
npm install
npm run dev:local     # Démarre PostgreSQL embarqué (:5432), MailCatcher (:1025/:8025), migrations + Next.js (:3000)
npm run db:seed       # Injecte le jeu R13 v2.0 (8 facultés UBMA, 54 salles, 300 articles R7, 150 résa, 10 tickets, 11 comptes)
npm run typecheck     # Vérification TypeScript
npm run lint          # Linter ESLint
npm test              # Suite complète Vitest (patrex.integration, analytics, r13-v2)
npm run client:r2r6   # Démonstration CLI API provisoire R2/R6
```

## Comptes de Démonstration (`Patrex2026!`)

| Profil | Rôle Prisma | E-mail |
|---|---|---|
| Rectorat / VR (N3) | `RECTORATE` | `rectorate@patrex.local` |
| Doyen / SG FAC-TEC (N2) | `FACULTY` | `faculty@patrex.local` |
| Gestionnaire Salles (A3) | `FACULTY_ROOM_MANAGER` | `room.mgr@patrex.local` |
| Resp. Maintenance (A3) | `MAINTENANCE_MANAGER` | `maint.mgr@patrex.local` |
| Agent Maintenance (A3) | `MAINTENANCE_AGENT` | `maint.agent@patrex.local` |
| Chef Dépt INFO (N1) | `DEPT_HEAD` | `dept.info@patrex.local` |
| Chef Dépt MECA (N1) | `DEPT_HEAD` | `dept.meca@patrex.local` |
| Directeur Labo LRI (N4) | `LAB_DIRECTOR` | `lab.dir@patrex.local` |
| Enseignant INFO (A2) | `TEACHER` | `teacher@patrex.local` |
| Enseignante MECA (A2) | `TEACHER` | `teacher2@patrex.local` |
| Étudiant Public (A1) | `STUDENT` | `student@patrex.local` |

---

## Console Développeur Protégée (`/dev-console`)

La console `/dev-console` est réservée exclusivement à l'administration technique par des comptes ayant le rôle séparé `DEVELOPER`. Elle n'est **jamais** liée dans la navigation universitaire, ne figure pas dans les comptes de démonstration, et renvoie `404 Not Found` aux utilisateurs non autorisés ou lorsque la console est désactivée.

### Provisionnement sécurisé du premier compte développeur

Aucun mot de passe développeur n'est enregistré dans le dépôt ou dans `prisma/seed.ts`. Créez le premier compte uniquement via la commande CLI :

```bash
npm run dev:create-developer -- --email dev.admin@patrex.local --password "MotDePasseLongEtComplexe!" --name "Patrex Maintainer"
```

Ou via les variables d'environnement `DEV_ADMIN_EMAIL` et `DEV_ADMIN_PASSWORD` (hachage `bcryptjs` à 12 tours, minimum 12 caractères).

### Variables d'environnement & désactivation en production

- `DEV_CONSOLE_ENABLED="false"` : **désactivée par défaut en production** (`NODE_ENV=production`). Passez à `"true"` uniquement sur fenêtre d'intervention contrôlée puis repassez à `"false"` (ou supprimez la variable) et redémarrez le service pour la couper.
- `DEV_CONSOLE_ALLOWED_IPS` : liste CSV d'IPs autorisées (ex. `127.0.0.1,10.20.0.15`).
- `DEV_CONSOLE_ALLOWED_EMAILS` : liste CSV d'emails `DEVELOPER` autorisés.
- `DEV_CONSOLE_SESSION_TTL_MINUTES` : durée de session courte (défaut `20` min, cookie `HttpOnly` + `SameSite=Strict`, jeton CSRF requis sur toute écriture).
- `DEV_CONSOLE_TOTP_SECRET` : secret Base32 optionnel pour activer la validation TOTP (RFC-6238, 6 chiffres).
- `DEV_CONSOLE_SQL_ENABLED="false"` : garde la console SQL **lecture seule** désactivée par défaut ; utilisable uniquement hors production avec `"true"` (`SET LOCAL TRANSACTION READ ONLY`, timeout `3000ms`, plafond `100` lignes).

### Limites MFA & Sauvegarde documentées

- **Écart MFA** : la pile d'authentification de base ne stocke pas de facteurs WebAuthn/TOTP par utilisateur en base. Si `DEV_CONSOLE_TOTP_SECRET` n'est pas configuré, la connexion développeur repose sur mot de passe haché + listes blanches IP/email + limitation de débit + TTL court ; cet écart est explicitement affiché dans `/dev-console` et `/dev-console/login`.
- **Sauvegarde manuelle avant opération destructive** : l'export intégré génère un instantané JSON logique vérifié (SHA-256, secrets exclus). Pour une sauvegarde PostgreSQL physique complète avant migration ou reset hors production, exécutez `pg_dump "$DATABASE_URL" --format=custom --no-owner --file="patrex-backup.dump"`.
