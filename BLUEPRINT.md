# BLUEPRINT_V4.md — Adaptive Training Planner PWA

> **STRIKTE REGELS VOOR ALLE AGENTS (LEES EERST):**
> 1. Dit document is de enige bron van waarheid voor v4. **Verzin geen eigen features** buiten deze scope en **herschrijf of verwijder geen vereisten**.
> 2. De build-agent mag dit bestand tijdens het bouwen **niet** bewerken.
> 3. **Alleen na expliciete goedkeuring van de gebruiker ("Fase X goedgekeurd")** mag de build-agent de afgeronde checklist-items onderaan van `[ ]` naar `[x]` zetten en de fase committen. Verwijder nooit afgevinkte items.
> 4. Als iets in de code botst met deze blueprint, meld het eerst aan de gebruiker i.p.v. stilzwijgend een aanname te maken.

---

## 1. Productvisie & Kernprincipe

Een snelle, rustige, offline-first PWA voor elke sporter (kracht, hardlopen, hybride/Hyrox, vechtsport/clubsport of een combinatie), gebouwd rond **vrijheid zonder keuzestress**:
- **Log-gedreven i.p.v. starre kalender:** Geen verplichte vaste weekdagen waarop je handmatig blokjes moet slepen. De app kijkt naar je **weekbudget**, **beschikbare dagen**, **recente logs (laatste 48u)** en **herstelprofiel**, en doet telkens één duidelijke aanbeveling voor *nu*.
- **Progressie in het systeem:** De app rekent op de achtergrond mee (wanneer je klaar bent om te verhogen, hoe je pace zich ontwikkelt, waar je in je trainingsblok zit) i.p.v. je alleen losse tabellen te tonen.
- **Nul persoonlijke hardcoding:** Alles is generiek. Specifieke schema's (zoals een 8-weken Muay Thai S&C-plan, Push/Pull/Legs, Upper/Lower, Running of Hybrid) zijn puur voorbeelden in het uniforme JSON-formaat.

### Technische randvoorwaarden (huidige gestripte basis)
- **100% vanilla HTML, CSS, JS** — nul frameworks, nul build-step, nul externe CDNs. Volledig statisch te hosten op GitHub Pages (alle paden relatief `./`).
- **Huidige bestanden:** `index.html`, `styles.css`, `i18n.js`, `storage.js`, `app.js`, `sw.js`, `manifest.webmanifest`, `icons/`.
- **Design System:** Behoud de bestaande *"Precision Editorial"* tokens uit `styles.css` (`#08080A` canvas, `#121215` kaarten, `#1C1C21` inputs, `#E12D39` crimson accent, dark/light/auto, frosted glass header/bottom-bar, subtiele micro-animaties, `prefers-reduced-motion`).
- **Tweetalig (EN / NL):** Alle UI-teksten via `i18n.js`. Natuurlijke sporttermen blijven Engels (Sets, Reps, RPE, RIR, PR, Warm-up, Cooldown, Pace, Streak).
- **Storage & Toekomstige Auth:** Bouw voort op `StorageService` (`training_planner_v4_data`) en `AuthService` in `storage.js` zodat later een cloud-backend (bv. Supabase) kan worden aangesloten zonder UI-herschrijving.
- **Service Worker:** Werk bij elke nieuwe module `APP_SHELL_ASSETS` en bump `CACHE_VERSION` in `sw.js`.

---

## 2. Uniform Programma-formaat (`training-planner-program-v4`)

Elk trainingsprogramma — ingebouwd preset, handmatig gemaakt of geïmporteerd via AI — gebruikt exact één strikt gevalideerd JSON-formaat:

