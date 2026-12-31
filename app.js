(() => {
  'use strict';

  /* ══════════════════════════════════════════════════════════
     Données du programme
     ══════════════════════════════════════════════════════════ */

  // Clé historique conservée telle quelle pour ne pas perdre les séances déjà enregistrées.
  const STORAGE_KEY = 'fullbody.v1';
  const WEEK_GOAL = 4;
  const REST_CIRCUMFERENCE = 2 * Math.PI * 96;
  const HOLD_CIRCUMFERENCE = 2 * Math.PI * 52;
  const HERO_RING_CIRCUMFERENCE = 2 * Math.PI * 32;

  // Programmes prédéfinis : chaque séance a un identifiant unique tous programmes confondus.
  const PROGRAM_DEFS = [
    {
      id: 'full-body-maison',
      name: 'Push / Pull maison',
      note: '4 séances par semaine, 5 min d’échauffement · repos 60–90 s (2–3 min sur les tractions)',
      sessionIds: ['A', 'B', 'C', 'D'],
      tips: [
        'Échauffement de <strong>5 min</strong> avant chaque séance.',
        'Repos de <strong>60 à 90 s</strong>, et de 2 à 3 min sur les tractions.',
        'Garde <strong>1 à 2 reps en réserve</strong> à chaque série.',
        'Tractions : quand 6 × 1 est facile, passe à 6 × 2 puis 5 × 3. Teste ton maximum toutes les 2 semaines au début de Pull A.',
      ],
    },
    {
      id: 'ppl-salle',
      name: 'PPL salle',
      note: '3 jours : Push A · Pull A · Legs A — 6 jours : ajoute Push B · Pull B · Legs B · 5 min d’échauffement',
      sessionIds: ['push-a', 'pull-a', 'legs-a', 'push-b', 'pull-b', 'legs-b'],
      tips: [
        'Échauffement de <strong>5 à 10 min</strong> (cardio léger + séries à vide) avant chaque séance.',
        '<strong>3 jours par semaine</strong> : Push A, Pull A, Legs A. <strong>6 jours</strong> : ajoute Push B, Pull B, Legs B.',
        'Repos de <strong>60 à 90 s</strong> sur l’isolation, 2 à 3 min sur squat, soulevé de terre et développé couché.',
        'Garde <strong>1 à 2 reps en réserve</strong> et augmente les charges progressivement, priorité à la technique.',
      ],
    },
  ];
  const ALL_SESSION_IDS = PROGRAM_DEFS.flatMap((program) => program.sessionIds);
  const EXERCISES = {
    'push-up': {
      id: 'push-up', name: 'Pompes', muscles: 'Pectoraux (portion moyenne) · triceps · deltoïde antérieur', sets: 4, reps: '8-15', rest: 90,
      tip: 'Corps gainé, coudes à 45°.', img: 'assets/pompes.webp', alt: 'Pompes au poids du corps, vue de profil',
    },
    'pompes-inclinees': {
      id: 'pompes-inclinees', name: 'Pompes inclinées', muscles: 'Pectoraux (faisceau inférieur) · triceps · deltoïde antérieur', sets: 3, reps: '10-15', rest: 60,
      tip: 'Mains sur une chaise ou un rebord, corps gainé et aligné. Descends la poitrine vers le rebord, coudes à 45°, puis pousse pour remonter sans creuser les reins.', img: 'assets/pompes-inclinees.webp', alt: 'Pompes inclinées mains surélevées sur une chaise, vue de profil',
    },
    'bench-dips': {
      id: 'bench-dips', name: 'Dips entre chaises', muscles: 'Triceps · bas des pectoraux', sets: 3, reps: '6-12', rest: 90,
      tip: 'Mains sur une chaise derrière toi, pieds sur l’autre ; épaules basses.', img: 'assets/dips.webp', alt: 'Dips entre deux chaises, mains derrière le dos',
    },
    'diamond-push-ups': {
      id: 'diamond-push-ups', name: 'Pompes diamant', muscles: 'Triceps (latéral, médial) · pectoraux', sets: 3, reps: '6-12', rest: 90,
      tip: 'Mains rapprochées sous la poitrine.', img: 'assets/pompes-diamant.webp', alt: 'Pompes diamant, mains rapprochées sous la poitrine',
    },
    'lateral-raise': {
      id: 'lateral-raise', name: 'Élévations latérales', muscles: 'Deltoïde latéral', sets: 3, reps: '12-20 par bras', rest: 60,
      tip: 'Un bras à la fois, monte jusqu’à l’horizontale.', img: 'assets/elevations-laterales.webp', alt: 'Élévations latérales avec un haltère, bras levé à l’horizontale',
    },
    'lying-leg-raise': {
      id: 'lying-leg-raise', name: 'Relevés de jambes', muscles: 'Abdos (accent bas)', sets: 3, reps: '10-15', rest: 60,
      tip: 'Bas du dos plaqué au sol.', img: 'assets/releves-jambes.webp', alt: 'Relevés de jambes allongé au sol',
    },
    'crunch': {
      id: 'crunch', name: 'Crunch au sol', muscles: 'Grands droits (abdos hauts) · obliques', sets: 3, reps: '12-20', rest: 60,
      tip: 'Bas du dos plaqué au sol, décolle les omoplates en soufflant, redescends lentement.', img: 'assets/crunch.webp', alt: 'Crunch au sol, mains derrière la tête, buste relevé',
    },
    'dead-hang': {
      id: 'dead-hang', name: 'Suspension à la barre', muscles: 'Poigne · avant-bras', sets: 2, reps: '20 s', rest: 60,
      tip: 'Bras tendus.', img: 'assets/dead-hang-main.webp', alt: 'Suspension à la barre fixe, bras tendus',
    },
    'scapular-pull-ups': {
      id: 'scapular-pull-ups', name: 'Tractions scapulaires', muscles: 'Bas des trapèzes', sets: 2, reps: '8', rest: 60,
      tip: 'Bras tendus, abaisse les omoplates.', img: 'assets/scapular-pull-ups-start.webp', imgPeak: 'assets/scapular-pull-ups-peak.webp', alt: 'Tractions scapulaires à la barre, omoplates abaissées',
    },
    'pull-up': {
      id: 'pull-up', name: 'Tractions', muscles: 'Grand dorsal · biceps', sets: 6, reps: '1', rest: 150,
      tip: 'Répétitions propres, repos 2 à 3 min.', img: 'assets/tractions-pronation.webp', alt: 'Tractions à la barre fixe, vue de dos',
    },
    'negative-pull-ups': {
      id: 'negative-pull-ups', name: 'Tractions négatives', muscles: 'Dos · biceps', sets: 3, reps: '3', rest: 150,
      tip: 'Monte avec une chaise, descends en 5 s. Repos 2 à 3 min.', img: 'assets/negative-pull-ups-start.webp', imgPeak: 'assets/negative-pull-ups-peak.webp', alt: 'Tractions négatives à la barre fixe',
    },
    'rowing-haltere': {
      id: 'rowing-haltere', name: 'Rowing haltère un bras', muscles: 'Grand dorsal · rhomboïdes · trapèze moyen · biceps', sets: 4, reps: '10-15 par bras', rest: 60,
      tip: 'Une main en appui sur une chaise, dos plat, tire le coude vers la hanche.', img: 'assets/rowing-haltere.webp', alt: 'Rowing haltère un bras, buste penché en appui sur un banc',
    },
    'bicep-curl': {
      id: 'bicep-curl', name: 'Curl haltère', muscles: 'Biceps', sets: 3, reps: '12-20 par bras', rest: 60,
      tip: 'Coudes fixes, descente lente.', img: 'assets/curl.webp', alt: 'Curl biceps avec un haltère, vue de face',
    },
    'hollow-body-hold': {
      id: 'hollow-body-hold', name: 'Hollow hold', muscles: 'Abdos profonds', sets: 3, reps: '20-30 s', rest: 60,
      tip: 'Bas du dos plaqué au sol.', img: 'assets/hollow-body-hold-main.webp', alt: 'Hollow hold allongé sur le dos, jambes et bras tendus',
    },
    'pike-push-ups': {
      id: 'pike-push-ups', name: 'Pike push-ups', muscles: 'Deltoïde antérieur · triceps', sets: 3, reps: '6-10', rest: 90,
      tip: 'Fesses en l’air, tête vers le sol.', img: 'assets/pike-push-ups-start.webp', imgPeak: 'assets/pike-push-ups-peak.webp', alt: 'Pike push-ups, bassin haut et tête vers le sol',
    },
    'archer-push-ups': {
      id: 'archer-push-ups', name: 'Pompes archer', muscles: 'Pectoraux · triceps', sets: 3, reps: '4-8 par côté', rest: 90,
      tip: 'Un bras travaille, l’autre reste tendu.', img: 'assets/archer-push-ups-start.webp', imgPeak: 'assets/archer-push-ups-peak.webp', alt: 'Pompes archer, un bras fléchi et l’autre tendu',
    },
    'single-arm-dumbbell-overhead-tricep-extension': {
      id: 'single-arm-dumbbell-overhead-tricep-extension', name: 'Extension triceps au-dessus de la tête', muscles: 'Triceps (chef long)', sets: 3, reps: '12-20 par bras', rest: 60,
      tip: 'Coude près de la tête.', img: 'assets/triceps.webp', alt: 'Extension triceps unilatérale au-dessus de la tête avec un haltère',
    },
    'russian-twist': {
      id: 'russian-twist', name: 'Rotation russe', muscles: 'Obliques', sets: 3, reps: '12-16 par côté', rest: 60,
      tip: 'Dos droit.', img: 'assets/rotation-russe.webp', alt: 'Rotation russe assis au sol, buste tourné de côté',
    },
    'side-plank': {
      id: 'side-plank', name: 'Gainage latéral', muscles: 'Obliques', sets: 3, reps: '30 s par côté', rest: 60,
      tip: 'Hanches hautes.', img: 'assets/side-plank-main.webp', alt: 'Gainage latéral sur l’avant-bras, hanches hautes',
    },
    'tractions-pronation': {
      id: 'tractions-pronation', name: 'Tractions (pronation)', muscles: 'Grand dorsal · grand rond · biceps', sets: 4, reps: 'max', rest: 90,
      tip: 'Sur l’escalier. Tire les coudes vers les hanches.', img: 'assets/tractions-pronation.webp', alt: 'Tractions en pronation à la barre fixe, de dos',
    },
    'dumbbell-reverse-fly': {
      id: 'dumbbell-reverse-fly', name: 'Oiseau haltère', muscles: 'Deltoïde postérieur · trapèzes', sets: 3, reps: '12-20 par bras', rest: 60,
      tip: 'Un bras à la fois, buste penché.', img: 'assets/oiseau-haltere.webp', alt: 'Oiseau haltère un bras, buste penché',
    },
    'superman': {
      id: 'superman', name: 'Superman', muscles: 'Lombaires · grand fessier · trapèzes inférieurs', sets: 3, reps: '10-15', rest: 45,
      tip: 'Allongé sur le ventre, bras et jambes tendus. Décolle les membres en serrant les fessiers, redescends lentement sans cambrer.', img: 'assets/superman.webp', alt: 'Superman allongé sur le ventre, bras et jambes relevés',
    },
    'hammer-curl': {
      id: 'hammer-curl', name: 'Curl marteau', muscles: 'Brachial · avant-bras', sets: 3, reps: '12-20 par bras', rest: 60,
      tip: 'Pouce vers le haut.', img: 'assets/curl-marteau.webp', alt: 'Curl marteau avec un haltère, prise neutre',
    },
    'hanging-knee-raise': {
      id: 'hanging-knee-raise', name: 'Relevés de genoux suspendu', muscles: 'Abdos', sets: 3, reps: '6-12', rest: 60,
      tip: 'Sans balancer.', img: 'assets/hanging-knee-raise-start.webp', imgPeak: 'assets/hanging-knee-raise-peak.webp', alt: 'Relevés de genoux suspendu à la barre fixe',
    },
    'developpe-epaules-halteres': {
      id: 'developpe-epaules-halteres', name: 'Développé épaules haltères', muscles: 'Deltoïde antérieur · deltoïde latéral · triceps', sets: 3, reps: '10-12', rest: 60,
      tip: 'Debout ou assis, haltères à hauteur d’épaules, paumes vers l’avant. Pousse au-dessus de la tête sans cambrer le bas du dos, puis redescends lentement jusqu’aux oreilles.',
      img: 'assets/developpe-epaules-halteres.webp', alt: 'Développé épaules avec deux haltères, bras tendus au-dessus de la tête',
    },
    'hip-thrust': {
      id: 'hip-thrust', name: 'Hip thrust sur banc', muscles: 'Grand fessier · ischio-jambiers · quadriceps', sets: 3, reps: '12-15', rest: 60,
      tip: 'Haut du dos en appui sur le banc, pieds à plat largeur de hanches, menton légèrement rentré. Monte le bassin jusqu’à l’alignement par un verrouillage des fessiers, marque une pause, redescends.',
      img: 'assets/hip-thrust.webp', alt: 'Hip thrust, haut du dos sur un banc, bassin poussé vers le haut',
    },
    "bench-press": {"id":"bench-press","name":"Développé couché à la barre","muscles":"Pectoraux (portion moyenne) · deltoïde antérieur · triceps","muscleGroups":["pectoraux","epaules","triceps"],"equipment":"barbell","level":"intermediaire","sets":4,"reps":"6-10","rest":150,"tip":"Allongé sur le banc, pieds ancrés au sol, omoplates serrées et poitrine haute. Descends la barre au niveau des tétons, coudes à environ 45°, puis pousse sans rebondir.","img":"assets/bench-press-start.webp","imgPeak":"assets/bench-press-peak.webp","alt":"Développé couché à la barre sur banc plat, vue de profil"},
    "incline-db-press": {"id":"incline-db-press","name":"Développé incliné aux haltères","muscles":"Haut des pectoraux · deltoïde antérieur · triceps","muscleGroups":["pectoraux","epaules","triceps"],"equipment":"dumbbell","level":"intermediaire","sets":3,"reps":"8-12","rest":90,"tip":"Banc incliné à 30°, haltères au-dessus des épaules. Descends jusqu’à ce que les coudes soient au niveau de la poitrine, puis pousse vers le haut en gardant les omoplates serrées.","img":"assets/incline-db-press-start.webp","imgPeak":"assets/incline-db-press-peak.webp","alt":"Développé incliné aux haltères sur banc incliné"},
    "cable-fly": {"id":"cable-fly","name":"Écarté à la poulie","muscles":"Pectoraux (portion moyenne) · deltoïde antérieur","muscleGroups":["pectoraux","epaules"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"12-15","rest":60,"tip":"Poulies réglées à hauteur de poitrine, une jambe devant pour la stabilité. Bras légèrement fléchis, ramène les poignées devant toi en serrant la poitrine, puis ouvre lentement sans dépasser les épaules.","img":"assets/cable-fly-start.webp","imgPeak":"assets/cable-fly-peak.webp","alt":"Écarté à la poulie, poignées ramenées devant la poitrine"},
    "tricep-pushdown": {"id":"tricep-pushdown","name":"Extension triceps à la poulie","muscles":"Triceps (chef latéral et médial)","muscleGroups":["triceps"],"equipment":"cable","level":"debutant","sets":3,"reps":"10-15","rest":60,"tip":"Coudes collés au buste, avant-bras partant de l’horizontale. Pousse la barre ou la corde jusqu’à tendre les bras sans bouger les coudes, puis remonte lentement.","img":"assets/tricep-pushdown-start.webp","imgPeak":"assets/tricep-pushdown-peak.webp","alt":"Extension triceps à la poulie haute, coudes fixes"},
    "incline-bench-press": {"id":"incline-bench-press","name":"Développé incliné à la barre","muscles":"Haut des pectoraux · deltoïde antérieur · triceps","muscleGroups":["pectoraux","epaules","triceps"],"equipment":"barbell","level":"intermediaire","sets":4,"reps":"6-10","rest":120,"tip":"Banc incliné à 30°, mains un peu plus larges que les épaules. Descends la barre au niveau du haut des pectoraux, coudes sous la barre, puis pousse sans décoller les fessiers.","img":"assets/incline-bench-press-start.webp","imgPeak":"assets/incline-bench-press-peak.webp","alt":"Développé incliné à la barre sur banc incliné"},
    "db-bench-press": {"id":"db-bench-press","name":"Développé couché aux haltères","muscles":"Pectoraux (portion moyenne) · deltoïde antérieur · triceps","muscleGroups":["pectoraux","epaules","triceps"],"equipment":"dumbbell","level":"intermediaire","sets":3,"reps":"8-12","rest":90,"tip":"Haltères de chaque côté de la poitrine, paumes vers les pieds. Pousse vers le haut en rapprochant légèrement les haltères sans les entrechoquer, puis redescends en contrôlant.","img":"assets/db-bench-press-start.webp","imgPeak":"assets/db-bench-press-peak.webp","alt":"Développé couché aux haltères sur banc plat"},
    "machine-shoulder-press": {"id":"machine-shoulder-press","name":"Développé épaules à la machine","muscles":"Deltoïde antérieur · deltoïde latéral · triceps","muscleGroups":["epaules","triceps"],"equipment":"machine","level":"debutant","sets":3,"reps":"10-12","rest":90,"tip":"Dossier bien calé, poignées à hauteur d’épaules. Pousse jusqu’à tendre les bras sans verrouiller brutalement les coudes, puis redescends jusqu’à la position de départ.","img":"assets/machine-shoulder-press-start.webp","imgPeak":"assets/machine-shoulder-press-peak.webp","alt":"Développé épaules assis à la machine guidée"},
    "cable-lateral-raise": {"id":"cable-lateral-raise","name":"Élévations latérales à la poulie","muscles":"Deltoïde latéral · deltoïde antérieur · trapèzes","muscleGroups":["epaules"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"12-15","rest":60,"tip":"Poulie réglée au plus bas, poignée tenue côté opposé devant la hanche. Monte le bras à l’horizontale en gardant le coude légèrement fléchi, puis redescends lentement sans laisser la poulie tirer.","img":"assets/cable-lateral-raise-start.webp","imgPeak":"assets/cable-lateral-raise-peak.webp","alt":"Élévation latérale à la poulie basse, bras levé à l’horizontale"},
    "close-grip-bench-press": {"id":"close-grip-bench-press","name":"Développé couché prise serrée","muscles":"Triceps · deltoïde antérieur · pectoraux","muscleGroups":["triceps","epaules","pectoraux"],"equipment":"barbell","level":"intermediaire","sets":3,"reps":"8-12","rest":90,"tip":"Mains à largeur d’épaules sur la barre, coudes près du buste. Descends la barre au niveau du bas des pectoraux, puis pousse en gardant les coudes rentrés.","img":"assets/close-grip-bench-press-start.webp","imgPeak":"assets/close-grip-bench-press-peak.webp","alt":"Développé couché prise serrée à la barre"},
    "lat-pulldown": {"id":"lat-pulldown","name":"Tirage vertical à la poulie","muscles":"Grand dorsal · biceps · rhomboïdes · deltoïde postérieur","muscleGroups":["dos","biceps","epaules"],"equipment":"cable","level":"debutant","sets":4,"reps":"8-12","rest":90,"tip":"Cuisse calée sous les boudins, prise plus large que les épaules. Tire la barre vers le haut des pectoraux en amenant les coudes vers le bas et l’arrière, puis remonte lentement en tendant les bras.","img":"assets/lat-pulldown-start.webp","imgPeak":"assets/lat-pulldown-peak.webp","alt":"Tirage vertical à la poulie, barre tirée vers la poitrine"},
    "barbell-row": {"id":"barbell-row","name":"Rowing barre buste penché","muscles":"Grand dorsal · rhomboïdes · biceps · deltoïde postérieur","muscleGroups":["dos","biceps","epaules","lombaires"],"equipment":"barbell","level":"intermediaire","sets":4,"reps":"8-10","rest":120,"tip":"Buste penché à 45°, dos plat, genoux légèrement fléchis. Tire la barre vers le nombril en serrant les omoplates, coudes vers l’arrière, puis redescends sans arrondir le dos.","img":"assets/barbell-row-start.webp","imgPeak":"assets/barbell-row-peak.webp","alt":"Rowing barre buste penché, barre tirée vers le nombril"},
    "seated-cable-row": {"id":"seated-cable-row","name":"Tirage horizontal à la poulie","muscles":"Grand dorsal · rhomboïdes · biceps · deltoïde postérieur","muscleGroups":["dos","biceps","epaules"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"10-12","rest":90,"tip":"Assis, pieds calés, dos droit et buste légèrement incliné vers l’avant. Tire la poignée vers le nombril en ramenant les coudes près du corps, puis tends les bras en laissant les omoplates s’ouvrir.","img":"assets/seated-cable-row-start.webp","imgPeak":"assets/seated-cable-row-peak.webp","alt":"Tirage horizontal assis à la poulie, poignée tirée vers le ventre"},
    "face-pull": {"id":"face-pull","name":"Face pull à la poulie","muscles":"Deltoïde postérieur · rhomboïdes · trapèzes","muscleGroups":["epaules","dos"],"equipment":"cable","level":"debutant","sets":3,"reps":"12-15","rest":60,"tip":"Poulie à hauteur du visage, corde en prise neutre. Tire vers le front en écartant les mains et en amenant les coudes haut, puis reviens lentement sans hausser les épaules.","img":"assets/face-pull-start.webp","imgPeak":"assets/face-pull-peak.webp","alt":"Face pull à la poulie haute, corde tirée vers le visage"},
    "ez-bar-curl": {"id":"ez-bar-curl","name":"Curl à la barre EZ","muscles":"Biceps · brachial · avant-bras","muscleGroups":["biceps","avant-bras"],"equipment":"barbell","level":"debutant","sets":3,"reps":"8-12","rest":60,"tip":"Debout, prise serrée sur les barres inclinées de la barre EZ, coudes collés au buste. Monte la barre jusqu’à la poitrine sans balancer le buste, puis redescends en 2 à 3 secondes.","img":"assets/ez-bar-curl-start.webp","imgPeak":"assets/ez-bar-curl-peak.webp","alt":"Curl biceps à la barre EZ, coudes fixes"},
    "close-grip-lat-pulldown": {"id":"close-grip-lat-pulldown","name":"Tirage vertical prise serrée","muscles":"Grand dorsal · biceps · brachial · deltoïde postérieur","muscleGroups":["dos","biceps","epaules"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"8-12","rest":90,"tip":"Prise neutre serrée sur la poignée en V. Tire vers le haut des pectoraux en gardant le buste légèrement incliné en arrière, coudes vers le bas, puis remonte en contrôlant l’étirement.","img":"assets/close-grip-lat-pulldown-start.webp","imgPeak":"assets/close-grip-lat-pulldown-peak.webp","alt":"Tirage vertical prise serrée en prise neutre"},
    "single-arm-db-row": {"id":"single-arm-db-row","name":"Rowing haltère un bras","muscles":"Grand dorsal · rhomboïdes · biceps · deltoïde postérieur","muscleGroups":["dos","biceps","epaules"],"equipment":"dumbbell","level":"intermediaire","sets":3,"reps":"8-12 par bras","rest":90,"tip":"Une main et un genou en appui sur le banc, dos plat. Tire l’haltère vers la hanche en ramenant le coude près du corps, puis redescends lentement sans tourner le buste.","img":"assets/single-arm-db-row-start.webp","imgPeak":"assets/single-arm-db-row-peak.webp","alt":"Rowing haltère un bras en appui sur le banc"},
    "chest-supported-db-row": {"id":"chest-supported-db-row","name":"Rowing haltères sur banc incliné","muscles":"Grand dorsal · rhomboïdes · biceps · deltoïde postérieur","muscleGroups":["dos","biceps","epaules"],"equipment":"dumbbell","level":"intermediaire","sets":3,"reps":"10-12","rest":90,"tip":"Banc incliné à 30 ou 45°, poitrine en appui et haltères pendant bras tendus. Tire les coudes vers l’arrière en serrant les omoplates, puis redescends sans décoller la poitrine.","img":"assets/chest-supported-db-row-start.webp","imgPeak":"assets/chest-supported-db-row-peak.webp","alt":"Rowing haltères sur banc incliné, poitrine en appui"},
    "straight-arm-pulldown": {"id":"straight-arm-pulldown","name":"Pull-over à la poulie, bras tendus","muscles":"Grand dorsal · deltoïde postérieur · triceps","muscleGroups":["dos","epaules","triceps"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"12-15","rest":60,"tip":"Debout, poulie haute, bras quasi tendus et légèrement fléchis. Abaisse la barre jusqu’aux cuisses en contractant les dorsaux, puis remonte lentement sans plier les coudes.","img":"assets/straight-arm-pulldown-start.webp","imgPeak":"assets/straight-arm-pulldown-peak.webp","alt":"Pull-over à la poulie haute, bras tendus jusqu’aux cuisses"},
    "machine-reverse-fly": {"id":"machine-reverse-fly","name":"Oiseau à la machine","muscles":"Deltoïde postérieur · rhomboïdes · trapèzes","muscleGroups":["epaules","dos"],"equipment":"machine","level":"debutant","sets":3,"reps":"12-15","rest":60,"tip":"Poitrine contre le dossier, poignées devant toi. Ouvre les bras vers l’arrière en serrant les omoplates, puis reviens lentement sans laisser les poids retomber.","img":"assets/machine-reverse-fly-start.webp","imgPeak":"assets/machine-reverse-fly-peak.webp","alt":"Oiseau à la machine, bras ouverts vers l’arrière"},
    "incline-db-curl": {"id":"incline-db-curl","name":"Curl incliné aux haltères","muscles":"Biceps · brachial","muscleGroups":["biceps","avant-bras"],"equipment":"dumbbell","level":"intermediaire","sets":3,"reps":"10-12","rest":60,"tip":"Assis sur un banc incliné à 45°, bras pendants le long du dossier. Monte les haltères sans avancer les coudes, puis redescends complètement pour étirer le biceps.","img":"assets/incline-db-curl-start.webp","imgPeak":"assets/incline-db-curl-peak.webp","alt":"Curl incliné aux haltères sur banc incliné"},
    "cable-curl": {"id":"cable-curl","name":"Curl à la poulie","muscles":"Biceps · brachial","muscleGroups":["biceps","avant-bras"],"equipment":"cable","level":"debutant","sets":3,"reps":"10-15","rest":60,"tip":"Poulie au plus bas, barre tenue en supination, coudes collés au buste. Monte la barre jusqu’à la poitrine, puis résiste à la redescente pour garder une tension continue.","img":"assets/cable-curl-start.webp","imgPeak":"assets/cable-curl-peak.webp","alt":"Curl biceps à la poulie basse"},
    "barbell-squat": {"id":"barbell-squat","name":"Squat à la barre","muscles":"Quadriceps · grand fessier · ischio-jambiers · lombaires","muscleGroups":["quadriceps","fessiers","ischio-jambiers","lombaires"],"equipment":"barbell","level":"intermediaire","sets":4,"reps":"6-10","rest":150,"tip":"Barre posée sur le haut des trapèzes, pieds largeur d’épaules, pointes légèrement ouvertes. Descends comme pour t’asseoir en poussant les genoux vers l’extérieur, cuisses au moins parallèles, puis remonte dans les talons.","img":"assets/barbell-squat-start.webp","imgPeak":"assets/barbell-squat-peak.webp","alt":"Squat à la barre sur les épaules, vue de trois quarts"},
    "leg-press": {"id":"leg-press","name":"Presse à cuisses","muscles":"Quadriceps · grand fessier · ischio-jambiers","muscleGroups":["quadriceps","fessiers","ischio-jambiers"],"equipment":"machine","level":"debutant","sets":3,"reps":"10-12","rest":120,"tip":"Pieds largeur d’épaules sur le plateau, dos et bassin plaqués contre le dossier. Descends jusqu’à plier les genoux à 90° sans décoller les fessiers, puis pousse sans verrouiller les genoux.","img":"assets/leg-press-start.webp","imgPeak":"assets/leg-press-peak.webp","alt":"Presse à cuisses, jambes fléchies puis tendues"},
    "romanian-deadlift": {"id":"romanian-deadlift","name":"Soulevé de terre roumain à la barre","muscles":"Ischio-jambiers · grand fessier · lombaires","muscleGroups":["ischio-jambiers","fessiers","lombaires"],"equipment":"barbell","level":"intermediaire","sets":3,"reps":"8-12","rest":90,"tip":"Barre contre les cuisses, genoux légèrement fléchis. Pousse les hanches vers l’arrière en gardant le dos plat et la barre au ras des jambes, descends jusqu’au milieu des tibias, puis remonte en serrant les fessiers.","img":"assets/romanian-deadlift-start.webp","imgPeak":"assets/romanian-deadlift-peak.webp","alt":"Soulevé de terre roumain à la barre, buste penché"},
    "leg-curl": {"id":"leg-curl","name":"Leg curl allongé","muscles":"Ischio-jambiers · mollets","muscleGroups":["ischio-jambiers","mollets"],"equipment":"machine","level":"debutant","sets":3,"reps":"10-15","rest":60,"tip":"Allongé sur le ventre, genoux alignés avec l’axe de la machine et coussin au-dessus des talons. Ramène les talons vers les fessiers sans décoller le bassin, puis redescends lentement.","img":"assets/leg-curl-start.webp","imgPeak":"assets/leg-curl-peak.webp","alt":"Leg curl allongé sur machine, talons ramenés vers les fessiers"},
    "machine-calf-raise": {"id":"machine-calf-raise","name":"Mollets debout à la machine","muscles":"Mollets (gastrocnémiens, soléaire)","muscleGroups":["mollets"],"equipment":"machine","level":"debutant","sets":4,"reps":"12-15","rest":60,"tip":"Épaules sous les coussins, avant-pieds sur la plateforme, talons dans le vide. Monte le plus haut possible sur la pointe des pieds, marque une pause, puis descends lentement pour étirer le mollet.","img":"assets/machine-calf-raise-start.webp","imgPeak":"assets/machine-calf-raise-peak.webp","alt":"Mollets debout à la machine, montée sur la pointe des pieds"},
    "cable-crunch": {"id":"cable-crunch","name":"Crunch à la poulie","muscles":"Grands droits · obliques · transverse","muscleGroups":["abdos"],"equipment":"cable","level":"intermediaire","sets":3,"reps":"12-15","rest":60,"tip":"À genoux devant la poulie haute, corde tenue de chaque côté du front. Enroule le buste vers le bassin en contractant les abdos, coudes vers les cuisses, puis remonte sans tirer avec les bras.","img":"assets/cable-crunch-start.webp","imgPeak":"assets/cable-crunch-peak.webp","alt":"Crunch à la poulie haute, à genoux, buste enroulé"},
    "deadlift": {"id":"deadlift","name":"Soulevé de terre","muscles":"Lombaires · grand fessier · ischio-jambiers · quadriceps","muscleGroups":["lombaires","fessiers","ischio-jambiers","quadriceps","dos"],"equipment":"barbell","level":"intermediaire","sets":4,"reps":"5-8","rest":150,"tip":"Barre au-dessus du milieu des pieds, tibias proches, dos plat et poitrine haute. Pousse le sol avec les jambes en gardant la barre contre les tibias, puis verrouille hanches et épaules en haut sans cambrer.","img":"assets/deadlift-start.webp","imgPeak":"assets/deadlift-peak.webp","alt":"Soulevé de terre à la barre, dos plat"},
    "hack-squat": {"id":"hack-squat","name":"Hack squat","muscles":"Quadriceps · grand fessier · ischio-jambiers","muscleGroups":["quadriceps","fessiers","ischio-jambiers"],"equipment":"machine","level":"intermediaire","sets":3,"reps":"10-12","rest":120,"tip":"Dos et bassin plaqués contre le dossier, pieds au milieu de la plateforme. Descends jusqu’à ce que les cuisses soient parallèles au sol sans décoller les fessiers, puis remonte en poussant dans les talons.","img":"assets/hack-squat-start.webp","imgPeak":"assets/hack-squat-peak.webp","alt":"Hack squat sur machine, cuisses fléchies puis tendues"},
    "leg-extension": {"id":"leg-extension","name":"Leg extension","muscles":"Quadriceps","muscleGroups":["quadriceps"],"equipment":"machine","level":"debutant","sets":3,"reps":"12-15","rest":60,"tip":"Dossier bien calé, genoux alignés avec l’axe de la machine, coussin sur le bas des tibias. Tends les jambes sans décoller le bassin, marque une pause en haut, puis redescends lentement.","img":"assets/leg-extension-start.webp","imgPeak":"assets/leg-extension-peak.webp","alt":"Leg extension sur machine, jambes tendues"},
    "seated-leg-curl": {"id":"seated-leg-curl","name":"Leg curl assis","muscles":"Ischio-jambiers · mollets","muscleGroups":["ischio-jambiers","mollets"],"equipment":"machine","level":"debutant","sets":3,"reps":"10-15","rest":60,"tip":"Assis, dos calé, coussin sur l’arrière des chevilles. Ramène les talons sous le siège en contractant l’arrière des cuisses, sans décoller le dos, puis remonte lentement.","img":"assets/seated-leg-curl-start.webp","imgPeak":"assets/seated-leg-curl-peak.webp","alt":"Leg curl assis sur machine, talons ramenés sous le siège"},
    "seated-calf-raise": {"id":"seated-calf-raise","name":"Mollets assis à la machine","muscles":"Mollets (soléaire, gastrocnémiens)","muscleGroups":["mollets"],"equipment":"machine","level":"debutant","sets":4,"reps":"15-20","rest":60,"tip":"Assis, genoux sous les coussins, avant-pieds sur la plateforme. Monte les talons le plus haut possible, marque une pause en haut, puis descends lentement jusqu’à l’étirement complet.","img":"assets/seated-calf-raise-start.webp","imgPeak":"assets/seated-calf-raise-peak.webp","alt":"Mollets assis à la machine, talons relevés"},
    "machine-high-row": {
      id: 'machine-high-row', name: 'Rowing à la machine', muscles: 'Grand dorsal · rhomboïdes · trapèzes · deltoïde postérieur · biceps', sets: 4, reps: '8-10', rest: 120,
      tip: 'Assis, poitrine contre le dossier et pieds calés. Tire les poignées vers l’arrière en amenant les coudes derrière toi, serre les omoplates, puis reviens lentement sans arrondir le dos.', img: 'assets/machine-high-row.webp', alt: 'Rowing à la machine, poignées tirées vers l’arrière, vue de dos',
    },
    "machine-seated-crunch": {
      id: 'machine-seated-crunch', name: 'Crunch assis à la machine', muscles: 'Grands droits · obliques', sets: 3, reps: '12-15', rest: 60,
      tip: 'Assis, dos contre le dossier, poitrine contre le coussin et pieds calés. Enroule le buste vers le bas en contractant les abdos, marque une pause, puis remonte lentement sans tirer avec les bras.', img: 'assets/machine-seated-crunch.webp', alt: 'Crunch assis à la machine, buste enroulé vers le bas',
    },
    "machine-reverse-hyperextension": {
      id: 'machine-reverse-hyperextension', name: 'Hyperextension inversée à la machine', muscles: 'Grand fessier · ischio-jambiers · lombaires', sets: 4, reps: '10-12', rest: 90,
      tip: 'Installé face contre la machine, jambes calées entre les coussins et hanches dans le vide. Monte les talons en tendant les hanches et le bas du dos, contracte les fessiers, puis redescends lentement sans élan.', img: 'assets/machine-reverse-hyperextension.webp', alt: 'Hyperextension inversée à la machine, jambes relevées',
    },
    "machine-seated-hip-abduction": {
      id: 'machine-seated-hip-abduction', name: 'Abduction à la machine', muscles: 'Moyen fessier · petit fessier · grand fessier · piriforme', sets: 3, reps: '15-20', rest: 60,
      tip: 'Assis dans la machine, jambes à l’intérieur des coussins, dos calé. Écarte les genoux contre les coussins jusqu’à ouvrir les hanches, marque une pause, puis reviens lentement sans laisser les poids retomber.', img: 'assets/machine-seated-hip-abduction.webp', alt: 'Abduction des hanches à la machine, genoux écartés',
    },
  };
  const ex = (id, overrides = {}) => ({ ...EXERCISES[id], ...overrides });

  const PROGRAM = {
    A: {
      title: 'Push A',
      subtitle: 'Lundi · Pecs, triceps, abdos bas',
      estimate: 40,
      exercises: [
        ex('push-up'),
        ex('pompes-inclinees'),
        ex('bench-dips'),
        ex('diamond-push-ups'),
        ex('lateral-raise'),
        ex('lying-leg-raise'),
        ex('crunch'),
      ],
    },
    B: {
      title: 'Pull A',
      subtitle: 'Mardi · Force aux tractions',
      estimate: 50,
      exercises: [
        ex('dead-hang'),
        ex('scapular-pull-ups'),
        ex('pull-up'),
        ex('negative-pull-ups'),
        ex('rowing-haltere'),
        ex('bicep-curl'),
        ex('hollow-body-hold'),
      ],
    },
    C: {
      title: 'Push B',
      subtitle: 'Jeudi · Haut des pecs, épaules, obliques',
      estimate: 40,
      exercises: [
        ex('pompes-inclinees', { sets: 4, tip: 'Descente en 3 s.' }),
        ex('pike-push-ups'),
        ex('archer-push-ups'),
        ex('single-arm-dumbbell-overhead-tricep-extension'),
        ex('lateral-raise', { tip: 'Un bras à la fois.' }),
        ex('russian-twist'),
        ex('side-plank'),
      ],
    },
    D: {
      title: 'Pull B',
      subtitle: 'Vendredi · Volume dos et bras',
      estimate: 35,
      exercises: [
        ex('tractions-pronation'),
        ex('rowing-haltere', { sets: 3, reps: '10-15 par bras', rest: 60 }),
        ex('dumbbell-reverse-fly'),
        ex('superman'),
        ex('hammer-curl'),
        ex('hanging-knee-raise'),
      ],
    },
    "push-a": {
      programId: 'ppl-salle',
      title: 'Push A',
      subtitle: 'Pectoraux · épaules · triceps',
      estimate: 38,
      exercises: [
        ex('bench-press'),
        ex('incline-db-press'),
        ex('developpe-epaules-halteres', { reps: '8-12', rest: 90 }),
        ex('lateral-raise', { reps: '12-15' }),
        ex('cable-fly'),
        ex('tricep-pushdown'),
      ],
    },
    "pull-a": {
      programId: 'ppl-salle',
      title: 'Pull A',
      subtitle: 'Dos · biceps · arrière d’épaules',
      estimate: 42,
      exercises: [
        ex('lat-pulldown'),
        ex('machine-high-row'),
        ex('seated-cable-row'),
        ex('face-pull'),
        ex('ez-bar-curl'),
        ex('hammer-curl', { reps: '10-15 par bras' }),
        ex('hanging-knee-raise', { reps: '8-12' }),
      ],
    },
    "legs-a": {
      programId: 'ppl-salle',
      title: 'Legs A',
      subtitle: 'Quadriceps · fessiers · ischio-jambiers',
      estimate: 41,
      exercises: [
        ex('barbell-squat'),
        ex('leg-press'),
        ex('romanian-deadlift'),
        ex('leg-curl'),
        ex('machine-calf-raise'),
        ex('machine-seated-crunch'),
      ],
    },
    "push-b": {
      programId: 'ppl-salle',
      title: 'Push B',
      subtitle: '2e rotation · volume pecs, épaules, triceps',
      estimate: 37,
      exercises: [
        ex('incline-bench-press'),
        ex('db-bench-press'),
        ex('machine-shoulder-press'),
        ex('cable-lateral-raise'),
        ex('cable-fly', { reps: '10-12' }),
        ex('close-grip-bench-press'),
      ],
    },
    "pull-b": {
      programId: 'ppl-salle',
      title: 'Pull B',
      subtitle: '2e rotation · volume dos, biceps, posture',
      estimate: 36,
      exercises: [
        ex('close-grip-lat-pulldown'),
        ex('single-arm-db-row'),
        ex('chest-supported-db-row'),
        ex('straight-arm-pulldown'),
        ex('machine-reverse-fly'),
        ex('incline-db-curl'),
        ex('cable-curl'),
      ],
    },
    "legs-b": {
      programId: 'ppl-salle',
      title: 'Legs B',
      subtitle: '2e rotation · chaîne postérieure et quadriceps',
      estimate: 38,
      exercises: [
        ex('machine-reverse-hyperextension'),
        ex('hack-squat'),
        ex('machine-seated-hip-abduction'),
        ex('leg-extension'),
        ex('seated-leg-curl'),
        ex('seated-calf-raise'),
        ex('machine-seated-crunch', { reps: '15-20' }),
      ],
    },
  };

  const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const REDUCE_QUERY = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduceMotion = REDUCE_QUERY.matches;
  REDUCE_QUERY.addEventListener?.('change', (e) => { reduceMotion = e.matches; });

  /* ══════════════════════════════════════════════════════════
     Utilitaires
     ══════════════════════════════════════════════════════════ */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad2 = (n) => String(n).padStart(2, '0');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const dtfDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const dtfLongDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const dtfTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  function startOfWeek(ts) {
    const d = startOfDay(ts);
    const offset = (d.getDay() + 6) % 7; // lundi = 0
    d.setDate(d.getDate() - offset);
    return d;
  }
  function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  }
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function fmtClock(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
  }
  function fmtDuration(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h} h ${pad2(m)}` : `${h} h`;
  }
  function formatDayLabel(ts) {
    const d = new Date(ts);
    const today = startOfDay(Date.now());
    const yesterday = addDays(today, -1);
    if (d >= today) return 'Aujourd’hui';
    if (d >= yesterday) return 'Hier';
    return capFirst(dtfDay.format(d).replace(',', ''));
  }

  function setsLabel(ex) { return `${ex.sets} × ${ex.reps}`; }

  function isSessionId(value) {
    return ALL_SESSION_IDS.includes(value);
  }

  function programById(programId) {
    return PROGRAM_DEFS.find((program) => program.id === programId) || PROGRAM_DEFS[0];
  }

  function programOfSession(session) {
    return PROGRAM_DEFS.find((program) => program.sessionIds.includes(session)) || PROGRAM_DEFS[0];
  }

  function currentProgram() {
    const activeSession = state.active ? state.active.session : state.selectedSession;
    return programOfSession(activeSession);
  }

  function nextSessionId(session) {
    const program = programOfSession(session);
    const ids = program.sessionIds;
    const index = ids.indexOf(session);
    return index < 0 ? ids[0] : ids[(index + 1) % ids.length];
  }

  function nextSuggestedForProgram(history, programId) {
    const program = programById(programId);
    const logs = (Array.isArray(history) ? history : []).filter(
      (log) => log && isSessionId(log.session) && programOfSession(log.session).id === program.id
    );
    if (!logs.length) return program.sessionIds[0];
    const latest = logs.reduce((a, b) => (b.finishedAt > a.finishedAt ? b : a), logs[0]);
    return nextSessionId(latest.session);
  }

  function timedTargetSec(ex) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?\s*s(?:\s+par\s+(?:bras|jambe|côté))?$/.exec(ex && ex.reps ? ex.reps.trim() : '');
    return match ? Number(match[2] ?? match[1]) : 0;
  }

  function targetHint(ex) {
    if (ex.reps === 'max') return 'Objectif : maximum de répétitions';
    if (/^max\s*-\s*\d+$/.test(ex.reps)) return `Objectif : maximum − ${ex.reps.replace(/^max\s*-\s*/, '')} répétitions`;
    const timed = /^(\d+)(?:\s*-\s*(\d+))?\s*s(?:\s+par\s+(bras|jambe|côté))?$/.exec(ex.reps);
    if (timed) {
      const duration = timed[2] ? `${timed[1]} à ${timed[2]}` : timed[1];
      return `Objectif : ${duration} seconde${timed[2] || timed[1] !== '1' ? 's' : ''}${timed[3] ? ` par ${timed[3]}` : ''}`;
    }
    const per = /^(.+?) par (bras|jambe|côté)$/.exec(ex.reps);
    if (per) return `Objectif : ${per[1].replace('-', ' à ')} répétitions par ${per[2]}`;
    if (/^\d+$/.test(ex.reps)) return `Objectif : ${ex.reps} répétition${ex.reps === '1' ? '' : 's'}`;
    return `Objectif : ${ex.reps.replace('-', ' à ')} répétitions`;
  }

  function exerciseMediaHTML(ex, { eager = false, alt = '' } = {}) {
    const altAttr = alt ? ` alt="${esc(alt)}"` : ' alt=""';
    if (!ex.img) {
      return `<div class="ex-placeholder" role="img" aria-label="${esc(ex.alt)} (pas d’illustration disponible)"><svg aria-hidden="true"><use href="#i-dumbbell"/></svg><span>Pas d’illustration</span></div>`;
    }
    if (ex.imgPeak) {
      return `<div class="ex-pair">
        <img class="ex-frame" src="${ex.img}"${altAttr} loading="${eager ? 'eager' : 'lazy'}" decoding="async" draggable="false">
        <img class="ex-frame ex-frame-peak" src="${ex.imgPeak}" alt="" loading="${eager ? 'eager' : 'lazy'}" decoding="async" draggable="false">
      </div>`;
    }
    return `<img src="${ex.img}"${altAttr} loading="${eager ? 'eager' : 'lazy'}" decoding="async" draggable="false">`;
  }

  function totalSetsOf(session) {
    return PROGRAM[session].exercises.reduce((n, ex) => n + ex.sets, 0);
  }
  function countDone(active) {
    return active.done.reduce((n, arr) => n + arr.filter(Boolean).length, 0);
  }
  function exerciseFinished(active, i) {
    return Boolean(active.skipped[i]) || active.done[i].every(Boolean);
  }
  function sessionFinished(active) {
    return PROGRAM[active.session].exercises.every((_, i) => exerciseFinished(active, i));
  }
  function nextSuggestedFromHistory(history) {
    return nextSuggestedForProgram(history, currentProgram().id);
  }

  /* ══════════════════════════════════════════════════════════
     État persistant
     ══════════════════════════════════════════════════════════ */

  function defaultState() {
    return { v: 1, selectedSession: 'A', active: null, history: [], theme: 'auto', soundOn: true };
  }

  function validLog(log) {
    if (!log || typeof log !== 'object') return false;
    if (!isSessionId(log.session)) return false;
    if (!Number.isFinite(log.finishedAt) || Number.isNaN(new Date(log.finishedAt).getTime())) return false;
    if (!Number.isFinite(log.setsDone) || !Number.isFinite(log.setsTotal)) return false;
    if (log.setsDone < 0 || log.setsTotal <= 0 || log.setsDone > log.setsTotal) return false;
    if (!Number.isFinite(log.durationSec) || log.durationSec < 0) return false;
    return true;
  }

  function normalizeActive(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (!isSessionId(raw.session)) return null;
    const prog = PROGRAM[raw.session];
    // Les exercices ajoutés en fin de séance ne doivent pas invalider une séance déjà commencée.
    if (!Array.isArray(raw.done) || raw.done.length < 1 || raw.done.length > prog.exercises.length) return null;
    for (let i = 0; i < raw.done.length; i++) {
      const arr = raw.done[i];
      if (!Array.isArray(arr) || arr.length !== prog.exercises[i].sets) return null;
    }
    const done = prog.exercises.map((ex, i) => (
      i < raw.done.length ? raw.done[i].map(Boolean) : Array(ex.sets).fill(false)
    ));
    const skipped = prog.exercises.map((_, i) => Boolean(raw.skipped && raw.skipped[i]));
    let ci = Number.isInteger(raw.currentIndex) ? raw.currentIndex : 0;
    if (ci < 0 || ci >= prog.exercises.length) ci = 0;
    let rest = null;
    if (raw.rest && typeof raw.rest === 'object') {
      const endsAt = Number(raw.rest.endsAt);
      const totalMs = Number(raw.rest.totalMs);
      const origin = Number.isInteger(raw.rest.origin) ? raw.rest.origin : ci;
      let advanceTo = Number.isInteger(raw.rest.advanceTo) ? raw.rest.advanceTo : ci;
      if (Number.isFinite(endsAt) && Number.isFinite(totalMs) && origin >= 0 && origin < prog.exercises.length && advanceTo >= 0 && advanceTo < prog.exercises.length) {
        rest = { endsAt, totalMs: Math.max(1000, totalMs), origin, advanceTo };
      }
    }
    let hold = null;
    if (timedTargetSec(prog.exercises[ci]) && raw.hold && typeof raw.hold === 'object') {
      const elapsedMs = Number(raw.hold.elapsedMs);
      const startedAt = Number(raw.hold.startedAt);
      if (Number.isFinite(elapsedMs) && elapsedMs >= 0) {
        const running = raw.hold.running === true && Number.isFinite(startedAt) && startedAt > 0;
        hold = { elapsedMs: Math.min(elapsedMs, 4 * 3600 * 1000), running, startedAt: running ? startedAt : 0 };
      }
    }
    return {
      session: raw.session,
      startedAt: Number.isFinite(raw.startedAt) ? raw.startedAt : Date.now(),
      currentIndex: ci,
      done,
      skipped,
      rest,
      hold,
    };
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return base;
      const s = { ...base, ...raw };
      s.history = Array.isArray(raw.history) ? raw.history.filter(validLog).slice(0, 100) : [];
      s.theme = ['auto', 'light', 'dark'].includes(raw.theme) ? raw.theme : 'auto';
      s.soundOn = raw.soundOn !== false;
      s.active = normalizeActive(raw.active);
      s.selectedSession = isSessionId(raw.selectedSession) ? raw.selectedSession : '';
      if (!s.selectedSession) {
        if (s.active) s.selectedSession = s.active.session;
        else {
          const latest = s.history.reduce((a, b) => (b.finishedAt > a.finishedAt ? b : a), null);
          s.selectedSession = latest ? nextSessionId(latest.session) : 'A';
        }
      }
      if (s.active) {
        // Une séance en cours reste au premier plan.
        s.selectedSession = s.active.session;
        // Repos expiré pendant que l’app était fermée : on avance proprement.
        if (s.active.rest && s.active.rest.endsAt <= Date.now()) {
          const rest = s.active.rest;
          if (s.active.currentIndex === rest.origin && exerciseFinished(s.active, rest.origin)) {
            s.active.currentIndex = rest.advanceTo;
          }
          s.active.rest = null;
        }
        if (!sessionFinished(s.active) && exerciseFinished(s.active, s.active.currentIndex)) {
          s.active.currentIndex = nextExerciseIndex(s.active, s.active.currentIndex);
        }
        if (sessionFinished(s.active)) s.active = null;
      }
      return s;
    } catch (err) {
      return base;
    }
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (err) { /* stockage indisponible : mode session */ }
  }

  let state = loadState();

  /* ══════════════════════════════════════════════════════════
     Ressorts, gestes et vibrations
     ══════════════════════════════════════════════════════════ */

  function spring({ from, to, velocity = 0, response = 0.38, damping = 0.84, onUpdate, onDone, restDelta = 0.35, restSpeed = 0.5 }) {
    if (reduceMotion) {
      onUpdate?.(to);
      onDone?.();
      return () => {};
    }
    const w0 = (2 * Math.PI) / response;
    const stiffness = w0 * w0;
    const damp = 2 * damping * w0;
    let x = from;
    let v = velocity;
    let last = performance.now();
    let raf = 0;
    let cancelled = false;
    const step = (now) => {
      if (cancelled) return;
      const dt = Math.min(Math.max((now - last) / 1000, 0.001), 0.04);
      last = now;
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let i = 0; i < sub; i++) {
        const a = -stiffness * (x - to) - damp * v;
        v += a * h;
        x += v * h;
      }
      if (Math.abs(x - to) < restDelta && Math.abs(v) < restSpeed) {
        onUpdate?.(to);
        onDone?.();
        return;
      }
      onUpdate?.(x);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }

  function rubberband(overshoot, dimension, constant = 0.55) {
    return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
  }

  function project(initialVelocity, decelerationRate = 0.998) {
    return (initialVelocity / 1000) * decelerationRate / (1 - decelerationRate);
  }

  function haptic(pattern = 8) {
    try {
      const allowed = !navigator.userActivation || navigator.userActivation.hasBeenActive;
      if (allowed && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
    } catch (err) { /* haptique non supporté */ }
  }

  let audioCtx = null;
  function primeAudio() {
    if (!state.soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') {
        const resuming = audioCtx.resume();
        if (resuming && typeof resuming.catch === 'function') resuming.catch(() => {});
      }
    } catch (err) { /* audio indisponible */ }
  }
  function playChime(celebrate = false) {
    if (!state.soundOn) return;
    primeAudio();
    if (!audioCtx) return;
    try {
      const notes = celebrate ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880];
      const t0 = audioCtx.currentTime + 0.02;
      notes.forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = t0 + i * 0.11;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.085, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + 0.6);
      });
    } catch (err) { /* audio indisponible */ }
  }

  /* ══════════════════════════════════════════════════════════
     Feuilles modales (matériau, ressort, glissement)
     ══════════════════════════════════════════════════════════ */

  const layerStack = [];

  function topLayer() {
    for (let i = layerStack.length - 1; i >= 0; i--) {
      if (!layerStack[i].closing) return layerStack[i];
    }
    return null;
  }

  function syncInert() {
    const hasLayers = layerStack.length > 0;
    const top = topLayer();
    const app = $('#app');
    if (app) app.inert = hasLayers;
    document.body.classList.toggle('no-scroll', hasLayers);
    ['detailLayer', 'playerLayer', 'restLayer', 'confirmLayer'].forEach((id) => {
      const layer = document.getElementById(id);
      // Seule la feuille supérieure non en cours de fermeture reste interactive.
      if (layer) layer.inert = !top || top.layer !== layer;
    });
  }

  function captureFocus() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    if (active === document.body || active === document.documentElement) return null;
    return active.isConnected ? active : null;
  }

  function canRestoreFocus(node) {
    if (!(node instanceof HTMLElement) || !node.isConnected || node.disabled) return false;
    if (!node.getClientRects().length) return false;
    return !node.closest('[hidden]') && !node.closest('[inert]');
  }

  function getFocusable(root) {
    return $$('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter((el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true');
  }

  function trapFocus(e, panel) {
    const items = getFocusable(panel);
    if (!items.length) { e.preventDefault(); panel.focus({ preventScroll: true }); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || active === panel || !panel.contains(active)) { e.preventDefault(); last.focus({ preventScroll: true }); }
    } else if (active === last || !panel.contains(active)) {
      e.preventDefault(); first.focus({ preventScroll: true });
    }
  }

  class Sheet {
    constructor({ id, layer, panel, scrim, grip = null, onDismiss = null, onEscape = null, onOpen = null, onClosed = null, afterClose = null }) {
      this.id = id;
      this.layer = layer;
      this.panel = panel;
      this.scrim = scrim;
      this.grip = grip;
      this.onDismiss = onDismiss;
      this.onEscape = onEscape || onDismiss;
      this.onOpen = onOpen;
      this.onClosed = onClosed;
      this.afterClose = afterClose;
      this.isOpen = false;
      this.closing = false;
      this.y = 0;
      this.cancelSpring = null;
      this.prevFocus = null;
      this._drag = null;
      if (grip) this.bindGrip(grip);
    }

    panelHeight() {
      const h = this.panel.getBoundingClientRect().height;
      return h || window.innerHeight * 0.6;
    }

    setY(y) {
      this.y = y;
      const h = this.panelHeight();
      this.panel.style.transform = `translate3d(0, ${Math.max(0, y)}px, 0)`;
      this.scrim.style.opacity = String(clamp(1 - y / h, 0, 1));
    }

    open() {
      if (this.isOpen) {
        if (this.closing) {
          // Réouverture pendant la fermeture : on repart de la position visible, sans saut.
          this.closing = false;
          this.layer.hidden = false;
          syncInert();
          if (reduceMotion) { this.setY(0); this.scrim.style.opacity = '1'; }
          else this.springTo(0, { velocity: 0, response: 0.4, damping: 0.86 });
          this.onOpen?.();
        }
        this.panel.focus({ preventScroll: true });
        return;
      }
      this.isOpen = true;
      this.closing = false;
      this.prevFocus = captureFocus();
      this.layer.hidden = false;
      layerStack.push(this);
      syncInert();
      const h = this.panelHeight();
      if (reduceMotion) {
        this.setY(0);
        this.scrim.style.opacity = '1';
      } else {
        this.scrim.style.opacity = '0';
        this.setY(h);
        this.springTo(0, { velocity: 0, response: 0.46, damping: 0.88 });
      }
      this.panel.focus({ preventScroll: true });
      this.onOpen?.();
    }

    springTo(target, { velocity = 0, response = 0.36, damping = 0.86, onDone = null } = {}) {
      this.cancelSpring?.();
      const hideTarget = this.panelHeight() + 30;
      this.cancelSpring = spring({
        from: this.y,
        to: target,
        velocity,
        response,
        damping,
        onUpdate: (y) => this.setY(y),
        onDone: () => {
          this.cancelSpring = null;
          if (target >= hideTarget - 1) { this.finishClose(); return; }
          if (target === 0) this.setY(0);
          onDone?.();
        },
      });
    }

    close({ velocity = 0, instant = false } = {}) {
      if (!this.isOpen || this.closing) return;
      if (instant || reduceMotion) { this.finishClose(); return; }
      this.closing = true;
      syncInert(); // plus aucun clic ni focus dans la feuille pendant qu’elle se referme
      const hideTarget = this.panelHeight() + 30;
      this.springTo(hideTarget, { velocity: Math.max(0, velocity), response: 0.34, damping: 0.9 });
    }

    hideSilently() {
      if (!this.isOpen) return;
      this.cancelSpring?.();
      this.cancelSpring = null;
      this.isOpen = false;
      this.closing = false;
      this.layer.hidden = true;
      this.panel.style.transform = '';
      this.scrim.style.opacity = '';
      const idx = layerStack.indexOf(this);
      if (idx >= 0) layerStack.splice(idx, 1);
      syncInert();
    }

    finishClose() {
      if (!this.isOpen && this.layer.hidden) return;
      this.cancelSpring?.();
      this.cancelSpring = null;
      this.isOpen = false;
      this.closing = false;
      this.layer.hidden = true;
      this.panel.style.transform = '';
      this.scrim.style.opacity = '';
      const idx = layerStack.indexOf(this);
      if (idx >= 0) layerStack.splice(idx, 1);
      syncInert();
      const closed = this.onClosed;
      const prev = this.prevFocus;
      this.prevFocus = null;
      closed?.();
      if (canRestoreFocus(prev)) {
        prev.focus({ preventScroll: true });
      } else if (this.afterClose) {
        this.afterClose();
      } else {
        const top = topLayer();
        if (top) top.panel.focus({ preventScroll: true });
      }
    }

    dismissWith(velocity = 0) {
      if (this.onDismiss) this.onDismiss(velocity);
    }

    bindGrip(grip) {
      if (!grip) return;
      this.grip = grip;
      let drag = null;
      grip.addEventListener('pointerdown', (e) => {
        if (!this.isOpen || this.closing) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('button, a, input')) return;
        this.cancelSpring?.();
        this.cancelSpring = null;
        drag = {
          id: e.pointerId, startY: e.clientY, baseY: this.y,
          lastY: e.clientY, lastT: performance.now(), vel: 0,
          height: this.panelHeight(),
        };
        try { grip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      grip.addEventListener('pointermove', (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        const dy = e.clientY - drag.startY;
        let y = drag.baseY + dy;
        if (y < 0) y = -rubberband(-y, drag.height, 0.55);
        this.setY(y);
        const now = performance.now();
        const dt = Math.max(1, now - drag.lastT);
        const inst = ((e.clientY - drag.lastY) / dt) * 1000;
        drag.vel = drag.vel * 0.35 + inst * 0.65;
        drag.lastY = e.clientY;
        drag.lastT = now;
        if (Math.abs(dy) > 3) e.preventDefault();
      }, { passive: false });
      const end = (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        const d = drag;
        drag = null;
        try { grip.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        const now = performance.now();
        const vel = now - d.lastT > 90 ? 0 : d.vel;
        if (Math.abs(this.y - d.baseY) < 2 && Math.abs(vel) < 120) {
          if (reduceMotion) this.setY(0); else this.springTo(0, { velocity: 0, response: 0.34, damping: 0.86 });
          return;
        }
        const projectedY = this.y + project(vel, 0.998);
        if (projectedY > d.height * 0.28 || vel > 680) {
          this.dismissWith(vel);
        } else {
          this.springTo(0, { velocity: vel, response: 0.34, damping: 0.84 });
        }
      };
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', (e) => {
        // Geste annulé par le système (notification, changement d’orientation…) : on referme le ressort sans fermer.
        if (!drag || drag.id !== e.pointerId) return;
        drag = null;
        try { grip.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.springTo(0, { velocity: 0, response: 0.34, damping: 0.86 });
      });
    }
  }

  /* ══════════════════════════════════════════════════════════
     Références DOM et contrôleurs de couches
     ══════════════════════════════════════════════════════════ */

  const el = {
    root: document.documentElement,
    metaTheme: $('#metaTheme'),
    app: $('#app'),
    headerEyebrow: $('#headerEyebrow'),
    pageTitle: $('#pageTitle'),
    viewSessions: $('#view-sessions'),
    viewProgress: $('#view-progress'),
    hero: $('#hero'),
    programSeg: $('#programSeg'),
    sessionSeg: $('#sessionSeg'),
    segPill: $('#segPill'),
    segBtns: $$('.seg-btn'),
    segNote: $('#segNote'),
    listTitle: $('#listTitle'),
    listCount: $('#listCount'),
    exerciseList: $('#exerciseList'),
    weekCard: $('#weekCard'),
    statsGrid: $('#statsGrid'),
    historyCount: $('#historyCount'),
    historyList: $('#historyList'),
    tipsList: $('#tipsList'),
    themeSeg: $('#themeSeg'),
    soundSwitch: $('#soundSwitch'),
    wakeLockStatus: $('#wakeLockStatus'),
    exportDataBtn: $('#exportDataBtn'),
    clearDataBtn: $('#clearDataBtn'),
    tabbar: $('#tabbar'),
    tabIndicator: $('#tabIndicator'),
    tabBtns: $$('.tab-btn'),
    detailLayer: $('#detailLayer'),
    detailPanel: $('.sheet-detail'),
    detailScrim: $('#detailLayer .scrim'),
    detailGrip: $('[data-drag="detail"]'),
    detailContent: $('#detailContent'),
    playerLayer: $('#playerLayer'),
    playerPanel: $('.sheet-player'),
    playerScrim: $('#playerLayer .scrim'),
    playerContent: $('#playerContent'),
    restLayer: $('#restLayer'),
    restPanel: $('.sheet-rest'),
    restScrim: $('#restLayer .scrim'),
    restGrip: $('[data-drag="rest"]'),
    restTime: $('#restTime'),
    restNext: $('#restNext'),
    restHint: $('#restHint'),
    restProgress: $('#restProgress'),
    confirmLayer: $('#confirmLayer'),
    confirmPanel: $('.alert'),
    confirmScrim: $('#confirmLayer .scrim'),
    toast: $('#toast'),
  };

  let currentTab = 'sessions';
  let renderedDayKey = startOfDay(Date.now()).getTime();
  let detailCtx = null;
  let playerOpen = false;
  let playerMode = 'workout';
  let completionLog = null;
  let restOpen = false;
  let skipLockUntil = 0;

  let detailSheet;
  let playerSheet;
  let restSheet;
  let confirmLayerCtrl = null;

  function setupLayers() {
    detailSheet = new Sheet({
      id: 'detail',
      layer: el.detailLayer,
      panel: el.detailPanel,
      scrim: el.detailScrim,
      grip: el.detailGrip,
      onDismiss: (v) => detailSheet.close({ velocity: v }),
      afterClose: () => {
        if (playerOpen) el.playerPanel.focus({ preventScroll: true });
        else {
          const card = detailCtx ? $(`.ex-hit[data-ex="${detailCtx.index}"]`) : null;
          (card || el.exerciseList)?.focus?.({ preventScroll: true });
        }
      },
    });

    playerSheet = new Sheet({
      id: 'player',
      layer: el.playerLayer,
      panel: el.playerPanel,
      scrim: el.playerScrim,
      grip: null,
      onDismiss: (v) => minimizePlayer(v),
      onClosed: () => {
        playerOpen = false;
        completionLog = null;
        playerMode = 'workout';
        if (state.active && state.active.rest && state.active.rest.endsAt <= Date.now()) resolveRest({ skipped: false, silent: true });
        refreshBehind({ list: true });
      },
      afterClose: () => {
        const btn = $('#hero .hero-btn');
        if (btn) btn.focus({ preventScroll: true });
        else el.pageTitle.focus?.({ preventScroll: true });
      },
    });

    restSheet = new Sheet({
      id: 'rest',
      layer: el.restLayer,
      panel: el.restPanel,
      scrim: el.restScrim,
      grip: el.restGrip,
      onDismiss: (v) => skipRest(v),
      onClosed: () => {
        if (!playerOpen) return;
        if (playerMode === 'workout') renderPlayer({ animate: true, focus: false });
      },
      afterClose: () => {
        if (playerOpen && playerMode === 'workout') {
          const btn = $('[data-action="complete-set"]', el.playerContent);
          if (btn && !btn.disabled) btn.focus({ preventScroll: true });
          else el.playerPanel.focus({ preventScroll: true });
        } else if (playerOpen) {
          el.playerPanel.focus({ preventScroll: true });
        }
      },
    });

    // Alerte de confirmation (pas de ressort de feuille : ouverture centrée)
    confirmLayerCtrl = {
      id: 'confirm',
      layer: el.confirmLayer,
      panel: el.confirmPanel,
      isOpen: false,
      closing: false,
      prevFocus: null,
      _closeTimer: 0,
      onEscape: () => closeConfirm(),
      _finishClose() {
        this.closing = false;
        this.layer.hidden = true;
        this.layer.classList.remove('is-open');
        const idx = layerStack.indexOf(this);
        if (idx >= 0) layerStack.splice(idx, 1);
        syncInert();
        const prev = this.prevFocus;
        this.prevFocus = null;
        if (canRestoreFocus(prev)) {
          prev.focus({ preventScroll: true });
        } else {
          // Repli (ex. bouton « Effacer » masqué après effacement) : on rend la main à l’onglet actif.
          const fallback = el.tabBtns.find((b) => b.dataset.tab === currentTab) || $('#main');
          fallback?.focus?.({ preventScroll: true });
        }
      },
      open() {
        if (this.isOpen) return;
        // Réouverture pendant l’animation de fermeture : on solde proprement la fermeture précédente.
        if (this._closeTimer) {
          window.clearTimeout(this._closeTimer);
          this._closeTimer = 0;
          this._finishClose();
        }
        this.isOpen = true;
        this.closing = false;
        this.prevFocus = captureFocus();
        this.layer.hidden = false;
        layerStack.push(this);
        syncInert();
        requestAnimationFrame(() => { if (this.isOpen) this.layer.classList.add('is-open'); });
        $('[data-action="confirm-cancel"]', this.panel)?.focus({ preventScroll: true });
      },
      close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.closing = true;
        this.layer.classList.remove('is-open');
        syncInert(); // alerte inerte dès le début du fondu : un second tap ne peut plus effacer
        const finish = () => { this._closeTimer = 0; this._finishClose(); };
        if (reduceMotion) finish(); else this._closeTimer = window.setTimeout(finish, 260);
      },
    };
  }

  /* ══════════════════════════════════════════════════════════
     Thème et préférences
     ══════════════════════════════════════════════════════════ */

  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function applyTheme(pref, persist = true) {
    if (['auto', 'light', 'dark'].includes(pref)) state.theme = pref;
    if (persist) saveState();
    const dark = state.theme === 'dark' || (state.theme === 'auto' && darkQuery.matches);
    el.root.dataset.theme = dark ? 'dark' : 'light';
    el.root.style.colorScheme = dark ? 'dark' : 'light';
    el.metaTheme.setAttribute('content', dark ? '#111110' : '#F3F2EE');
    $$('#themeSeg [data-theme-opt]').forEach((btn) => {
      const on = btn.dataset.themeOpt === state.theme;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  darkQuery.addEventListener?.('change', () => { if (state.theme === 'auto') applyTheme('auto', false); });

  let toastTimer = 0;
  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.toast.classList.remove('is-visible'), 2400);
  }

  /* ══════════════════════════════════════════════════════════
     En-tête, onglets et indicateurs
     ══════════════════════════════════════════════════════════ */

  function setHeader(tab, animate = true) {
    const isSessions = tab === 'sessions';
    const eyebrow = isSessions ? `Programme ${currentProgram().name}` : 'Suivi';
    const title = isSessions ? 'Soma' : 'Progrès';
    el.headerEyebrow.textContent = eyebrow;
    if (el.pageTitle.textContent !== title) {
      el.pageTitle.textContent = title;
      if (animate && !reduceMotion) {
        el.pageTitle.animate(
          [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
          { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' }
        );
        el.headerEyebrow.animate(
          [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
          { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)' }
        );
      }
    }
  }

  let tabX = null;
  let tabCancel = null;
  function setTabX(x) {
    tabX = x;
    el.tabIndicator.style.transform = `translate3d(${x}px, 0, 0)`;
  }
  function layoutTabIndicator(snap = true) {
    const btn = el.tabBtns.find((b) => b.dataset.tab === currentTab);
    if (!btn) return;
    const x = btn.offsetLeft + (btn.offsetWidth - el.tabIndicator.offsetWidth) / 2;
    if (snap || tabX === null || reduceMotion) { tabCancel?.(); tabCancel = null; setTabX(x); return; }
    tabCancel?.();
    tabCancel = spring({ from: tabX, to: x, velocity: 0, response: 0.34, damping: 0.84, onUpdate: setTabX });
  }

  function animateViewIn(view) {
    if (reduceMotion) return;
    view.animate(
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }
    );
  }

  function switchTab(tab, { focus = false } = {}) {
    if (tab !== 'sessions' && tab !== 'progress') return;
    if (tab === currentTab) {
      if (focus) el.tabBtns.find((b) => b.dataset.tab === tab)?.focus({ preventScroll: true });
      return;
    }
    currentTab = tab;
    const showSessions = tab === 'sessions';
    el.viewSessions.hidden = !showSessions;
    el.viewProgress.hidden = showSessions;
    el.tabBtns.forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
      if (focus && on) btn.focus({ preventScroll: true });
    });
    setHeader(tab, true);
    if (showSessions) renderSessionsView(); else renderProgress();
    layoutTabIndicator(false);
    animateViewIn(showSessions ? el.viewSessions : el.viewProgress);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ══════════════════════════════════════════════════════════
     Onglet Séances : héros, sélecteur glissable, cartes
     ══════════════════════════════════════════════════════════ */

  function weeklyDoneCount() {
    const ws = startOfWeek(Date.now()).getTime();
    const we = addDays(new Date(ws), 7).getTime();
    return state.history.filter((log) => log.finishedAt >= ws && log.finishedAt < we).length;
  }

  function renderHero() {
    const active = state.active;
    const session = active ? active.session : state.selectedSession;
    const prog = PROGRAM[session];
    const suggested = nextSuggestedFromHistory(state.history);
    const weekDone = weeklyDoneCount();
    const pct = clamp(weekDone / WEEK_GOAL, 0, 1);
    const dash = HERO_RING_CIRCUMFERENCE * (1 - pct);
    const totalSets = totalSetsOf(session);

    let eyebrow;
    let meta;
    let progressHTML = '';
    let buttonLabel;
    if (active) {
      const done = countDone(active);
      const percent = Math.round((done / totalSets) * 100);
      eyebrow = 'Séance en cours';
      meta = 'Reprends quand tu veux';
      progressHTML = `
        <div class="hero-progress">
          <div class="hero-progress-row"><span>Séries validées</span><span><strong>${done}</strong> / ${totalSets}</span></div>
          <div class="hero-track" role="progressbar" aria-label="Progression de la séance en cours" aria-valuemin="0" aria-valuemax="${totalSets}" aria-valuenow="${done}"><span style="width:${percent}%"></span></div>
        </div>`;
      buttonLabel = 'Reprendre la séance';
    } else {
      eyebrow = session === suggested ? 'Prochaine séance' : 'Séance au choix';
      meta = `${prog.exercises.length} exercices · ${totalSets} séries · ~${prog.estimate} min${prog.subtitle ? ` · ${prog.subtitle}` : ''}`;
      buttonLabel = `Commencer ${prog.title}`;
    }

    el.hero.innerHTML = `
      <section class="hero ${active ? 'is-resume' : ''}" aria-labelledby="heroTitle">
        <div class="hero-top">
          <div>
            <p class="hero-eyebrow">${eyebrow}</p>
            <h2 class="hero-title" id="heroTitle">${PROGRAM[session].title}</h2>
            <p class="hero-meta">${meta}</p>
          </div>
          <div class="hero-ring" role="img" aria-label="${weekDone} séance${weekDone > 1 ? 's' : ''} sur ${WEEK_GOAL} cette semaine">
            <svg viewBox="0 0 78 78" aria-hidden="true">
              <circle class="ring-track" cx="39" cy="39" r="32"></circle>
              <circle class="ring-value" cx="39" cy="39" r="32" stroke-dasharray="${HERO_RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${dash.toFixed(2)}"></circle>
            </svg>
            <div class="hero-ring-copy" aria-hidden="true"><strong>${Math.min(weekDone, 9)}/${WEEK_GOAL}</strong><span>semaine</span></div>
          </div>
        </div>
        ${progressHTML}
        <button type="button" class="hero-btn" data-action="start">
          <span class="btn-play"><svg aria-hidden="true"><use href="#i-play"/></svg></span>
          <span>${buttonLabel}</span>
        </button>
      </section>`;
  }

  function exStateHTML(active, i, ex) {
    const doneArr = active.done[i];
    const doneCount = doneArr.filter(Boolean).length;
    const done = doneArr.every(Boolean);
    const skipped = Boolean(active.skipped[i]) && !done;
    const current = i === active.currentIndex && !done && !skipped;
    const flag = done ? 'Terminé' : skipped ? 'Passé' : current ? 'En cours' : '';
    const label = skipped ? 'Exercice passé' : `${doneCount}/${ex.sets} série${doneCount === 1 ? '' : 's'}`;
    return `
      <div class="ex-state ${done ? 'is-done' : ''}">
        <span class="mini-dots" aria-hidden="true">${doneArr.map((d) => `<i class="${d ? 'on' : ''}"></i>`).join('')}</span>
        <span>${label}</span>
        ${flag ? `<span class="state-flag">${flag}</span>` : ''}
      </div>`;
  }

  function renderList(animate = true) {
    const session = state.selectedSession;
    const prog = PROGRAM[session];
    const active = state.active && state.active.session === session ? state.active : null;
    el.listTitle.textContent = prog.title;
    el.listCount.textContent = `${prog.exercises.length} exercices · ${totalSetsOf(session)} séries`;
    el.exerciseList.setAttribute('aria-labelledby', `seg-${session}`);
    el.exerciseList.innerHTML = prog.exercises.map((ex, i) => `
      <article class="ex-card" style="--i:${animate ? i : 0}">
        <button type="button" class="ex-hit" data-action="open-detail" data-ex="${i}" aria-label="Voir le détail : ${esc(ex.name)}, ${esc(setsLabel(ex))}"></button>
        <div class="ex-media">
          <span class="ex-num ${timedTargetSec(ex) ? 'is-gray' : ''}">${timedTargetSec(ex) ? 'Maintien' : pad2(i + 1)}</span>
          ${exerciseMediaHTML(ex, { eager: i < 2 })}
        </div>
        <div class="ex-body">
          <div class="ex-head">
            <h3 class="ex-name">${esc(ex.name)}</h3>
            <span class="chip">${esc(setsLabel(ex))}</span>
          </div>
          <p class="ex-muscles">${esc(ex.muscles)}</p>
          <p class="ex-tip">${esc(ex.tip)}</p>
          ${active ? exStateHTML(active, i, ex) : ''}
        </div>
      </article>`).join('');
  }

  const seg = { x: 4, cancel: null, highlight: null, drag: null };

  function segMetrics() {
    const pillW = el.segPill.offsetWidth;
    const xs = el.segBtns.map((b) => b.offsetLeft + (b.offsetWidth - pillW) / 2);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return { xs, minX, maxX, pillW };
  }
  function nearestSegIndex(x, xs) {
    let best = 0;
    let bestDistance = Infinity;
    xs.forEach((center, index) => {
      const distance = Math.abs(x - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }
  function setSegPill(x) {
    seg.x = x;
    el.segPill.style.transform = `translate3d(${x}px, 0, 0)`;
  }
  function applySegVisual(idx, { focus = false } = {}) {
    el.segBtns.forEach((b, i) => {
      const on = i === idx;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      if (focus && on) b.focus({ preventScroll: true });
    });
  }
  function segSnapToSelection() {
    const ids = currentProgram().sessionIds;
    const idx = Math.max(0, ids.indexOf(state.selectedSession));
    const m = segMetrics();
    const x = m.xs[idx] ?? m.minX;
    seg.cancel?.();
    seg.cancel = null;
    setSegPill(x);
    applySegVisual(idx);
  }
  function segSpringTo(idx, velocity = 0) {
    const m = segMetrics();
    const x = m.xs[idx] ?? m.minX;
    seg.cancel?.();
    seg.cancel = null;
    if (reduceMotion) { setSegPill(x); return; }
    seg.cancel = spring({
      from: seg.x, to: x, velocity: velocity * 0.55, response: 0.34, damping: 0.82,
      onUpdate: setSegPill,
      onDone: () => { setSegPill(x); seg.cancel = null; },
    });
  }

  function selectSession(session, { velocity = 0, silent = false } = {}) {
    const ids = currentProgram().sessionIds;
    const idx = ids.indexOf(session);
    if (idx < 0) return;
    const changed = state.selectedSession !== session;
    if (changed) {
      state.selectedSession = session;
      saveState();
      if (!silent) haptic(5);
    }
    applySegVisual(idx);
    segSpringTo(idx, velocity);
    // Un tap sur la séance déjà active ou un rappel élastique ne reconstruit pas les cartes.
    if (changed) {
      renderHero();
      renderList(true);
    }
  }

  function bindSegmentedControl() {
    const root = el.sessionSeg;
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      suppressSegClickUntil = 0; // un nouveau geste a toujours le droit de cliquer
      seg.cancel?.();
      seg.cancel = null;
      const m = segMetrics();
      seg.drag = {
        id: e.pointerId, startX: e.clientX, startPill: seg.x, moved: false, captured: false,
        lastX: e.clientX, lastT: performance.now(), vel: 0, metrics: m,
      };
      // Pas de capture au pointerdown : un simple tap doit laisser le clic atteindre le bouton.
    });
    root.addEventListener('pointermove', (e) => {
      const d = seg.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.startX;
      if (!d.moved && Math.abs(dx) > 8) {
        d.moved = true;
        d.captured = true;
        try { root.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      if (!d.moved) return;
      let x = d.startPill + dx;
      if (x < d.metrics.minX) x = d.metrics.minX - rubberband(d.metrics.minX - x, 70, 0.55);
      else if (x > d.metrics.maxX) x = d.metrics.maxX + rubberband(x - d.metrics.maxX, 70, 0.55);
      setSegPill(x);
      const now = performance.now();
      const dt = Math.max(1, now - d.lastT);
      const inst = ((e.clientX - d.lastX) / dt) * 1000;
      d.vel = d.vel * 0.3 + inst * 0.7;
      d.lastX = e.clientX;
      d.lastT = now;
      if (d.moved) {
        root.classList.add('is-dragging');
        const clamped = clamp(x, d.metrics.minX, d.metrics.maxX);
        const idx = nearestSegIndex(clamped, d.metrics.xs);
        if (idx !== seg.highlight) { seg.highlight = idx; applySegVisual(idx); }
        e.preventDefault();
      }
    }, { passive: false });
    const endDrag = (e) => {
      const d = seg.drag;
      if (!d || d.id !== e.pointerId) return;
      seg.drag = null;
      root.classList.remove('is-dragging');
      if (d.captured) { try { root.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      seg.highlight = null;
      if (!d.moved) return; // un simple tap laisse le clic choisir l’onglet
      suppressSegClickUntil = performance.now() + 400;
      const vel = performance.now() - d.lastT > 90 ? 0 : d.vel;
      const base = clamp(seg.x, d.metrics.minX, d.metrics.maxX);
      const projectedX = base + project(vel, 0.997) * 0.65;
      const idx = nearestSegIndex(projectedX, d.metrics.xs);
      selectSession(currentProgram().sessionIds[idx], { velocity: vel });
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', (e) => {
      // Geste interrompu par le système : on remet le pill sur la sélection réelle, sans changer de séance.
      const d = seg.drag;
      if (!d || d.id !== e.pointerId) return;
      seg.drag = null;
      root.classList.remove('is-dragging');
      if (d.captured) { try { root.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      seg.highlight = null;
      if (!d.moved) return;
      suppressSegClickUntil = performance.now() + 400;
      const ids = currentProgram().sessionIds;
      const idx = Math.max(0, ids.indexOf(state.selectedSession));
      applySegVisual(idx);
      segSpringTo(idx, 0);
    });
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      if (performance.now() < suppressSegClickUntil) { e.preventDefault(); return; }
      selectSession(btn.dataset.session, { velocity: 0 });
    });
    root.addEventListener('keydown', (e) => {
      const ids = currentProgram().sessionIds;
      const current = Math.max(0, ids.indexOf(state.selectedSession));
      let idx = current;
      if (e.key === 'ArrowLeft') idx = Math.max(0, current - 1);
      else if (e.key === 'ArrowRight') idx = Math.min(ids.length - 1, current + 1);
      else if (e.key === 'Home') idx = 0;
      else if (e.key === 'End') idx = ids.length - 1;
      else return;
      e.preventDefault();
      selectSession(ids[idx]);
      applySegVisual(idx, { focus: true });
    });
  }
  let suppressSegClickUntil = 0;

  /* ══════════════════════════════════════════════════════════
     Onglet Progrès
     ══════════════════════════════════════════════════════════ */

  function renderProgress() {
    const now = startOfDay(Date.now());
    const weekStart = startOfWeek(now);
    const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    const weekEnd = addDays(weekStart, 7);
    const weekLogs = state.history.filter((l) => l.finishedAt >= weekStart.getTime() && l.finishedAt < weekEnd.getTime());
    const weekDone = weekLogs.length;

    const daysHTML = weekDays.map((d, i) => {
      const logs = state.history.filter((l) => sameDay(new Date(l.finishedAt), d));
      const isDone = logs.length > 0;
      const isToday = sameDay(d, now);
      const isFuture = d > now;
      const classes = ['day', isDone ? 'is-done' : '', isToday ? 'is-today' : '', isFuture && !isDone ? 'is-future' : ''].filter(Boolean).join(' ');
      const stateTxt = isDone ? `, ${logs.length > 1 ? logs.length + ' séances' : 'séance'} enregistrée${logs.length > 1 ? 's' : ''}` : isFuture ? ', à venir' : ', repos';
      return `<div class="${classes}" role="listitem" aria-label="${DAY_NAMES[i]} ${d.getDate()}${stateTxt}">
        <span class="day-name" aria-hidden="true">${DAY_LETTERS[i]}</span>
        <span class="day-dot" aria-hidden="true">${d.getDate()}</span>
      </div>`;
    }).join('');

    let msg;
    if (weekDone >= WEEK_GOAL) msg = '<strong>Semaine bouclée.</strong> Beau rythme : garde une journée de repos avant la prochaine séance.';
    else if (weekDone === WEEK_GOAL - 1) msg = `<strong>Plus qu’une séance</strong> pour boucler tes ${WEEK_GOAL} séances de la semaine.`;
    else if (weekDone === 1) msg = `<strong>Bien lancé.</strong> Encore ${WEEK_GOAL - 1} séances pour atteindre ton objectif hebdo.`;
    else if (weekDone > 1) msg = `<strong>Bien parti.</strong> Encore ${WEEK_GOAL - weekDone} séances pour atteindre ton objectif hebdo.`;
    else msg = state.history.length ? `<strong>Nouvelle semaine.</strong> ${WEEK_GOAL} séances suffisent pour tenir le rythme.` : `<strong>On commence ?</strong> ${WEEK_GOAL} séances par semaine suffisent pour lancer la machine.`;

    el.weekCard.innerHTML = `
      <section class="week-card" aria-label="Semaine en cours">
        <div class="week-top">
          <span class="week-kicker">Cette semaine</span>
          <span class="week-count ${weekDone >= WEEK_GOAL ? 'is-complete' : ''}"><strong>${weekDone}</strong> / ${WEEK_GOAL} séances</span>
        </div>
        <div class="week-days" role="list">${daysHTML}</div>
        <p class="week-msg">${msg}</p>
      </section>`;

    const totalSessions = state.history.length;
    const totalDoneSets = state.history.reduce((n, l) => n + (Number(l.setsDone) || 0), 0);
    const totalSec = state.history.reduce((n, l) => n + (Number(l.durationSec) || 0), 0);
    let timeHTML;
    const totalMinutes = Math.max(0, Math.round(totalSec / 60));
    if (totalMinutes < 60) timeHTML = `${totalMinutes}<small>min</small>`;
    else {
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      timeHTML = `${h}<small>h</small>${pad2(m)}`;
    }
    el.statsGrid.innerHTML = `
      <div class="stat"><strong>${totalSessions}</strong><span>Séances</span></div>
      <div class="stat"><strong>${totalDoneSets}</strong><span>Séries</span></div>
      <div class="stat"><strong>${totalSessions ? timeHTML : '0<small>min</small>'}</strong><span>Temps</span></div>`;

    el.historyCount.textContent = totalSessions ? `${totalSessions} séance${totalSessions > 1 ? 's' : ''}` : '';
    if (!state.history.length) {
      el.historyList.innerHTML = `
        <div class="empty-state">
          <div class="empty-ic"><svg aria-hidden="true"><use href="#i-calendar"/></svg></div>
          <strong>Aucune séance pour l’instant</strong>
          <span>Termine ta première séance : elle apparaîtra ici avec sa durée et tes séries validées.</span>
        </div>`;
    } else {
      el.historyList.innerHTML = state.history.slice(0, 8).map((log) => {
        const dateLabel = formatDayLabel(log.finishedAt);
        const timeLabel = dtfTime.format(new Date(log.finishedAt));
        const skipped = Number(log.skipped) || 0;
        const meta = `${timeLabel} · ${log.setsDone}/${log.setsTotal} séries${skipped ? ` · ${skipped} exercice${skipped > 1 ? 's' : ''} passé${skipped > 1 ? 's' : ''}` : ''}`;
        const sessionTitle = PROGRAM[log.session]?.title || `Séance ${log.session}`;
        return `
          <div class="group-row">
            <span class="hist-ic" aria-hidden="true"><svg><use href="#i-dumbbell"/></svg></span>
            <div class="hist-main"><strong>${esc(dateLabel)} · ${esc(sessionTitle)}</strong><span>${esc(meta)}</span></div>
            <span class="hist-dur">${esc(fmtDuration(log.durationSec))}</span>
          </div>`;
      }).join('');
    }

    el.tipsList.innerHTML = currentProgram().tips.map((tip) => `
      <div class="tip-row">
        <span class="tip-ic" aria-hidden="true"><svg><use href="#i-check"/></svg></span>
        <p>${tip}</p>
      </div>`).join('');

    $$('#themeSeg [data-theme-opt]').forEach((btn) => {
      const on = btn.dataset.themeOpt === state.theme;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.soundSwitch.setAttribute('aria-checked', state.soundOn ? 'true' : 'false');
    updateWakeLockStatus();
    el.clearDataBtn.hidden = !(state.history.length || state.active);
  }

  function renderSessionsView() {
    renderHero();
    renderList(false);
  }

  function refreshBehind({ list = true } = {}) {
    renderProgramSwitch();
    if (currentTab === 'sessions') {
      renderHero();
      if (list) renderList(false);
    } else {
      renderProgress();
    }
  }

  /* ══════════════════════════════════════════════════════════
     Fiche exercice
     ══════════════════════════════════════════════════════════ */

  function openDetail(index, session = state.selectedSession) {
    const prog = PROGRAM[session];
    const ex = prog.exercises[index];
    if (!ex) return;
    detailCtx = { index, session };
    const active = state.active && state.active.session === session ? state.active : null;
    const canGo = active && !active.done[index].every(Boolean) && !active.rest;
    const isCurrent = active && active.currentIndex === index && !active.skipped[index];
    const goLabel = isCurrent ? 'Continuer la séance' : 'Faire cet exercice maintenant';
    el.detailContent.innerHTML = `
      <div class="detail-media">${exerciseMediaHTML(ex, { eager: true, alt: ex.alt })}</div>
      <div class="detail-copy">
        <p class="eyebrow">${esc(prog.title)} · Exercice ${index + 1} sur ${prog.exercises.length}</p>
        <h2 class="detail-title" id="detailTitle">${esc(ex.name)}</h2>
        <div class="detail-meta">
          <span class="chip">${esc(setsLabel(ex))}</span>
          <span class="detail-muscles">${esc(ex.muscles)}</span>
        </div>
        <div class="callout">
          <svg aria-hidden="true"><use href="#i-spark"/></svg>
          <p><strong>Conseil.</strong> ${esc(ex.tip)}</p>
        </div>
        <div class="detail-actions">
          ${canGo ? `<button type="button" class="btn btn-primary btn-block" data-action="go-exercise" data-ex="${index}"><svg aria-hidden="true"><use href="#i-play"/></svg>${goLabel}</button>` : ''}
          <button type="button" class="btn btn-soft btn-block" data-action="close-detail">Fermer</button>
        </div>
      </div>`;
    detailSheet.open();
  }

  function closeDetail(velocity = 0) {
    detailSheet.close({ velocity });
  }

  function goToExercise(index) {
    if (!state.active || !detailCtx || state.active.session !== detailCtx.session) return;
    const a = state.active;
    if (index < 0 || index >= PROGRAM[a.session].exercises.length) return;
    const ctxIndex = index;
    detailSheet.close({ instant: true });
    a.skipped[ctxIndex] = false;
    a.currentIndex = ctxIndex;
    a.rest = null;
    clearHoldTimer(a);
    saveState();
    if (restOpen) { restSheet.hideSilently(); restOpen = false; }
    if (playerOpen) {
      playerMode = 'workout';
      completionLog = null;
      renderPlayer({ animate: true });
      refreshBehind({ list: true });
    } else {
      openPlayer();
    }
  }

  /* ══════════════════════════════════════════════════════════
     Lecteur de séance
     ══════════════════════════════════════════════════════════ */

  function startOrResume() {
    if (state.active) {
      if (state.active.rest && state.active.rest.endsAt <= Date.now()) {
        resolveRest({ skipped: false, silent: true, fromOpen: true });
      }
      openPlayer();
      return;
    }
    const session = state.selectedSession;
    const prog = PROGRAM[session];
    state.active = {
      session,
      startedAt: Date.now(),
      currentIndex: 0,
      done: prog.exercises.map((ex) => Array(ex.sets).fill(false)),
      skipped: prog.exercises.map(() => false),
      rest: null,
      hold: null,
    };
    saveState();
    haptic(10);
    primeAudio();
    openPlayer();
  }

  function openPlayer() {
    if (!state.active) return;
    if (sessionFinished(state.active)) {
      // Filet de sécurité : une séance déjà complète est enregistrée.
      completeSession({ silent: true });
      return;
    }
    playerMode = 'workout';
    completionLog = null;
    renderPlayer({ animate: false });
    if (!playerOpen) {
      playerOpen = true;
      playerSheet.open();
    }
    const a = state.active;
    if (a.rest) {
      if (a.rest.endsAt <= Date.now()) resolveRest({ skipped: false, silent: false });
      else openRest();
    }
    refreshBehind({ list: true });
  }

  function playerWorkoutHTML(a) {
    const prog = PROGRAM[a.session];
    const idx = a.currentIndex;
    const ex = prog.exercises[idx];
    const doneArr = a.done[idx];
    const doneCount = doneArr.filter(Boolean).length;
    const firstUndone = doneArr.indexOf(false);
    const totalSets = totalSetsOf(a.session);
    const doneTotal = countDone(a);
    const pct = totalSets ? (doneTotal / totalSets) * 100 : 0;
    const status = firstUndone < 0 ? 'Série terminée' : `Valider la série ${firstUndone + 1}`;
    const holdTargetSec = timedTargetSec(ex);
    const holdHTML = holdTargetSec ? `
          <div class="hold-card" id="holdCard">
            <div class="hold-head">
              <span class="section-label">Chrono de tenue</span>
              <span class="hold-goal">Objectif ${holdTargetSec} s</span>
            </div>
            <div class="hold-main">
              <div class="hold-clock" role="timer" aria-label="Temps de tenue écoulé">
                <svg class="hold-ring" viewBox="0 0 120 120" aria-hidden="true">
                  <circle class="hold-track" cx="60" cy="60" r="52"/>
                  <circle class="hold-progress" id="holdProgress" cx="60" cy="60" r="52"/>
                </svg>
                <span class="hold-time" id="holdTime">00:00</span>
              </div>
              <div class="hold-side">
                <p class="hold-status" id="holdStatus" role="status">Prêt · objectif ${holdTargetSec} s</p>
                <div class="hold-actions">
                  <button type="button" class="hold-btn hold-btn-primary" id="holdToggle" data-action="hold-toggle"><svg aria-hidden="true"><use href="#i-play"/></svg><span>Démarrer</span></button>
                  <button type="button" class="hold-btn" id="holdReset" data-action="hold-reset" disabled><svg aria-hidden="true"><use href="#i-reset"/></svg><span>Réinitialiser</span></button>
                </div>
              </div>
            </div>
          </div>` : '';

    return `
      <div class="player-head">
        <div class="sheet-grip" data-drag="player" aria-hidden="true"><span></span></div>
        <div class="player-bar">
          <button type="button" class="icon-btn" data-action="minimize-player" aria-label="Mettre la séance en pause"><svg aria-hidden="true"><use href="#i-x"/></svg></button>
          <div class="player-bar-copy">
            <span class="eyebrow">${esc(prog.title)} · ${idx + 1}/${prog.exercises.length}</span>
            <strong id="playerHeading">${esc(ex.name)}</strong>
          </div>
          <button type="button" class="icon-btn" data-action="skip-exercise" aria-label="Passer cet exercice" title="Passer l’exercice"><svg aria-hidden="true"><use href="#i-skip"/></svg></button>
        </div>
        <div class="player-progress" role="progressbar" aria-label="Progression de la séance" aria-valuemin="0" aria-valuemax="${totalSets}" aria-valuenow="${doneTotal}"><span style="width:${pct}%"></span></div>
      </div>
      <div class="player-scroll" id="playerScroll">
        <div class="player-media">${exerciseMediaHTML(ex, { eager: true, alt: ex.alt })}</div>
        <div class="player-intro">
          <h2 class="player-title">${esc(ex.name)}</h2>
          <div class="player-meta">
            <span class="chip">${esc(setsLabel(ex))}</span>
            <span class="detail-muscles">${esc(ex.muscles)}</span>
          </div>
          ${holdHTML}
          <div class="callout">
            <svg aria-hidden="true"><use href="#i-spark"/></svg>
            <p><strong>Conseil.</strong> ${esc(ex.tip)}</p>
          </div>
          <div class="sets-card">
            <div class="sets-head">
              <span class="section-label">Séries</span>
              <span class="sets-count">${doneCount} sur ${ex.sets} validée${doneCount === 1 ? '' : 's'}</span>
            </div>
            <div class="set-dots" role="group" aria-label="Séries de ${esc(ex.name)}">
              ${doneArr.map((d, i) => `<button type="button" class="set-dot ${d ? 'is-done' : ''} ${i === firstUndone ? 'is-next' : ''}" data-action="toggle-set" data-set="${i}" aria-pressed="${d ? 'true' : 'false'}" aria-label="Série ${i + 1}${d ? ', validée' : ''}">${i + 1}</button>`).join('')}
            </div>
            <p class="sets-hint">${esc(targetHint(ex))} · repos ${ex.rest} s entre les séries. Tape un rond pour corriger.</p>
          </div>
        </div>
      </div>
      <div class="player-foot">
        <button type="button" class="btn btn-primary btn-block" data-action="complete-set" ${firstUndone < 0 ? 'disabled' : ''}>
          <svg aria-hidden="true"><use href="#i-check"/></svg><span>${status}</span>
        </button>
      </div>`;
  }

  function renderPlayer({ animate = false, focus = true } = {}) {
    const a = state.active;
    if (!a) return;
    el.playerContent.classList.remove('is-complete');
    el.playerContent.innerHTML = playerWorkoutHTML(a);
    el.playerPanel.setAttribute('aria-labelledby', 'playerHeading');
    const grip = $('[data-drag="player"]', el.playerContent);
    playerSheet.bindGrip(grip);
    const scroller = $('#playerScroll', el.playerContent);
    if (scroller) scroller.scrollTop = 0;
    if (animate && !reduceMotion) {
      const intro = $('.player-media', el.playerContent);
      if (intro) intro.animate([{ opacity: 0, transform: 'translateY(10px) scale(.99)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
    stopHoldTimer();
    const exNow = PROGRAM[a.session].exercises[a.currentIndex];
    const holdTarget = timedTargetSec(exNow);
    if (holdTarget) {
      holdTargetAnnounced = holdElapsed(a) >= holdTarget * 1000;
      updateHoldUI();
      if (a.hold && a.hold.running) scheduleHoldTimer();
    } else {
      holdTargetAnnounced = false;
    }
    if (focus && playerOpen && topLayer() === playerSheet) {
      const primary = $('[data-action="complete-set"]', el.playerContent);
      (primary || el.playerPanel).focus({ preventScroll: true });
    }
  }

  function refreshPlayerSets() {
    const a = state.active;
    if (!a) return;
    const idx = a.currentIndex;
    const ex = PROGRAM[a.session].exercises[idx];
    const doneArr = a.done[idx];
    const firstUndone = doneArr.indexOf(false);
    const doneCount = doneArr.filter(Boolean).length;
    const totalSets = totalSetsOf(a.session);
    const doneTotal = countDone(a);
    const dots = $$('.set-dot', el.playerContent);
    dots.forEach((btn, i) => {
      btn.classList.toggle('is-done', doneArr[i]);
      btn.classList.toggle('is-next', i === firstUndone);
      btn.setAttribute('aria-pressed', doneArr[i] ? 'true' : 'false');
      btn.setAttribute('aria-label', `Série ${i + 1}${doneArr[i] ? ', validée' : ''}`);
    });
    const countEl = $('.sets-count', el.playerContent);
    if (countEl) countEl.textContent = `${doneCount} sur ${ex.sets} validée${doneCount === 1 ? '' : 's'}`;
    const bar = $('.player-progress', el.playerContent);
    if (bar) {
      bar.setAttribute('aria-valuenow', doneTotal);
      const fill = $('span', bar);
      if (fill) fill.style.width = `${totalSets ? (doneTotal / totalSets) * 100 : 0}%`;
    }
    const btn = $('[data-action="complete-set"]', el.playerContent);
    if (btn) {
      const label = $('span', btn);
      if (firstUndone < 0) { btn.disabled = true; if (label) label.textContent = 'Série terminée'; }
      else { btn.disabled = false; if (label) label.textContent = `Valider la série ${firstUndone + 1}`; }
    }
  }

  function nextExerciseIndex(a, from) {
    const n = PROGRAM[a.session].exercises.length;
    for (let step = 1; step <= n; step++) {
      const i = (from + step) % n;
      if (!a.skipped[i] && a.done[i].some((d) => !d)) return i;
    }
    return from;
  }

  function handleSetValidated(exIdx) {
    const a = state.active;
    if (!a) return;
    haptic(12);
    primeAudio();
    clearHoldTimer(a);
    if (sessionFinished(a)) { completeSession(); return; }
    const ex = PROGRAM[a.session].exercises[exIdx];
    const advanceTo = a.done[exIdx].every(Boolean) ? nextExerciseIndex(a, exIdx) : exIdx;
    a.rest = {
      endsAt: Date.now() + ex.rest * 1000,
      totalMs: ex.rest * 1000,
      origin: exIdx,
      advanceTo,
    };
    saveState();
    refreshPlayerSets();
    refreshBehind({ list: false });
    openRest();
  }

  function completeSet() {
    const a = state.active;
    if (!a || a.rest || playerMode !== 'workout') return;
    const exIdx = a.currentIndex;
    const doneArr = a.done[exIdx];
    const setIdx = doneArr.indexOf(false);
    if (setIdx < 0) return;
    doneArr[setIdx] = true;
    handleSetValidated(exIdx);
  }

  function toggleSet(setIdx) {
    const a = state.active;
    if (!a || a.rest || playerMode !== 'workout') return;
    const exIdx = a.currentIndex;
    const doneArr = a.done[exIdx];
    if (!doneArr[setIdx]) {
      doneArr[setIdx] = true;
      handleSetValidated(exIdx);
    } else {
      doneArr[setIdx] = false;
      haptic(4);
      saveState();
      refreshPlayerSets();
      refreshBehind({ list: false });
    }
  }

  function skipExercise() {
    const a = state.active;
    if (!a || a.rest || playerMode !== 'workout') return;
    // Le bouton « Passer » reste au même endroit après reconstruction : un double-tap ne saute qu’un exercice.
    if (performance.now() < skipLockUntil) return;
    skipLockUntil = performance.now() + 340;
    const idx = a.currentIndex;
    a.skipped[idx] = true;
    clearHoldTimer(a);
    if (sessionFinished(a)) {
      if (countDone(a) === 0) {
        // Toutes les séries passées : on abandonne proprement la séance.
        state.active = null;
        saveState();
        haptic(6);
        playerSheet.close({ velocity: 0 });
        refreshBehind({ list: true });
        showToast('Séance abandonnée');
        return;
      }
      haptic(8);
      completeSession();
      return;
    }
    a.currentIndex = nextExerciseIndex(a, idx);
    saveState();
    haptic(8);
    renderPlayer({ animate: true, focus: true });
    refreshBehind({ list: false });
  }

  function minimizePlayer(velocity = 0) {
    if (!playerOpen) return;
    pauseHoldTimer();
    // Sur l’écran de fin de séance (active déjà enregistrée), Échap ou le scrim ferment la feuille.
    if (playerMode === 'completion' || !state.active) {
      playerSheet.close({ velocity: Number.isFinite(velocity) ? Math.max(0, velocity) : 0 });
      return;
    }
    if (restOpen) { restSheet.hideSilently(); restOpen = false; }
    playerSheet.close({ velocity });
  }

  /* ───────────── Chrono de tenue (gainage) ───────────── */

  let holdTimer = 0;
  let holdTargetAnnounced = false;

  function holdElapsed(a, now = Date.now()) {
    const hold = a && a.hold;
    if (!hold) return 0;
    const base = Math.max(0, Number(hold.elapsedMs) || 0);
    const live = hold.running && Number.isFinite(hold.startedAt) ? Math.max(0, now - hold.startedAt) : 0;
    return Math.min(base + live, 4 * 3600 * 1000);
  }

  function fmtHold(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
  }

  function stopHoldTimer() {
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
  }

  function clearHoldTimer(a) {
    stopHoldTimer();
    holdTargetAnnounced = false;
    if (a) a.hold = null;
  }

  function pauseHoldTimer() {
    const a = state.active;
    if (!a || !a.hold) { stopHoldTimer(); return; }
    if (a.hold.running) {
      a.hold.elapsedMs = holdElapsed(a);
      a.hold.running = false;
      a.hold.startedAt = 0;
      saveState();
    }
    stopHoldTimer();
    updateHoldUI();
  }

  function resetHoldTimer() {
    const a = state.active;
    if (!a || playerMode !== 'workout') return;
    clearHoldTimer(a);
    saveState();
    haptic(4);
    updateHoldUI();
  }

  function toggleHoldTimer() {
    const a = state.active;
    if (!a || a.rest || playerMode !== 'workout') return;
    const ex = PROGRAM[a.session].exercises[a.currentIndex];
    const targetSec = timedTargetSec(ex);
    if (!targetSec) return;
    haptic(5);
    primeAudio();
    if (a.hold && a.hold.running) {
      a.hold.elapsedMs = holdElapsed(a);
      a.hold.running = false;
      a.hold.startedAt = 0;
      stopHoldTimer();
      saveState();
      updateHoldUI();
      return;
    }
    if (!a.hold) a.hold = { elapsedMs: 0, running: false, startedAt: 0 };
    if (holdElapsed(a) < targetSec * 1000) holdTargetAnnounced = false;
    a.hold.running = true;
    a.hold.startedAt = Date.now();
    saveState();
    updateHoldUI();
    scheduleHoldTimer();
  }

  function scheduleHoldTimer() {
    stopHoldTimer();
    const a = state.active;
    if (!a || !a.hold || !a.hold.running || playerMode !== 'workout' || restOpen) return;
    holdTimer = window.setTimeout(holdTick, 100);
  }

  function holdTick() {
    holdTimer = 0;
    const a = state.active;
    if (!a || !a.hold || !a.hold.running || playerMode !== 'workout' || restOpen) return;
    updateHoldUI();
    scheduleHoldTimer();
  }

  function updateHoldUI() {
    const a = state.active;
    const card = $('#holdCard', el.playerContent);
    if (!a || !card) return;
    const ex = PROGRAM[a.session].exercises[a.currentIndex];
    const targetSec = timedTargetSec(ex);
    if (!targetSec) return;
    const elapsed = holdElapsed(a);
    const targetMs = targetSec * 1000;
    const running = Boolean(a.hold && a.hold.running);
    const reached = elapsed >= targetMs;
    const timeEl = $('#holdTime', card);
    const clock = fmtHold(elapsed);
    if (timeEl && timeEl.textContent !== clock) timeEl.textContent = clock;
    const progress = $('#holdProgress', card);
    if (progress) {
      const frac = clamp(elapsed / targetMs, 0, 1);
      progress.style.strokeDashoffset = String(HOLD_CIRCUMFERENCE * (1 - frac));
    }
    card.classList.toggle('is-running', running);
    card.classList.toggle('is-hit', reached);
    const status = $('#holdStatus', card);
    if (status) {
      let text;
      if (reached) {
        const over = Math.floor((elapsed - targetMs) / 1000);
        text = over > 0 ? `Objectif atteint · +${over} s` : `Objectif atteint · ${targetSec} s`;
      } else if (running) text = 'En cours';
      else if (elapsed > 0) text = 'En pause';
      else text = `Prêt · objectif ${targetSec} s`;
      if (status.textContent !== text) status.textContent = text;
    }
    const toggle = $('#holdToggle', card);
    if (toggle) {
      const label = running ? 'Pause' : (elapsed > 0 ? 'Reprendre' : 'Démarrer');
      const span = $('span', toggle);
      if (span && span.textContent !== label) span.textContent = label;
      const use = $('use', toggle);
      const icon = running ? '#i-pause' : '#i-play';
      if (use && use.getAttribute('href') !== icon) use.setAttribute('href', icon);
    }
    const reset = $('#holdReset', card);
    if (reset) reset.disabled = !(elapsed > 0 || running);
    if (reached && !holdTargetAnnounced) {
      holdTargetAnnounced = true;
      haptic([20, 35, 20]);
      playChime(false);
    }
  }

  /* ───────────── Repos ───────────── */

  function restNextLabel(a) {
    const rest = a.rest;
    const prog = PROGRAM[a.session];
    if (rest.advanceTo === rest.origin) {
      const ex = prog.exercises[rest.origin];
      const nextSet = a.done[rest.origin].indexOf(false);
      return `Série ${Math.max(1, nextSet + 1)} sur ${ex.sets} · ${ex.name}`;
    }
    return `Ensuite · ${prog.exercises[rest.advanceTo].name}`;
  }

  function updateRestUI(remainingMs) {
    const a = state.active;
    if (!a || !a.rest) return;
    const rem = Math.max(0, remainingMs);
    const clock = fmtClock(rem);
    if (el.restTime.textContent !== clock) el.restTime.textContent = clock;
    const frac = clamp(rem / a.rest.totalMs, 0, 1);
    el.restProgress.style.strokeDashoffset = String(REST_CIRCUMFERENCE * (1 - frac));
    const nextLabel = restNextLabel(a);
    if (el.restNext.textContent !== nextLabel) el.restNext.textContent = nextLabel;
    const hint = rem <= 3000 ? 'C’est reparti' : rem <= 10000 ? 'Prépare la suite' : 'Respire, ça revient';
    if (el.restHint.textContent !== hint) el.restHint.textContent = hint;
  }

  function openRest() {
    const a = state.active;
    if (!a || !a.rest) return;
    scheduleRestTimer();
    syncWakeLock(true);
    if (restOpen) return;
    restOpen = true;
    el.restProgress.style.strokeDashoffset = String(REST_CIRCUMFERENCE);
    updateRestUI(a.rest.endsAt - Date.now());
    restSheet.open();
  }

  function skipRest(velocity = 0) {
    if (!restOpen) return;
    haptic(6);
    resolveRest({ skipped: true, velocity });
  }

  function adjustRest(deltaSec) {
    const a = state.active;
    if (!a || !a.rest) return;
    haptic(5);
    a.rest.endsAt += deltaSec * 1000;
    a.rest.totalMs = Math.max(1000, a.rest.totalMs + deltaSec * 1000);
    const rem = a.rest.endsAt - Date.now();
    if (rem <= 0) { resolveRest({ skipped: true }); return; }
    saveState();
    updateRestUI(rem);
    scheduleRestTimer();
  }

  function resolveRest({ skipped = false, velocity = 0, silent = false, fromOpen = false } = {}) {
    const a = state.active;
    if (!a || !a.rest) return;
    window.clearTimeout(restTimer);
    restTimer = 0;
    const rest = a.rest;
    a.rest = null;
    if (a.currentIndex === rest.origin && exerciseFinished(a, rest.origin)) {
      a.currentIndex = rest.advanceTo;
    }
    saveState();
    const wasRestOpen = restOpen;
    restOpen = false;
    if (wasRestOpen) restSheet.close({ velocity });
    if (!skipped && !silent) {
      haptic([18, 40, 18]);
      playChime(false);
    }
    if (playerOpen && playerMode === 'workout') {
      // On attend que la feuille de repos laisse place au lecteur avant de reconstruire.
      if (!wasRestOpen || reduceMotion) renderPlayer({ animate: true, focus: true });
      else {
        const focusAfter = () => {
          if (!playerOpen || restOpen || !state.active) return;
          const btn = $('[data-action="complete-set"]', el.playerContent);
          (btn && !btn.disabled ? btn : el.playerPanel).focus({ preventScroll: true });
        };
        window.setTimeout(focusAfter, 380);
      }
      if (!fromOpen && wasRestOpen) refreshBehind({ list: false });
    } else if (!playerOpen && !silent) {
      showToast(skipped ? 'Repos passé' : 'Repos terminé · à toi de jouer');
    }
    refreshBehind({ list: !playerOpen });
  }

  /* ───────────── Fin de séance ───────────── */

  function completeSession({ silent = false } = {}) {
    const a = state.active;
    if (!a) return;
    const prog = PROGRAM[a.session];
    const setsDone = countDone(a);
    if (setsDone === 0) {
      clearHoldTimer(a);
      state.active = null;
      saveState();
      if (restOpen) { restSheet.hideSilently(); restOpen = false; }
      if (playerOpen) playerSheet.close({ velocity: 0 });
      refreshBehind({ list: true });
      showToast('Séance abandonnée');
      return;
    }
    const now = Date.now();
    clearHoldTimer(a);
    const log = {
      id: `s${now}`,
      session: a.session,
      startedAt: a.startedAt,
      finishedAt: now,
      durationSec: clamp(Math.round((now - a.startedAt) / 1000), 1, 4 * 3600),
      setsDone,
      setsTotal: totalSetsOf(a.session),
      exercisesDone: prog.exercises.filter((_, i) => a.done[i].every(Boolean)).length,
      exercisesTotal: prog.exercises.length,
      skipped: a.skipped.filter(Boolean).length,
    };
    state.history.unshift(log);
    state.history = state.history.slice(0, 100);
    state.active = null;
    state.selectedSession = nextSessionId(log.session);
    saveState();
    completionLog = log;
    playerMode = 'completion';
    if (restOpen) { restSheet.hideSilently(); restOpen = false; }
    // Le programme derrière la feuille est déjà à jour pour le retour.
    segSnapToSelection();
    refreshBehind({ list: true });
    if (!playerOpen) {
      playerOpen = true;
      playerSheet.open();
    }
    renderCompletion();
    if (!silent) {
      haptic([20, 45, 20, 45, 30]);
      playChime(true);
    }
  }

  function renderCompletion() {
    const log = completionLog;
    if (!log) return;
    const prog = PROGRAM[log.session];
    const next = nextSessionId(log.session);
    const nextTitle = PROGRAM[next].title;
    const when = `${capFirst(dtfLongDay.format(new Date(log.finishedAt)))} · ${dtfTime.format(new Date(log.finishedAt))}`;
    el.playerContent.classList.add('is-complete');
    el.playerContent.innerHTML = `
      <div class="completion">
        <div class="complete-badge" id="completeBadge" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle class="complete-track" cx="60" cy="60" r="52"></circle>
            <circle class="complete-ring" cx="60" cy="60" r="52"></circle>
            <path class="complete-check" d="M39 61.5 53 75l28-31"></path>
          </svg>
        </div>
        <p class="eyebrow">Séance enregistrée</p>
        <h2 id="completionHeading" tabindex="-1">Bien joué.</h2>
        <p class="complete-sub">${esc(prog.title)} terminée · ${esc(when)}</p>
        <div class="complete-stats">
          <div class="complete-stat"><strong>${esc(fmtDuration(log.durationSec))}</strong><span>Durée</span></div>
          <div class="complete-stat"><strong>${log.setsDone}/${log.setsTotal}</strong><span>Séries</span></div>
          <div class="complete-stat"><strong>${log.exercisesDone}/${log.exercisesTotal}</strong><span>Exercices</span></div>
        </div>
        <button type="button" class="btn btn-primary btn-block" id="completionDoneBtn" data-action="finish-completion">
          <svg aria-hidden="true"><use href="#i-check"/></svg><span>Retour au programme</span>
        </button>
        <p class="complete-next">Prochaine étape : <strong>${esc(nextTitle)}</strong></p>
      </div>`;
    el.playerPanel.setAttribute('aria-labelledby', 'completionHeading');
    const badge = $('#completeBadge', el.playerContent);
    if (reduceMotion) {
      badge.classList.add('is-in');
    } else {
      badge.style.transform = 'scale(.55)';
      requestAnimationFrame(() => {
        badge.classList.add('is-in');
        spring({
          from: 0.55, to: 1, velocity: 1.2, response: 0.55, damping: 0.62,
          restDelta: 0.002, restSpeed: 0.01,
          onUpdate: (v) => { badge.style.transform = `scale(${v})`; },
          onDone: () => { badge.style.transform = 'none'; },
        });
      });
    }
    const heading = $('#completionHeading', el.playerContent);
    if (heading) heading.focus({ preventScroll: true });
  }

  function finishCompletion() {
    playerSheet.close({ velocity: 0 });
    // Le retour au programme est pris en charge par onClosed → refreshBehind.
  }

  /* ══════════════════════════════════════════════════════════
     Confirmation & données
     ══════════════════════════════════════════════════════════ */

  function openConfirm() { confirmLayerCtrl.open(); }
  function closeConfirm() { confirmLayerCtrl.close(); }

  function exportAllData() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      showToast('Lecture des données impossible');
      return;
    }
    if (!raw) {
      showToast('Aucune donnée à exporter');
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      showToast('Données illisibles');
      return;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      showToast('Données illisibles');
      return;
    }
    try {
      const now = new Date();
      const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `soma-export-${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Données exportées');
    } catch (err) {
      showToast('Export impossible');
    }
  }

  function clearAllData() {
    const keepTheme = state.theme;
    const keepSound = state.soundOn;
    clearHoldTimer(state.active);
    state = { ...defaultState(), theme: keepTheme, soundOn: keepSound };
    completionLog = null;
    playerMode = 'workout';
    saveState();
    if (restOpen) { restSheet.hideSilently(); restOpen = false; }
    if (playerOpen) { playerOpen = false; playerSheet.hideSilently(); }
    confirmLayerCtrl.close();
    segSnapToSelection();
    refreshBehind({ list: true });
    showToast('Données effacées');
  }

  /* ══════════════════════════════════════════════════════════
     Événements
     ══════════════════════════════════════════════════════════ */

  function bindEvents() {
    // Safari iOS n’applique :active au toucher que si un gestionnaire touchstart existe dans la page.
    document.addEventListener('touchstart', () => {}, { passive: true });

    // Actions déléguées
    document.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        const action = actionEl.dataset.action;
        switch (action) {
          case 'start': startOrResume(); break;
          case 'open-detail': openDetail(Number(actionEl.dataset.ex)); break;
          case 'close-detail': closeDetail(); break;
          case 'go-exercise': goToExercise(Number(actionEl.dataset.ex)); break;
          case 'minimize-player': minimizePlayer(); break;
          case 'skip-exercise': skipExercise(); break;
          case 'complete-set': completeSet(); break;
          case 'toggle-set': toggleSet(Number(actionEl.dataset.set)); break;
          case 'rest-minus': adjustRest(-15); break;
          case 'rest-plus': adjustRest(15); break;
          case 'rest-skip': skipRest(); break;
          case 'hold-toggle': toggleHoldTimer(); break;
          case 'hold-reset': resetHoldTimer(); break;
          case 'finish-completion': finishCompletion(); break;
          case 'confirm-cancel': closeConfirm(); break;
          case 'confirm-clear': if (confirmLayerCtrl.isOpen) clearAllData(); break;
          default: break;
        }
        return;
      }
      const dismissEl = e.target.closest('[data-dismiss]');
      if (dismissEl) {
        const which = dismissEl.dataset.dismiss;
        if (which === 'detail') closeDetail();
        else if (which === 'player') minimizePlayer();
        else if (which === 'confirm') closeConfirm();
      }
    });

    // Choix du programme prédéfini (Push / Pull maison ou PPL salle)
    el.programSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-program]');
      if (btn) selectProgram(btn.dataset.program);
    });

    // Onglets principaux
    el.tabbar.addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-btn');
      if (btn) switchTab(btn.dataset.tab);
    });
    el.tabbar.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = currentTab === 'sessions' ? 'progress' : 'sessions';
      switchTab(next, { focus: true });
    });

    // Réglages
    el.themeSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-opt]');
      if (!btn) return;
      haptic(4);
      applyTheme(btn.dataset.themeOpt);
    });
    el.soundSwitch.addEventListener('click', () => {
      state.soundOn = !state.soundOn;
      el.soundSwitch.setAttribute('aria-checked', state.soundOn ? 'true' : 'false');
      saveState();
      haptic(5);
      if (state.soundOn) { primeAudio(); playChime(false); }
    });
    el.exportDataBtn.addEventListener('click', () => {
      haptic(5);
      exportAllData();
    });
    el.clearDataBtn.addEventListener('click', openConfirm);

    // Clavier global : échappement + piège de focus dans la feuille supérieure
    document.addEventListener('keydown', (e) => {
      const top = topLayer();
      if (!top) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        top.onEscape?.();
        return;
      }
      if (e.key === 'Tab') trapFocus(e, top.panel);
    });

    // Redimensionnement réel de la fenêtre : on recolle les indicateurs sur leurs rails.
    // (Pas de ResizeObserver sur le sélecteur : masquer l’onglet Séances le réduit à 0×0 et
    // interromprait le ressort de l’indicateur d’onglet à chaque changement d’onglet.)
    let resizeRaf = 0;
    const onResize = () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!el.viewSessions.hidden) {
          updateSegPillWidth();
          seg.cancel?.();
          segSnapToSelection();
        }
        layoutTabIndicator(true);
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    // Retour au premier plan : on recale le jour, on rattrape un repos expiré et on réactive l’écran allumé.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      syncWakeLock(true);
      checkDayRollover();
      if (state.active && state.active.rest) restTick();
      if (playerOpen && state.active && state.active.hold && state.active.hold.running) {
        updateHoldUI();
        scheduleHoldTimer();
      }
    });

    // iOS n’accorde le verrou qu’après une interaction explicite : on redemande à chaque contact ou clic.
    const retryWakeLock = () => syncWakeLock(true);
    document.addEventListener('pointerdown', retryWakeLock, { passive: true });
    document.addEventListener('pointerup', retryWakeLock, { passive: true });
    document.addEventListener('touchend', retryWakeLock, { passive: true });
    document.addEventListener('click', retryWakeLock, { passive: true });
    document.addEventListener('keydown', retryWakeLock, { passive: true });
  }

  let restTimer = 0;
  let dayTimer = 0;

  function checkDayRollover() {
    // Passage à minuit (ou retour dans l’app un autre jour) : semaine, « aujourd’hui » et historique se recalent.
    const dayKey = startOfDay(Date.now()).getTime();
    if (dayKey === renderedDayKey) return;
    renderedDayKey = dayKey;
    refreshBehind({ list: !playerOpen });
  }

  function scheduleDayCheck() {
    window.clearTimeout(dayTimer);
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2).getTime();
    dayTimer = window.setTimeout(() => {
      checkDayRollover();
      scheduleDayCheck();
    }, Math.max(1000, nextMidnight - Date.now()));
  }

  // La minuterie ne tourne que pendant un repos (pas de réveil 5 fois/s en continu).
  function scheduleRestTimer() {
    window.clearTimeout(restTimer);
    restTimer = 0;
    const a = state.active;
    if (!a || !a.rest) return;
    restTimer = window.setTimeout(restTick, 200);
  }

  function restTick() {
    restTimer = 0;
    const a = state.active;
    if (!a || !a.rest) return;
    const rem = a.rest.endsAt - Date.now();
    if (rem <= 0) {
      resolveRest({ skipped: false });
      return;
    }
    if (restOpen) updateRestUI(rem);
    scheduleRestTimer();
  }

  /* ══════════════════════════════════════════════════════════
     Écran allumé (Screen Wake Lock)
     ══════════════════════════════════════════════════════════ */

  // Garde l’écran allumé tant que l’application est ouverte et visible.
  let wakeLockSentinel = null;
  let wakeLockPending = null;
  let wakeLockLastFail = 0;

  const WAKE_LOCK_REASON = {
    active: 'Actif · l’écran reste allumé',
    unsupported: 'Non pris en charge par ce navigateur',
    hidden: 'En pause · l’app est en arrière-plan',
    pending: 'Activation…',
    refused: 'Refusé · touche l’écran pour réessayer',
    waiting: 'En attente d’un toucher',
  };

  function wakeLockState() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return 'unsupported';
    if (wakeLockSentinel && !wakeLockSentinel.released) return 'active';
    if (document.visibilityState !== 'visible') return 'hidden';
    if (wakeLockPending) return 'pending';
    if (wakeLockLastFail && Date.now() - wakeLockLastFail < 15000) return 'refused';
    return 'waiting';
  }

  function updateWakeLockStatus() {
    const node = el.wakeLockStatus;
    if (!node) return;
    const text = WAKE_LOCK_REASON[wakeLockState()];
    if (node.textContent !== text) node.textContent = text;
  }

  function syncWakeLock(force = false) {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      updateWakeLockStatus();
      return;
    }
    if (document.visibilityState !== 'visible') {
      updateWakeLockStatus();
      return;
    }
    if (wakeLockSentinel && !wakeLockSentinel.released) {
      updateWakeLockStatus();
      return;
    }
    wakeLockSentinel = null;
    if (wakeLockPending) {
      updateWakeLockStatus();
      return;
    }
    if (!force && Date.now() - wakeLockLastFail < 15000) {
      updateWakeLockStatus();
      return;
    }
    wakeLockPending = navigator.wakeLock.request('screen')
      .then((sentinel) => {
        wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => {
          if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
          updateWakeLockStatus();
        });
        updateWakeLockStatus();
        return sentinel;
      })
      .catch(() => {
        // Refus du navigateur (faible consommation, permission…) : l’app continue normalement.
        wakeLockLastFail = Date.now();
        updateWakeLockStatus();
      })
      .finally(() => {
        wakeLockPending = null;
        updateWakeLockStatus();
      });
    updateWakeLockStatus();
  }

  /* ══════════════════════════════════════════════════════════
     Démarrage
     ══════════════════════════════════════════════════════════ */

  function updateSegPillWidth() {
    const first = el.segBtns[0];
    if (!first) return;
    el.segPill.style.width = `${first.offsetWidth}px`;
  }

  function renderProgramSwitch() {
    const active = currentProgram();
    el.programSeg.innerHTML = PROGRAM_DEFS.map((program) => {
      const on = program.id === active.id;
      return `<button type="button" data-program="${program.id}" class="${on ? 'is-active' : ''}" aria-pressed="${on}"${state.active ? ' disabled' : ''}>${esc(program.name)}</button>`;
    }).join('');
  }

  function renderSessionSeg() {
    const program = currentProgram();
    const compact = program.sessionIds.length > 4;
    el.sessionSeg.innerHTML = program.sessionIds.map((sessionId) => {
      const session = PROGRAM[sessionId];
      return `<button class="seg-btn" type="button" role="tab" id="seg-${sessionId}" data-session="${sessionId}" aria-controls="exerciseList" aria-selected="false" tabindex="-1">
        <span class="seg-title">${esc(session.title)}</span>
        <span class="seg-sub">${session.exercises.length} ${compact ? 'ex.' : 'exercices'}</span>
      </button>`;
    }).join('');
    el.segBtns = $$('.seg-btn', el.sessionSeg);
    el.segNote.textContent = program.note;
    el.sessionSeg.setAttribute('aria-label', `Choisir une séance · ${program.name}`);
    updateSegPillWidth();
    segSnapToSelection();
  }

  function selectProgram(programId) {
    if (state.active) return;
    const program = programById(programId);
    if (program.id === currentProgram().id) return;
    state.selectedSession = nextSuggestedForProgram(state.history, program.id);
    saveState();
    haptic(5);
    renderProgramSwitch();
    renderSessionSeg();
    setHeader('sessions', false);
    renderHero();
    renderList(true);
  }

  function init() {
    setupLayers();
    bindSegmentedControl();
    bindEvents();
    applyTheme(state.theme, false);

    currentTab = 'sessions';
    setHeader('sessions', false);
    el.tabBtns.forEach((btn) => {
      const on = btn.dataset.tab === 'sessions';
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
    renderProgramSwitch();
    renderSessionSeg();
    renderHero();
    renderList(true);
    renderProgress();
    layoutTabIndicator(true);

    // Si une séance est en cours, on laisse l’utilisateur sur l’accueil avec « Reprendre ».
    scheduleDayCheck();
    if (state.active && state.active.rest) scheduleRestTimer();
    syncWakeLock();

    // PWA : le service worker précache l’application pour un usage hors ligne.
    registerServiceWorker();
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        /* Enregistrement impossible (file://, navigateur privé…) : l’app reste pleinement fonctionnelle. */
      });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
