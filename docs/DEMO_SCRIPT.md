# Scénario de Démonstration CDC R13 v2.0 (12 Minutes)

Ce guide suit les étapes des pages 16–17 de `CDC_Hackathon_R13_Patrimoine_et_occupation_des_salles_V2.0.pdf` sur l'environnement local UBMA Patrex.

## 0. Préparation (`0:00 – 0:30`)
1. Lancer `npm run dev:local` (PostgreSQL `:5432`, MailCatcher `:1025` / Web UI `http://localhost:8025`, App `http://localhost:3000`).
2. Vérifier le jeu R13 v2.0 via `npm run db:seed` (54 salles sur 8 facultés + central, 300 articles R7, 150 réservations, 10 tickets dont 1 SLA dépassé et 2 pannes récentes sur `INFO-TD-02`, 11 comptes distincts).

## 1. Gouvernance M1 + M2 Affectations & Partage d'Amphi (`0:30 – 3:00`)
- **Connexion N3 (`rectorate@patrex.local`)** :
  - Ouvrir **Tableau de bord (`TB-04`)** : montrer la réconciliation exacte des **8 facultés UBMA** + **2 salles centrales (`RECT-AUD-01`, `RECT-VIS-01`)**.
  - Ouvrir **Paramètres (`/settings`)** : vérifier les règles globales configurables par N3 (Dim–Jeu `07:30–18:30`, Ven/Sam fermés, délai `24h–90j`, SLA `24h/72h/7j`, ordre de priorité examens, webhook `AP-04`).
- **Connexion A3 Salles (`room.mgr@patrex.local`) → N2 (`faculty@patrex.local`)** :
  - Ouvrir `/inventory` : rechercher un bien `R7-INV-2026-0001`, exécuter un transfert atomique entre deux salles avec motif (`RG-15`/`RG-16`) et télécharger l'export **`D-03 CSV/PDF`**.
  - Ouvrir `/allocations` (`W1`) : copier `2026-S1` vers `2026-S2`, inspecter les créneaux hebdomadaires partagés sur `AMPHI-1` (INFO Dim/Mar, MECA Lun/Mer), cliquer **Prévisualiser les conflits**, puis se connecter en **N2 (`faculty@patrex.local`)** pour **Valider & Publier** et exporter **`D-05 PDF/CSV`**.

## 2. Moteur de Règles M3 + W4 Série R2 (`3:00 – 6:00`)
- **Connexion Enseignant (`teacher@patrex.local`) → `/reservations/new`** :
  - Démontrer les blocages explicites avec ID de règle :
    - Vendredi ou après `18h30` → **`RG-05`**.
    - Effectif `25` en mode `EXAM / EMD` sur `INFO-TD-01` (capacité EMD `20`) → **`RG-07`**.
    - Jour férié `HOL-FIXED-DEMO` → **`RG-04`**, puis accorder une dérogation N2 dans `/settings` (compte `faculty@patrex.local`) et valider la soutenance.
    - En période d'examens (`EXAM-S1-2026`), déposer une demande `EXAM` sur un créneau `MECA` confirmé → arbitrage routé exclusivement vers **N2 Faculté (`N2_CROSS_DEPT`, `RG-08`)**.
- **Client externe R2 (`npm run client:r2r6` / `/integrations`)** :
  - Exécuter `AP-01` (`/api/v1/rooms`), `AP-02` (`/api/v1/rooms/availability`), `AP-03` série hebdomadaire (`POST /api/v1/reservations/series`) sautant les jours fériés sans rollback, et rejouer la même `Idempotency-Key` (0 doublon).

## 3. Vue Publique A1, Temps Réel & Usage Réel vs Réservé (`6:00 – 8:00`)
- **Vue Étudiant A1 (`student@patrex.local`) & `/public-calendar`** :
  - Confirmer qu'aucun bouton de réservation n'apparaît (`RG-09`) et que la grille publique n'affiche aucune donnée personnelle.
- **Calendrier Temps Réel SSE (`/calendar`) & RG-11** :
  - Ouvrir deux fenêtres (Demandeur + `dept.info@patrex.local`), confirmer une demande et observer la synchronisation SSE instantanée.
  - Utiliser l'auto-déclaration post-séance (`Utilisée` / `Non utilisée`) et consulter l'écart **Réservé vs Réel** dans `/reports` + export **`D-04 PDF/CSV`**.

## 4. Maintenance M5 : Panne Récurrente, Intervention Bloquante & Horloge Démo (`8:00 – 10:30`)
- **Signalement A1 (`student@patrex.local`) → `/maintenance/report`** :
  - Déclarer une 3e panne sur `INFO-TD-02` (qui cumule déjà 2 pannes sur 30j) → badge immédiat **`Panne récurrente (3e/30j)`** et notification envoyée au Resp. Maintenance et au N2 (`MA-05`, `RG-13`).
- **Qualification & Planification (`maint.mgr@patrex.local` → `TB-02`)** :
  - Vérifier le ticket SLA dépassé (`TCK-2026-OVERDUE`) affiché en haut de la file.
  - Planifier une intervention **bloquante** (`isBlocking = true`) : alerte sur les réservations chevauchées avec `3` alternatives compatibles et envoi webhook `AP-04`.
  - Avancer l'**Horloge Démo** (`+25h`, puis `+25h`) : observer les escalades Niveau 1 (`MAINTENANCE_MANAGER`) et Niveau 2 (`MAINTENANCE_MANAGER` + `FACULTY N2`) dans `/notifications` et MailCatcher (`http://localhost:8025`).

## 5. Synthèse Décisionnelle & Exports M8/M9 (`10:30 – 12:00`)
- Parcourir `D-01` Fiche salle PDF et `D-02` Planning hebdo PDF depuis `/rooms/[id]`, `D-03` Inventaire, `D-04` Mensuel réservé vs réel, `D-05` Affectations semestrielles, et valider la version **Arabe RTL (`AR`)** + mobile `360px`.