```json
{
  "format": "training-planner-program",
  "version": 4,
  "name": "Naam van programma (max 60 tekens)",
  "description": "Korte omschrijving (optioneel)",
  "durationWeeks": 8,
  "rules": {
    "minFullRestDaysPerWeek": 1,
    "avoidConsecutivePairs": [
      ["full-body", "full-body"],
      ["lower", "lower"],
      ["lower", "intervals-hard"],
      ["full-body", "intervals-hard"]
    ],
    "avoidConsecutiveSameSession": true,
    "notes": ["Optionele vuistregels zichtbaar in Programma-info"]
  },
  "phases": [
    {
      "id": "phase-1",
      "name": "Opbouw (Weken 1–2)",
      "weeks": [1, 2],
      "strengthOverrides": { "setsDelta": -1, "targetRir": "3" },
      "note": "Start gecontroleerd met 2 sets en 3 reps over."
    }
  ],
  "sessions": [
    {
      "id": "strength-a",
      "title": "Kracht A",
      "subtitle": "Onderlichaam & horizontale push/pull",
      "type": "strength",
      "durationText": "± 60 min",
      "weeklyTarget": 1,
      "priority": 1,
      "loadTags": ["full-body", "lower"],
      "preferredDays": [1],
      "warmup": [
        { "name": "Rustig fietsen of crosstrainer", "durationSec": 240 }
      ],
      "main": [
        {
          "exercise": "Bulgarian split squat (dumbbells)",
          "sets": 3,
          "repMin": 6,
          "repMax": 10,
          "perSide": true,
          "restSec": 90,
          "tempo": "normaal",
          "tip": "Vervangt de squat met stang.",
          "alternatives": ["Goblet squat"]
        },
        {
          "exercise": "Leg extension isometric hold",
          "sets": 4,
          "durationSec": 30,
          "restSec": 60,
          "tip": "Halverwege vasthouden, zwaar maar pijnvrij."
        }
      ],
      "cooldown": []
    }
  ],
  "microRoutines": [
    {
      "id": "hip-mobility",
      "title": "Heupen & flexibiliteit",
      "durationText": "10 min",
      "weeklyTarget": 3,
      "items": [
        { "name": "90/90-wissels", "sets": 2, "reps": 6, "perSide": true },
        { "name": "Couch stretch", "sets": 2, "durationSec": 45, "perSide": true }
      ]
    }
  ],
  "weeklyOverrides": {
    "3": {
      "intervals": { "protocol": "4×2 min stevig, 1 min rust (bokszak)" }
    }
  },
  "benchmarks": [
    { "id": "bench-test", "name": "Bench press (2 over)", "unit": "kg × reps" },
    { "id": "bike-10m", "name": "Fiets 10 min rustig", "unit": "km" }
  ]
}
```

### Ondersteunde sessietypes (`session.type`)
1. `strength`: Warm-up, main oefeningen (reps, rep-range, `durationSec`, `perSide`, `tempo`, `tip`, `alternatives`), cooldown.
2. `cardio`: Duur, afstand (optioneel), auto-pace (indien afstand + type van toepassing), optionele Avg HR, RPE (1–10), notitie.
3. `intervals`: Week-specifiek of vast intervalprotocol (bv. `8×20s hard / 100s rustig`), keuze ondergrond/apparaat, duur, RPE (1–10), notitie.
4. `microRoutines` (apart blok): Zwevende korte routines (bv. heupmobiliteit 3–4×/week) die na elke training of op rustdagen afgevinkt kunnen worden zonder de hoofdsessies te blokkeren.

### Ingebouwde AI-Omzetprompt (in het Import-scherm)
In de UI staat een prominente knop **"Kopieer AI-prompt"** voor niet-technische gebruikers. Deze prompt laat elke externe AI (ChatGPT, Gemini, Claude) een willekeurig schema (PDF, notitie of losse tekst) omzetten naar geldig v4-JSON, **maar met een verplichte 2-staps werkwijze**:
- **Stap 1 (Eerst vragen, nul aannames):** De AI analyseert de input en stelt eerst **maximaal 5 korte, makkelijk te beantwoorden mensenvragen** over alles wat ontbreekt of onduidelijk is:
  1. Welke dagen zijn vaste club-/sportdagen of geblokkeerde dagen?
  2. Hoe wil je zware sessies spreiden (bv. geen twee krachtdagen op rij, of benen gescheiden van zwaar lopen/intervals)?
  3. Als een week te druk wordt, welke sessies hebben dan voorrang en wat mag als eerste vervallen?
  4. Zitten er opbouwweken / deloads of losse korte routines (zoals mobiliteit) in?
  5. Eventuele ontbrekende sets/reps of alternatieven bij blessures/materiaal.
- **Stap 2 (JSON-output):** Pas nadat de gebruiker heeft geantwoord, genereert de AI één geldig `training-planner-program` v4 JSON-blok (zonder overbodige uitleg eromheen) klaar om in de app te plakken.

---

## 3. Gebruikersprofiel, Dagtypes & Relatieve Herstelregels

### 3 Dagtypes in Profiel (instelbaar in Onboarding & Settings)
1. **Vrije trainingsdagen:** Dagen waarop de app jouw eigen sessies uit de week-pool mag aanbevelen.
2. **Vaste club-/sportdagen** (bv. Ma & Wo: Muay Thai, Voetbal, Boksen):
   - De app **gaat er standaard vanuit dat je gaat** — nul verplichting om de app te openen of af te vinken.
   - De herstelmotor telt deze dag automatisch mee als zware belasting (`club-sport`) en telt hem *niet* als vrije trainingsdag.
   - *Optioneel (nul druk):* Op een clubdag toont het Today-scherm een rustige kaart met 1-tik opties: **"Check-in (RPE & notitie)"** (zodat hoge RPE 9–10 de herstelmotor kan bijsturen) én **"Niet geweest"** (geeft de dag meteen vrij als extra trainingsdag).
3. **Geblokkeerde dagen:** Dagen waarop trainen niet mogelijk is. Tellen niet mee in beschikbare dagen.

### Instelbaar Herstelprofiel (relatief per gebruiker/niveau)
1. `balanced` (standaard): Respecteert `avoidConsecutivePairs` uit het programma; vermijdt opeenvolgende `full-body` sessies en `lower` + `intervals-hard` achter elkaar.
2. `high-volume-split` (gevorderd, bv. 5–6× PPL/Upper-Lower): Opeenvolgende krachtdagen toegestaan zolang dezelfde spiergroep-tag (`push`, `pull`, `lower`) niet 2 dagen op rij valt.
3. `recovery-first` (beginner / druk schema): Probeert na elke zware sessie eerst een rustdag, mobiliteit of `aerobic-easy` te plaatsen.

---

## 4. De Adaptieve "Next Up"-Motor & Weekpacing (`Today`-tab)

Geen vaste dag-strip meer, maar een slim overzicht op het **Today**-scherm:

### A. Weekbudget & Proactieve Urgentie-balk
Berekent live voor de huidige ISO-week (Ma–Zo):
- `openSessions`: totaal aantal nog niet voltooide hoofdsessies deze week.
- `freeDaysLeft`: resterende vrije trainingsdagen van vandaag t/m zondag (exclusief geblokkeerde dagen, vaste clubdagen, en al verstreken dagen).
- `slack = freeDaysLeft - openSessions`.

**3 duidelijke pacing-statussen:**
1. **Op schema (`slack >= 1` en geen spreidingsklem):** Rustige weergave — bv. *"2 van 4 sessies gedaan · nog 3 vrije dagen over (1 dag speling)"*. Alle openstaande sessies zijn **gelijkwaardig**; de motor stuurt puur op optimale spreiding.
2. **Krap — vandaag slim om te trainen (`slack === 0`, of er staan nog ≥2 zware sessies open die anders op opeenvolgende dagen moeten):** Proactieve subtiele melding — bv. *"Nog 3 sessies op 3 vrije dagen — vandaag trainen houdt je spreiding gezond."*
3. **Te weinig dagen (`slack < 0`):** **Pas nu** schakelt `session.priority` in. De app meldt nuchter welke laagste-prioriteit sessie deze week best vervalt zodat de gebruiker zich niet forceert.

### B. Aanbevelingslogica (deterministisch & transparant)
1. Check de logs van de laatste 48 uur (inclusief vaste clubdagen en eventuele hoge RPE-check-ins).
2. Filter alle openstaande hoofdsessies deze week en scoor elke optie op:
   - Conflict met herstelprofiel / `avoidConsecutivePairs` / gisteren gedane sessie (strafpunten; bij zware clubdag met RPE ≥ 9 krijgt `aerobic-easy` voorkeur boven `intervals-hard`).
   - Spreiding over de week (voorkeur om zware en lichte sessies af te wisselen).
   - Zachte voorkeursdag (`preferredDays`, lichte bonus als vandaag matcht — nooit dwingend).
   - `priority` (weegt **alleen** zwaar mee als `slack < 0`).
   - Rustdag-check: als `minFullRestDaysPerWeek` nog niet gehaald is of er al te veel zware dagen op rij zijn gelogd, adviseert de app expliciet een **Hersteldag**.
3. Toon **1 duidelijke hoofdaanbeveling** met korte 1-regelige reden (*"Aanbevolen · gisteren clubtraining, dus vandaag kracht op frisse benen"*).
4. Direct daaronder:
   - Compacte keuze-rij **"Of kies een andere sessie"** (1 tik om vrij te wisselen zonder gezeik).
   - Compact blokje voor **Micro-routines** (bv. *"Heupen & flexibiliteit · 1/3 deze week"*, altijd in 1 tik te starten).

---

## 5. Active Focus Workout-Logger (Geen notitie-tabel)

Zodra de gebruiker een sessie opent:
- **Krachtsessie (Active Focus Flow):**
  - **Geen timers en geen "Start workout"-knop.**
  - Bovenaan: dunne voortgangsbalk (*"Warm-up"* → *"Oefening 2 van 8"* → *"Cooldown"*) + een knop **"Overzicht"** (bottom-sheet met alle oefeningen om snel te springen of volgorde aan te passen).
  - **Eén oefening centraal in beeld:** naam, doel (`3 × 6–10 · per kant · 90s`), inklapbare `i` voor uitvoeringstip & 1-tik alternatieven.
  - **Slimme Progressie-hint (vóór set 1, geen gedwongen +2,5 kg):**
    - *Eerste keer ooit:* Calibratie-hint (*"Eerste keer — kies een gewicht waarmee je 2–3 reps overhoudt."*).
    - *Klaar voor verhoging* (vorige keer alle sets bovenaan rep-range gehaald + `Goed` of `Makkelijk` gescoord): Subtiele banner bovenaan de kaart: *"Vorige keer 3×10 op 60 kg (goed gevoel) — je kunt vandaag verhogen."* Het gewicht blijft op het laatst gebruikte gewicht staan; de gebruiker kiest zelf de logische schijf/dumbbell.
  - **1-tik Set-logging:** Grote, duimvriendelijke set-rijen (`Set 1 · 60 kg × 10`). Tik op het vinkje = direct afgevinkt met subtiele `checkPop`. Tik op gewicht of reps = direct aanpassen (inclusief simpele `- / +`). Optie om set toe te voegen of notitie toe te voegen.
  - **Korte inspanningscheck na laatste set:** Zodra de laatste set van de oefening is afgevinkt, verschijnt één compacte rij met 3 knoppen: **Zwaar (0 over)** · **Goed (1–2 over)** · **Makkelijk (3+ over)**. Stuurt direct de volgende progressie-hint.
  - **Subtiele "Up Next"-balk:** Onderaan het scherm (bij warm-up, hoofdtraining én cooldown) staat altijd één rustige, dunne regel met de volgende oefening (bv. `Volgende: Bench press vlak`), zodat de gebruiker tijdens de rust al spullen kan klaarzetten zonder dat het scherm druk wordt.
- **Cardio & Intervals:**
  - Keuzepills voor apparaat/ondergrond (Run, Fiets, Crosstrainer, Bokszak, Overig).
  - Compact 2×2-blok: **Duur (min)**, **Afstand (km, optioneel)**, **Pace (automatisch berekend waar zinvol, `—` bij bokszak/zonder afstand)** en **Avg HR (expliciet optioneel)**.
  - **RPE-selector (1–10)** + notitieveld + duidelijke **Afronden**-knop.
- **Afronden (Reward zonder kermis):**
  - Rustige Completion-sheet met geanimeerd vinkje, sessiesamenvatting, **echte winst** (nieuw hoogste gewicht, snellere pace, of welke oefening volgende keer omhoog kan), en huidige weekvoortgang (*"3/4 deze week · Week 3 van 8"*).

---

## 6. Programma-beheer (`Program`-tab) & Onboarding

- **Onboarding (eerste keer openen, ook opnieuw te starten):**
  1. **Taal & Naam** (live EN/NL switch, naam opgeslagen in `AuthService` lokaal profiel).
  2. **Trainingsweek & Herstelprofiel:** Geblokkeerde dagen kiezen, optionele vaste club-/sportdagen (naam + dagen), en herstelprofiel (`Gebalanceerd`, `Hoog volume`, `Herstelgericht`).
  3. **Programma kiezen of importeren:**
     - Kies uit ingebouwde generieke presets (Full Body 3×, Upper/Lower 4×, PPL 6×, Running 3×, Hybrid 4×, en het 8-weken Muay Thai S&C voorbeeldplan in `data/examples/`).
     - Of direct **"Importeer eigen schema"** (via de 2-staps AI-omzetprompt + JSON-plakveld met heldere foutmeldingen).
- **Program-tab:**
  - Actief programma, huidige blokweek (indien `durationWeeks` > 0, met mogelijkheid week te verzetten), overzicht van hoofdsessies + micro-routines (aanpasbaar), profiel/dag-instellingen snel bereikbaar, wisselen tussen opgeslagen programma's, en de import/export + AI-prompt flow.

---

## 7. Progress & Motivatie (`Progress`-tab)

Geen fragiele dagelijkse streak, wel echte progressie:
- **Hero-blok:** **Week-streak** (opeenvolgende weken waarin je weekdoel is gehaald), voortgang huidige week (`X / Y`), en (indien van toepassing) voortgang in je blok (`Week 3 / 8`).
- **Week-overzicht (laatste 8 weken):** Compacte visuele weergave per week (gehaald / deels / bezig) i.p.v. dag-voor-dag strafbolletjes.
- **Kracht-trends:** Lijst van gelogde kernbewegingen met laatste gewicht, PR-badge, status (*"Klaar om te verhogen"*), mini-sparkline en klikbare detailgrafiek (geanimeerde SVG + est. 1RM).
- **Cardio & Intervals-trends:** 30-dagen samenvatting (sessies, km, tijd, gem. pace) + vergelijking met vorige sessies.
- **Benchmarks / Testmomenten (optioneel per programma):** Tabel met bv. *Start (Week 1)* vs. *Eind (Week 8)* waar de gebruiker testresultaten invult en het directe verschil ziet.

---

## 8. Buiten Scope (NIET ZELF BOUWEN)
- Geen workout-timer, geen elapsed-clock, geen rusttimer, geen "Start workout"-knop.
- Geen gedwongen automatische +2,5 kg gewichtsverhoging.
- Geen verplichte login/wachtwoord of nep-authenticatie.
- Geen gamification-kermis (XP, levels, confetti, social feeds).
- Geen dagelijkse streak die breekt op een rust- of clubdag.
- Geen externe frameworks, npm-bundlers of CDNs.

---

## 9. `TEST & REVIEW`-Lijst (Specifiek te beoordelen door gebruiker na bouwen)
De volgende onderdelen zijn bewust opgenomen in v4 maar moeten door de gebruiker tijdens het testen op mobiel expliciet beoordeeld worden (*houden / aanpassen / schrappen*):
1. **[REVIEW-1] `Up Next`-balk:** Is een vaste dunne balk onderaan bij elke oefening (warm-up, main, cooldown) rustig genoeg, of liever pas tonen vanaf set 2?
2. **[REVIEW-2] 3-knops inspanningscheck na laatste set (`Zwaar / Goed / Makkelijk`):** Voelt dit snel genoeg (0,5s) of geeft het frictie?
3. **[REVIEW-3] Progressie-hint banner bovenaan oefening:** Is de formulering duidelijk en motiverend zonder opdringerig te zijn?
4. **[REVIEW-4] Weekpacing-balk & 3 urgentiestatussen:** Geeft de tekst genoeg proactieve urgentie zonder schuldgevoel?
5. **[REVIEW-5] Clubdagen "standaard aanwezig"-model:** Werkt 1-tik check-in / "Niet geweest" intuïtief in de praktijk?

---

## 10. Fase-indeling & Voortgangschecklist
*(Alleen afvinken `[x]` ná expliciete gebruikersverificatie van die fase!)*

### Fase 1 — Datamodel, Programma-validator, AI-omzetprompt & Onboarding
- [x] v4 JSON-schema validator + import/export + 2-staps interactieve AI-omzetprompt in `storage.js` / `program-schema.js`
- [x] Catalogus met generieke presets + volledig 8-weken Muay Thai S&C voorbeeldplan in `data/examples/`
- [x] 3-stappen Onboarding Wizard (Taal/Naam, Vrije/Club/Geblokkeerde dagen + Herstelprofiel, Preset kiezen of AI-JSON importeren)
- [x] Basis `Program`-tab (actief programma bekijken, programma wisselen/importeren, dag- en herstelprofiel aanpassen)

### Fase 2 — Adaptieve "Next Up"-Motor & `Today`-Scherm
- [x] Pacing-berekening (`openSessions`, `freeDaysLeft`, `slack`, 3 urgentiestatussen + fallback-prioriteit enkel bij `slack < 0`)
- [x] Relatieve herstel- en conflictmotor (48u log-lookback, `recoveryProfile`, `avoidConsecutivePairs`, clubdag-belasting)
- [x] `Today`-scherm met Pacing-balk, 1 hoofdaanbeveling met uitleg, "Of kies iets anders", clubdag-kaart (check-in / niet geweest) en zwevende Micro-routines

### Fase 3 — Active Focus Workout-Logger
- [ ] Kracht Active Focus Flow (1 oefening in beeld, voortgangsbalk, Overzicht-sheet, 1-tik sets, `Up Next`-balk)
- [ ] Calibratie-hint (1e keer) + Progressie-hint (vóór set 1, geen gedwongen +2,5 kg) + 3-knops RIR-check na laatste set
- [ ] Cardio & Intervals logger (optionele Avg HR, auto-pace waar relevant, RPE 1–10, week-protocol) + Micro-routine checklist
- [ ] Rustige Completion-sheet met echte winst-samenvatting

### Fase 4 — `Progress`-Scherm, Benchmarks & Afwerking
- [ ] Hero-blok met Week-streak, huidige week en blok-voortgang + 8-weken weekoverzicht
- [ ] Kracht-trends (PR, klaar-om-te-verhogen badge, sparkline, geanimeerde detailgrafiek) & Cardio-vergelijking
- [ ] Optionele Benchmarks-module (bv. Week 1 vs. Week 8 testresultaten)
- [ ] Review van alle 5 `TEST & REVIEW`-punten + laatste mobiele UI/animatie-polish
